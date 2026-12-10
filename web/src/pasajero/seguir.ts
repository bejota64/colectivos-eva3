/**
 * Parte 20: al abrir la app, el mapa sigue al colectivo que importa (el que
 * viene, o el del viaje) y a la persona, como en las apps de viajes. Antes
 * mostraba el recorrido entero y habia que tocar el letrero para ver el auto.
 */
import type { ColectivoEnRuta, Coordenada } from '../comun/tipos';

export interface EnfoqueMapa {
  clave: string;
  puntos: Coordenada[];
}

/**
 * Lo que el mapa encuadra al seguir: el auto y, si se sabe donde esta, la
 * persona. La clave cambia solo si el auto se movio (unos 1 m), si la persona
 * se movio (unos 11 m) o si cambio el alto de la hoja de abajo: asi el mapa no
 * se vuelve a encuadrar con cada temblor del GPS.
 */
export function enfoqueSeguir(
  colectivo: Pick<ColectivoEnRuta, 'jornada_id' | 'latitud' | 'longitud'> | null,
  persona: { latitud: number; longitud: number } | null,
  margenInferior: number,
): EnfoqueMapa | null {
  if (!colectivo) return null;
  const puntos: Coordenada[] = [[colectivo.latitud, colectivo.longitud]];
  if (persona) puntos.push([persona.latitud, persona.longitud]);
  const auto = `${colectivo.latitud.toFixed(5)},${colectivo.longitud.toFixed(5)}`;
  const yo = persona ? `${persona.latitud.toFixed(4)},${persona.longitud.toFixed(4)}` : 'sin-ubicacion';
  return { clave: `seguir:${colectivo.jornada_id}:${auto}:${yo}:${margenInferior}`, puntos };
}
