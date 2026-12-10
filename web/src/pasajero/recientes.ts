/**
 * Lugares recientes de «¿Cómo llego?» (Parte 20): los últimos lugares que la
 * persona eligió, para tocarlos en vez de escribirlos otra vez.
 *
 * Se guardan SOLO en este teléfono, con la cuenta que los eligió: otra cuenta
 * en el mismo teléfono no los ve, y se borran al cerrar sesión. No se guarda
 * «Tu ubicación» ni un punto elegido en el mapa (no tienen nombre útil y
 * serían la posición de la persona).
 */
import { preferencias } from '../comun/geo';

export interface LugarReciente {
  nombre: string;
  latitud: number;
  longitud: number;
}

const CLAVE = 'recientes';
export const MAXIMO_RECIENTES = 4;

function esLugar(valor: unknown): valor is LugarReciente {
  if (!valor || typeof valor !== 'object') return false;
  const { nombre, latitud, longitud } = valor as Record<string, unknown>;
  return (
    typeof nombre === 'string' &&
    nombre.trim().length > 0 &&
    nombre.length <= 120 &&
    typeof latitud === 'number' &&
    typeof longitud === 'number' &&
    Number.isFinite(latitud) &&
    Number.isFinite(longitud) &&
    Math.abs(latitud) <= 90 &&
    Math.abs(longitud) <= 180
  );
}

/** Los recientes de esta cuenta, el más nuevo primero. Nunca falla. */
export function leerRecientes(usuarioId: string): LugarReciente[] {
  const crudo = preferencias.leer(CLAVE);
  if (!crudo) return [];
  try {
    const datos = JSON.parse(crudo) as { usuario?: unknown; lugares?: unknown };
    if (datos?.usuario !== usuarioId || !Array.isArray(datos.lugares)) return [];
    return datos.lugares.filter(esLugar).slice(0, MAXIMO_RECIENTES);
  } catch {
    return [];
  }
}

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

/** Agrega un lugar al comienzo (sin repetir por nombre) y deja los últimos 4. */
export function guardarReciente(usuarioId: string, lugar: LugarReciente): void {
  if (!esLugar(lugar)) return;
  const nuevo = { nombre: lugar.nombre.trim(), latitud: lugar.latitud, longitud: lugar.longitud };
  const resto = leerRecientes(usuarioId).filter((l) => normalizar(l.nombre) !== normalizar(nuevo.nombre));
  preferencias.guardar(CLAVE, JSON.stringify({ usuario: usuarioId, lugares: [nuevo, ...resto].slice(0, MAXIMO_RECIENTES) }));
}

/** Al cerrar sesión. */
export function olvidarRecientes(): void {
  preferencias.guardar(CLAVE, null);
}
