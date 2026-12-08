/**
 * Reglas de la jornada como funciones puras: reciben datos y devuelven el
 * motivo del rechazo, o null si se acepta. No tocan bases ni HTTP, por eso
 * se prueban solas (reglas-jornada.spec.ts) y el servicio queda corto.
 */

import { type Coordenada, distanciaMetros } from '../../comun/geo';

/** Bajo esta velocidad se considera que el auto esta detenido. */
export const VELOCIDAD_DETENIDO_KMH = 5;
/** Una posicion GPS con mas de 60 s ya no sirve para decidir nada. */
export const VIGENCIA_POSICION_S = 60;
/** Tope del validador de MongoDB; sobre esto el dato es un error o una falsificacion. */
export const VELOCIDAD_MAXIMA_CREIBLE_KMH = 150;

export interface UltimaPosicion {
  velocidadKmh: number;
  edadSegundos: number;
}

/**
 * Asientos solo con el auto detenido (Ley 21.377, "Ley No Chat": el
 * conductor no puede manipular el celular en movimiento).
 *
 * La web tambien bloquea los botones, pero eso se puede saltar con
 * Postman: por eso la regla se aplica AQUI, en el servidor.
 */
export function motivoParaNoCambiarAsientos(
  ultima: UltimaPosicion | null,
): string | null {
  if (!ultima || ultima.edadSegundos > VIGENCIA_POSICION_S) {
    return 'Sin señal GPS reciente: no se puede confirmar que el auto esté detenido';
  }
  if (ultima.velocidadKmh > VELOCIDAD_DETENIDO_KMH) {
    return 'Los asientos solo se ajustan con el auto detenido';
  }
  return null;
}

/** Regla 3 del LEEME: los asientos libres no superan la capacidad del vehiculo. */
export function motivoAsientosInvalidos(
  asientos: number,
  capacidad: number,
): string | null {
  if (!Number.isInteger(asientos) || asientos < 0 || asientos > capacidad) {
    return `Los asientos disponibles deben estar entre 0 y ${capacidad}`;
  }
  return null;
}

/** CU-08: una jornada sin señal por 30 minutos se cierra sola... */
export const SIN_SENAL_PARA_CERRAR_MS = 30 * 60 * 1000;
/** ...revisando cada 5 minutos. */
export const INTERVALO_CIERRE_AUTOMATICO_MS = 5 * 60 * 1000;

export type MotivoCierreAutomatico = 'sin_senal' | 'conductor_deshabilitado';

/**
 * Decide si el cierre automatico debe cerrar una jornada. Si nunca envio
 * una posicion, se cuenta desde que se abrio.
 */
export function motivoCierreAutomatico(
  jornada: { ultimaSenal: Date | null; iniciadaEn: Date; conductorHabilitado: boolean },
  ahora: Date,
): MotivoCierreAutomatico | null {
  if (!jornada.conductorHabilitado) {
    return 'conductor_deshabilitado';
  }
  const desde = jornada.ultimaSenal ?? jornada.iniciadaEn;
  return ahora.getTime() - desde.getTime() > SIN_SENAL_PARA_CERRAR_MS
    ? 'sin_senal'
    : null;
}

export interface Muestra {
  coordenada: Coordenada;
  en: Date;
}

/** Intervalo minimo con que se calcula la velocidad (ver velocidadEntre). */
export const SEGUNDOS_MINIMOS_VELOCIDAD = 1;

/**
 * Velocidad calculada entre dos posiciones, en km/h.
 *
 * Si pasaron menos de 1 s se calcula como si hubiera pasado 1 s. Antes se
 * devolvia null y el control de «salto imposible» no se aplicaba: enviando
 * dos posiciones seguidas en menos de 1 s, la segunda podia estar en
 * cualquier punto del recorrido (hallazgo del pentest PT-NEG-02, 21-11-2026).
 * La app manda una posicion cada 5 s, asi que el piso no afecta al uso real:
 * solo sobrestima la velocidad de envios anormalmente seguidos.
 */
export function velocidadEntre(anterior: Muestra, actual: Muestra): number {
  const segundos = Math.max(
    SEGUNDOS_MINIMOS_VELOCIDAD,
    (actual.en.getTime() - anterior.en.getTime()) / 1000,
  );
  return (distanciaMetros(anterior.coordenada, actual.coordenada) / segundos) * 3.6;
}

/**
 * CU-08: el conductor cambia de sentido en el terminal. Se acepta a esta
 * distancia o menos del final del recorrido del sentido en que va: cubre el
 * error del GPS en la ciudad (30 a 50 m) y los terminales que no estan justo
 * en el ultimo punto del recorrido (por ejemplo, los que son un circuito).
 */
export const RADIO_TERMINAL_M = 300;

/** Metros que faltan para el final del recorrido (0 si ya llego). */
export function metrosAlTerminal(largoRecorridoM: number, distanciaRutaM: number): number {
  return Math.max(0, Math.round(largoRecorridoM - distanciaRutaM));
}

/**
 * Cambiar de sentido solo al llegar al terminal: si no, el auto apareceria
 * «hacia el Hospital» yendo a la Plaza y los minutos que ve el pasajero
 * serian falsos.
 *
 * distanciaRutaM es la de la ultima posicion enviada EN EL SENTIDO ACTUAL;
 * null si todavia no envia ninguna en el (recien abrio la jornada o recien
 * cambio de sentido): entonces se acepta.
 *
 * Para dar la vuelta antes (desvio, accidente, fin de turno) el conductor
 * termina la jornada y abre una nueva en el otro sentido; las dos acciones
 * quedan en la auditoria.
 */
export function motivoParaNoCambiarSentido(
  largoRecorridoM: number,
  distanciaRutaM: number | null,
): string | null {
  if (distanciaRutaM === null) {
    return null;
  }
  const faltan = metrosAlTerminal(largoRecorridoM, distanciaRutaM);
  if (faltan <= RADIO_TERMINAL_M) {
    return null;
  }
  const distancia =
    faltan >= 1000 ? `${(faltan / 1000).toFixed(1).replace('.', ',')} km` : `${faltan} m`;
  return `Todavía no llegas al terminal: faltan ${distancia}. Si necesitas dar la vuelta antes, termina la jornada y abre una nueva en el otro sentido.`;
}
