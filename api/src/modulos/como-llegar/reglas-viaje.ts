/**
 * «Cómo llegar» (EVA 4): reglas como funciones puras. No tocan bases ni
 * HTTP: se prueban solas (reglas-viaje.spec.ts).
 *
 * Primera version: un solo colectivo, sin trasbordos. La caminata se da en
 * linea recta (direccion y metros) con un enlace a Google Maps a pie para
 * las calles; los trasbordos y las instrucciones calle por calle quedan
 * para una version posterior.
 */
import { type Coordenada, distanciaMetros, minutosEstimados } from '../../comun/geo';

/** Hasta 800 m a pie para tomar o dejar el colectivo (unos 11 minutos). */
export const CAMINATA_MAXIMA_M = 800;
/** Paso tranquilo: 4,5 km/h. */
export const METROS_POR_MINUTO_A_PIE = 75;
/** Dos lineas con la subida y la bajada a menos de 150 m se muestran juntas («4008 · 4017 · +7»). */
export const MISMO_PUNTO_M = 150;
/** Opciones distintas que se muestran como maximo. */
export const MAXIMO_OPCIONES = 5;

export type Rumbo = 'norte' | 'noreste' | 'este' | 'sureste' | 'sur' | 'suroeste' | 'oeste' | 'noroeste';
const RUMBOS: Rumbo[] = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];

/** Hacia donde caminar, en palabras: los 8 puntos cardinales. */
export function rumbo(desde: Coordenada, hasta: Coordenada): Rumbo {
  const norte = hasta.latitud - desde.latitud;
  const este = (hasta.longitud - desde.longitud) * Math.cos((desde.latitud * Math.PI) / 180);
  const grados = ((Math.atan2(este, norte) * 180) / Math.PI + 360) % 360;
  return RUMBOS.at(Math.round(grados / 45) % 8) ?? 'norte';
}

export function minutosAPie(metros: number): number {
  return Math.ceil(metros / METROS_POR_MINUTO_A_PIE);
}

/** Enlace a Google Maps con la caminata calle por calle (lo abre la persona; la app no lo consulta). */
export function enlaceAPie(desde: Coordenada, hasta: Coordenada): string {
  const punto = (c: Coordenada) => `${c.latitud.toFixed(6)},${c.longitud.toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${punto(desde)}&destination=${punto(hasta)}&travelmode=walking`;
}

export interface Candidata {
  subida: Coordenada;
  bajada: Coordenada;
  caminarSubidaM: number;
  caminarBajadaM: number;
  viajeM: number;
}

/** Minutos totales estimados: caminar + viaje en colectivo (sin contar la espera). */
export function minutosTotales(c: Candidata): number {
  return minutosAPie(c.caminarSubidaM + c.caminarBajadaM) + minutosEstimados(c.viajeM);
}

/**
 * Junta las lineas que se toman y se dejan en el mismo lugar: para la
 * persona son la misma opcion («toma la 4008, la 4017 u otra»). Recibe las
 * candidatas ordenadas de mejor a peor y respeta ese orden.
 */
export function agrupar<T extends Candidata>(candidatas: T[], radioM = MISMO_PUNTO_M): T[][] {
  const grupos: T[][] = [];
  for (const c of candidatas) {
    const grupo = grupos.find((g) => {
      const primera = g.at(0);
      return (
        primera !== undefined &&
        distanciaMetros(primera.subida, c.subida) <= radioM &&
        distanciaMetros(primera.bajada, c.bajada) <= radioM
      );
    });
    if (grupo) grupo.push(c);
    else grupos.push([c]);
  }
  return grupos;
}
