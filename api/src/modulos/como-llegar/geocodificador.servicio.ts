import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface Lugar {
  nombre: string;
  /** Comuna o sector, para distinguir dos lugares con el mismo nombre. */
  detalle: string | null;
  latitud: number;
  longitud: number;
  /** osm = buscador de OpenStreetMap (hay que mostrar su atribucion); catalogo = terminal de una linea. */
  fuente: 'osm' | 'catalogo';
}

interface ResultadoNominatim {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
}

/** Recuadro del Gran Santiago: solo se buscan direcciones ahi. */
const RECUADRO_SANTIAGO = '-71.05,-33.20,-70.40,-33.80';
const DURACION_CACHE_MS = 24 * 60 * 60 * 1000;
const MAXIMO_CACHE = 500;
/** La politica de Nominatim permite como maximo 1 peticion por segundo. */
const SEPARACION_MS = 1_100;
const ESPERA_MAXIMA_MS = 4_000;

export type Buscar = (url: string, opciones: RequestInit) => Promise<Response>;
/** Token para reemplazar fetch en las pruebas. En produccion no se registra y se usa fetch. */
export const BUSCAR_EN_RED = 'BUSCAR_EN_RED';

/**
 * Busca direcciones con Nominatim (OpenStreetMap). Cumple su politica de uso:
 * - se llama solo cuando la persona toca «Buscar», nunca letra por letra;
 * - una peticion por segundo como maximo, desde el servidor;
 * - las respuestas quedan guardadas 24 h (la misma busqueda no se repite);
 * - se identifica con un User-Agent propio, y la web muestra la atribucion.
 * Solo viaja el texto buscado: nunca la ubicacion ni la cuenta de la persona.
 * Si no responde en 4 s, la busqueda sigue con los terminales del catalogo.
 */
@Injectable()
export class GeocodificadorServicio {
  private readonly log = new Logger(GeocodificadorServicio.name);
  private readonly cache = new Map<string, { hasta: number; lugares: Lugar[] }>();
  private turno: Promise<void> = Promise.resolve();
  private ultima = 0;
  private readonly url: string;
  private readonly contacto: string | undefined;
  readonly activo: boolean;

  private readonly buscarEnRed: Buscar;

  constructor(
    configuracion: ConfigService,
    @Optional() @Inject(BUSCAR_EN_RED) buscarEnRed?: Buscar,
  ) {
    this.buscarEnRed = buscarEnRed ?? ((url, opciones) => fetch(url, opciones));
    this.url = configuracion.get<string>('NOMINATIM_URL') || 'https://nominatim.openstreetmap.org';
    this.contacto = configuracion.get<string>('NOMINATIM_CONTACTO') || undefined;
    // En las pruebas automaticas no se sale a internet.
    this.activo =
      configuracion.get<string>('NODE_ENV') !== 'test' &&
      configuracion.get<string>('GEOCODIFICADOR') !== 'desactivado';
  }

  /** Espera su turno: entre dos peticiones a Nominatim pasa al menos 1,1 s. */
  private esperarTurno(): Promise<void> {
    const siguiente = this.turno.then(async () => {
      const falta = this.ultima + SEPARACION_MS - Date.now();
      if (falta > 0) await new Promise((listo) => setTimeout(listo, falta));
      this.ultima = Date.now();
    });
    this.turno = siguiente.catch(() => undefined);
    return siguiente;
  }

  async buscar(texto: string): Promise<Lugar[]> {
    if (!this.activo) return [];
    const clave = texto.trim().toLowerCase();
    const guardado = this.cache.get(clave);
    if (guardado && guardado.hasta > Date.now()) return guardado.lugares;

    const parametros = new URLSearchParams({
      format: 'jsonv2',
      q: texto,
      countrycodes: 'cl',
      viewbox: RECUADRO_SANTIAGO,
      bounded: '1',
      limit: '5',
      addressdetails: '1',
      'accept-language': 'es',
    });
    if (this.contacto) parametros.set('email', this.contacto);

    try {
      await this.esperarTurno();
      const respuesta = await this.buscarEnRed(`${this.url}/search?${parametros.toString()}`, {
        headers: { 'User-Agent': 'SistemaIntegralColectivos/1.0 (proyecto de titulo INACAP)' },
        signal: AbortSignal.timeout(ESPERA_MAXIMA_MS),
      });
      if (!respuesta.ok) throw new Error(`respondio ${respuesta.status}`);
      const lugares = aLugares((await respuesta.json()) as unknown);
      if (this.cache.size >= MAXIMO_CACHE) {
        const masAntigua = this.cache.keys().next().value;
        if (masAntigua !== undefined) this.cache.delete(masAntigua);
      }
      this.cache.set(clave, { hasta: Date.now() + DURACION_CACHE_MS, lugares });
      return lugares;
    } catch (error) {
      this.log.warn(`Buscador de direcciones no disponible: ${(error as Error).message}`);
      return [];
    }
  }
}

/** Lo que responde Nominatim, revisado: solo puntos dentro de Chile y con nombre. */
export function aLugares(datos: unknown): Lugar[] {
  if (!Array.isArray(datos)) return [];
  return (datos as ResultadoNominatim[]).flatMap((r) => {
    const latitud = Number(r.lat);
    const longitud = Number(r.lon);
    if (!Number.isFinite(latitud) || !Number.isFinite(longitud)) return [];
    if (latitud < -56.5 || latitud > -17 || longitud < -76 || longitud > -66) return [];
    const direccion = r.address ?? {};
    const calle = direccion.road ? `${direccion.road}${direccion.house_number ? ` ${direccion.house_number}` : ''}` : null;
    const nombre = (r.name || calle || r.display_name?.split(',')[0] || '').trim().slice(0, 80);
    if (!nombre) return [];
    const detalle = (direccion.city ?? direccion.town ?? direccion.suburb ?? direccion.county ?? null)?.slice(0, 60) ?? null;
    return [{ nombre, detalle, latitud, longitud, fuente: 'osm' as const }];
  });
}
