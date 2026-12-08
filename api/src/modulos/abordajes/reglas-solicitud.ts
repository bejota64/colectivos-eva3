/**
 * Reglas del flujo nuevo (EVA 4) como funciones puras: el pasajero pide un
 * colectivo, el conductor acepta y marca la subida y la bajada del grupo
 * con su codigo. No tocan bases ni HTTP: se prueban solas
 * (reglas-solicitud.spec.ts).
 */

/** El conductor tiene 30 s para aceptar; si no, la solicitud vence sola. */
export const RESPUESTA_MAXIMA_MS = 30_000;
/** Ruido del GPS: un auto hasta 50 m «detras» del pasajero todavia no ha pasado. */
export const TOLERANCIA_YA_PASO_M = 50;
/** A menos de 150 m por el recorrido el auto esta llegando: 0 minutos. */
export const LLEGANDO_M = 150;
/** Un auto sin señal por mas de 2 minutos no se puede pedir (tampoco se ve en el mapa). */
export const SENAL_MAXIMA_SOLICITUD_S = 120;
/** Codigos de grupo: 100, 200... 900. Un colectivo lleva como maximo 4 grupos. */
export const CODIGOS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

export type EstadoAviso =
  | 'pendiente'
  | 'aceptado'
  | 'rechazado'
  | 'vencido'
  | 'a_bordo'
  | 'no_estaba'
  | 'cancelado';

export interface AvisoConEstado {
  estado?: EstadoAviso;
  responder_antes?: Date;
}

/**
 * Estado del aviso en este momento. «Vencido» no se guarda: una solicitud
 * pendiente cuyo plazo paso esta vencida, aunque nadie la haya tocado.
 * Un aviso de antes del flujo nuevo (sin estado) cuenta como pendiente.
 */
export function estadoVigente(aviso: AvisoConEstado, ahora: Date): EstadoAviso {
  const estado = aviso.estado ?? 'pendiente';
  if (
    estado === 'pendiente' &&
    aviso.responder_antes &&
    aviso.responder_antes.getTime() <= ahora.getTime()
  ) {
    return 'vencido';
  }
  return estado;
}

/**
 * Segundos que quedan para responder, calculados en el servidor. La app no
 * usa la hora del celular: un telefono con la hora mal puesta mostraria una
 * cuenta regresiva absurda (visto en las pruebas del 03-12).
 */
export function segundosParaResponder(responderAntes: Date | undefined, ahora: Date): number {
  if (!responderAntes) return 0;
  return Math.max(0, Math.min(RESPUESTA_MAXIMA_MS / 1000, Math.ceil((responderAntes.getTime() - ahora.getTime()) / 1000)));
}

/** El menor codigo libre del auto, o null si ya no quedan (no deberia pasar: 4 asientos). */
export function siguienteCodigo(usados: Iterable<number>): number | null {
  const ocupados = new Set(usados);
  return CODIGOS.find((c) => !ocupados.has(c)) ?? null;
}

/** Los grupos aceptados que aun no suben ya tienen su asiento apartado. */
export function asientosLibres(asientosDisponibles: number, personasAceptadas: number): number {
  return Math.max(asientosDisponibles - personasAceptadas, 0);
}

/**
 * true si el auto ya paso al pasajero. Se mide por el recorrido (metros
 * desde el inicio del sentido), no en linea recta.
 */
export function yaPaso(distanciaColectivoM: number, distanciaPasajeroM: number): boolean {
  return distanciaColectivoM - distanciaPasajeroM > TOLERANCIA_YA_PASO_M;
}

/** Metros que le faltan al auto para llegar al pasajero, por el recorrido (0 si ya esta ahi). */
export function metrosPorRecorrer(distanciaColectivoM: number, distanciaPasajeroM: number): number {
  return Math.max(distanciaPasajeroM - distanciaColectivoM, 0);
}

export interface DatosSolicitud {
  personas: number;
  asientosLibres: number;
  /** Segundos desde la ultima posicion del auto; null si no tiene ninguna. */
  edadSenalS: number | null;
  yaPaso: boolean;
}

/** Motivo para no aceptar el pedido a ese auto, o null si se puede pedir. */
export function motivoParaRechazarSolicitud(d: DatosSolicitud): string | null {
  if (d.edadSenalS === null || d.edadSenalS > SENAL_MAXIMA_SOLICITUD_S) {
    return 'Ese colectivo no tiene señal reciente. Elige otro';
  }
  if (d.yaPaso) {
    return 'Ese colectivo ya pasó por donde estás. Elige otro';
  }
  if (d.personas > d.asientosLibres) {
    return d.asientosLibres === 0
      ? 'Ese colectivo va lleno. Elige otro'
      : `Ese colectivo tiene ${d.asientosLibres} ${d.asientosLibres === 1 ? 'asiento libre' : 'asientos libres'}`;
  }
  return null;
}
