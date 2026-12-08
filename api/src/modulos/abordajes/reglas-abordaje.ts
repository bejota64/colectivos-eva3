/**
 * Reglas del abordaje y del aviso de espera, como funciones puras.
 * Son la defensa contra viajes inventados para calificar o reportar:
 * solo opina quien de verdad viajo (OWASP A06:2025, diseno inseguro).
 */

/** El conductor marca la subida a 200 m o menos del grupo (LEEME, regla 4). */
export const DISTANCIA_MAXIMA_ABORDAJE_M = 200;
/** Maximo de abordajes por pasajero al dia (LEEME, regla 9). */
export const MAXIMO_ABORDAJES_POR_DIA = 6;
/** El aviso "estoy esperando" caduca solo a los 20 minutos. */
export const DURACION_AVISO_MS = 20 * 60 * 1000;

/**
 * Regla 9: con el tope de viajes del dia cumplido, el pasajero no puede
 * pedir otro colectivo. Devuelve el motivo, o null si puede.
 */
export function motivoPorTopeDiario(abordajesHoy: number): string | null {
  return abordajesHoy >= MAXIMO_ABORDAJES_POR_DIA
    ? `Ya registraste ${MAXIMO_ABORDAJES_POR_DIA} viajes hoy. Podrás pedir otro colectivo mañana`
    : null;
}
