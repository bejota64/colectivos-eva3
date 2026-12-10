import { BadRequestException, Injectable } from '@nestjs/common';
import { type Coordenada, distanciaMetros, minutosEstimados } from '../../comun/geo';
import { lugarCorto, palabras, patron, resumir } from '../catalogo/catalogo.servicio';
import { type CandidataFila, ComoLlegarRepositorio } from './como-llegar.repositorio';
import { armarVocabulario, corregirTexto, type Vocabulario } from './corrector';
import { GeocodificadorServicio, type Lugar } from './geocodificador.servicio';
import {
  agrupar,
  CAMINATA_MAXIMA_M,
  type Candidata,
  enlaceAPie,
  MAXIMO_OPCIONES,
  minutosAPie,
  minutosTotales,
  rumbo,
} from './reglas-viaje';

/** Mas cerca que esto, conviene caminar. */
export const CAMINAR_DIRECTO_M = 400;
/** Mas lejos que esto no es un viaje en colectivo urbano. */
export const VIAJE_MAXIMO_M = 60_000;
/** Puntos del tramo que se dibujan como maximo (el catalogo trae uno cada ~90 m). */
const MAXIMO_PUNTOS_TRAMO = 150;
/** El vocabulario del corrector se vuelve a leer una vez al dia (el catalogo cambia poco). */
const DURACION_VOCABULARIO_MS = 24 * 60 * 60 * 1000;

type Opcion = Candidata & { fila: CandidataFila };

/** Deja como maximo n puntos, siempre con el primero y el ultimo. */
function simplificar(puntos: Coordenada[], n: number): Coordenada[] {
  if (puntos.length <= n) return puntos;
  const paso = (puntos.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => puntos.at(Math.round(i * paso))).filter((p): p is Coordenada => p !== undefined);
}

/**
 * «Cómo llegar» (EVA 4): de un origen a un destino, con un solo colectivo.
 * Busca en el catalogo oficial las lineas que pasan cerca de los dos puntos
 * en el orden correcto, y junta las que se toman y se dejan en el mismo lugar.
 */
@Injectable()
export class ComoLlegarServicio {
  private vocabulario: { valor: Promise<Vocabulario>; hasta: number } | null = null;

  constructor(
    private readonly repositorio: ComoLlegarRepositorio,
    private readonly geocodificador: GeocodificadorServicio,
  ) {}

  private leerVocabulario(): Promise<Vocabulario> {
    if (!this.vocabulario || this.vocabulario.hasta < Date.now()) {
      const valor = this.repositorio.textosVocabulario().then(armarVocabulario);
      this.vocabulario = { valor, hasta: Date.now() + DURACION_VOCABULARIO_MS };
      // Si la lectura falla, la proxima busqueda lo intenta de nuevo.
      valor.catch(() => {
        this.vocabulario = null;
      });
    }
    return this.vocabulario.valor;
  }

  /**
   * Direcciones de OpenStreetMap y terminales del catalogo que calzan con el
   * texto. Si no hay ninguno, corrige las faltas de ortografia y busca de
   * nuevo; `corregido` dice con que texto se encontraron (Parte 20).
   */
  async lugares(texto: string) {
    const encontrados = await this.buscarLugares(texto);
    if (encontrados.lugares.length > 0) return { ...encontrados, corregido: null };
    const corregido = corregirTexto(texto, await this.leerVocabulario());
    if (!corregido) return { ...encontrados, corregido: null };
    const segundaVuelta = await this.buscarLugares(corregido);
    return segundaVuelta.lugares.length > 0 ? { ...segundaVuelta, corregido } : { ...encontrados, corregido: null };
  }

  private async buscarLugares(texto: string) {
    const [osm, terminales] = await Promise.all([
      this.geocodificador.buscar(texto),
      this.repositorio.terminales(palabras(texto).map(patron)),
    ]);
    const delCatalogo: Lugar[] = terminales.map((t) => ({
      nombre: lugarCorto(t.nombre) ?? t.nombre,
      detalle: t.comuna,
      latitud: t.latitud,
      longitud: t.longitud,
      fuente: 'catalogo',
    }));
    const vistos = new Set<string>();
    const lugares = [...osm, ...delCatalogo].filter((l) => {
      const clave = `${l.nombre.toLowerCase()}|${(l.detalle ?? '').toLowerCase()}`;
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });
    return {
      lugares: lugares.slice(0, 8),
      // La web muestra la atribucion de OpenStreetMap si hay resultados suyos (licencia ODbL).
      atribucion: osm.length > 0 ? 'Direcciones: © colaboradores de OpenStreetMap' : null,
    };
  }

  async opciones(origen: Coordenada, destino: Coordenada) {
    const directo = Math.round(distanciaMetros(origen, destino));
    if (directo > VIAJE_MAXIMO_M) {
      throw new BadRequestException('El destino está demasiado lejos para un colectivo');
    }
    if (directo < CAMINAR_DIRECTO_M) {
      return { a_pie_m: directo, minutos_a_pie: minutosAPie(directo), enlace_a_pie: enlaceAPie(origen, destino), opciones: [] };
    }

    const filas = await this.repositorio.candidatas(origen, destino, CAMINATA_MAXIMA_M);
    const candidatas: Opcion[] = filas
      .map((fila) => ({
        fila,
        subida: { latitud: fila.subida_latitud, longitud: fila.subida_longitud },
        bajada: { latitud: fila.bajada_latitud, longitud: fila.bajada_longitud },
        caminarSubidaM: fila.caminar_subida_m,
        caminarBajadaM: fila.caminar_bajada_m,
        viajeM: fila.bajada_distancia_m - fila.subida_distancia_m,
      }))
      // Mejor primero; a igual tiempo, el recorrido principal antes que el alternativo.
      .toSorted(
        (a, b) =>
          minutosTotales(a) - minutosTotales(b) ||
          Number(a.fila.tipo_trazado !== 'principal') - Number(b.fila.tipo_trazado !== 'principal'),
      );
    const grupos = agrupar(candidatas).slice(0, MAXIMO_OPCIONES);

    const enApp = await this.repositorio.enApp([...new Set(grupos.flat().map((c) => c.fila.id))]);
    const opciones = await Promise.all(
      grupos.map(async (grupo) => {
        const lider = grupo[0] as Opcion;
        const lineas = new Map<string, { id: number; numero: string; nombre: string; en_app: boolean; trazado_id: string | null; sentido_id: string | null }>();
        for (const c of grupo) {
          const resumen = resumir(c.fila);
          const numero = c.fila.numero_linea ?? `Folio ${c.fila.folio}`;
          if (lineas.has(numero)) continue;
          const app = enApp.find((t) => t.linea_catalogo_id === c.fila.id && t.sentido === c.fila.sentido);
          lineas.set(numero, {
            id: c.fila.id,
            numero,
            nombre: resumen.nombre,
            en_app: Boolean(app),
            trazado_id: app?.trazado_id ?? null,
            sentido_id: app?.sentido_id ?? null,
          });
        }
        const resumen = resumir(lider.fila);
        const tramo = await this.repositorio.tramo(
          lider.fila.id,
          lider.fila.sentido,
          lider.fila.subida_distancia_m,
          lider.fila.bajada_distancia_m,
        );
        const listaLineas = [...lineas.values()].toSorted((a, b) => Number(b.en_app) - Number(a.en_app));
        return {
          lineas: listaLineas,
          en_app: listaLineas.some((l) => l.en_app),
          // La ida va del origen al destino del registro; la vuelta, al reves.
          hacia: lider.fila.sentido === 'ida' ? resumen.hasta : resumen.desde,
          subida: {
            ...lider.subida,
            caminar_m: lider.caminarSubidaM,
            minutos_a_pie: minutosAPie(lider.caminarSubidaM),
            rumbo: rumbo(origen, lider.subida),
            enlace_a_pie: enlaceAPie(origen, lider.subida),
          },
          bajada: {
            ...lider.bajada,
            caminar_m: lider.caminarBajadaM,
            minutos_a_pie: minutosAPie(lider.caminarBajadaM),
            rumbo: rumbo(lider.bajada, destino),
            enlace_a_pie: enlaceAPie(lider.bajada, destino),
          },
          viaje_m: lider.viajeM,
          minutos_viaje: minutosEstimados(lider.viajeM),
          minutos_total: minutosTotales(lider),
          tramo: simplificar(tramo, MAXIMO_PUNTOS_TRAMO).map((p): [number, number] => [p.latitud, p.longitud]),
        };
      }),
    );
    return { a_pie_m: directo, minutos_a_pie: minutosAPie(directo), enlace_a_pie: enlaceAPie(origen, destino), opciones };
  }
}
