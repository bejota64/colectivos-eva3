/**
 * Lo que la app dice en voz alta en el inicio y al recibir el código
 * (Parte 20, para quien lee con dificultad). Son frases cortas, con la
 * patente letra por letra para que se entienda al oírla.
 */
import type { ColectivoEnRuta } from '../comun/tipos';

/** «ZZZZ01» → «Z Z Z Z 0 1»: la voz la lee letra por letra. */
export function deletrearPatente(patente: string): string {
  return patente.replace(/[^0-9A-Za-z]/g, '').split('').join(' ');
}

function asientos(n: number): string {
  if (n <= 0) return 'Va completo';
  return n === 1 ? 'Trae 1 asiento libre' : `Trae ${n} asientos libres`;
}

type Colectivo = Pick<ColectivoEnRuta, 'patente' | 'vehiculo' | 'asientos_disponibles' | 'minutos_estimados'>;

interface Situacion {
  destino: string | null;
  hayUbicacion: boolean;
  lejos: boolean;
}

/** El próximo colectivo, para el botón «Escuchar» del inicio. */
export function textoProximo(colectivo: Colectivo | null, { destino, hayUbicacion, lejos }: Situacion): string {
  const hacia = destino ? ` hacia ${destino}` : '';
  if (!colectivo) return `No hay colectivos en servicio${hacia} en este momento. La pantalla se actualiza sola.`;
  const minutos = colectivo.minutos_estimados;
  const cuando =
    minutos !== null
      ? minutos <= 0
        ? 'Ya está llegando.'
        : `Llega en ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`
      : !hayUbicacion
        ? 'Activa tu ubicación para saber cuánto falta.'
        : lejos
          ? 'Estás lejos del recorrido: acércate a una calle por donde pasa.'
          : 'Ya pasó por donde estás.';
  const pedir = colectivo.asientos_disponibles > 0 ? ' Para pedirlo, elige cuántos son y toca «Avisar al conductor».' : '';
  return (
    `El próximo colectivo${hacia} es el ${deletrearPatente(colectivo.patente)}, un ${colectivo.vehiculo}. ` +
    `${asientos(colectivo.asientos_disponibles)}. ${cuando}${pedir}`
  );
}

/** La pantalla del código, cuando el conductor aceptó. */
export function textoCodigo(codigo: number, colectivo: Pick<ColectivoEnRuta, 'patente' | 'vehiculo'> | null): string {
  const quien = colectivo
    ? `Te va a buscar el colectivo ${deletrearPatente(colectivo.patente)}, un ${colectivo.vehiculo}.`
    : 'Un colectivo te va a buscar.';
  return `Tu código es ${codigo}. Repito: ${codigo}. ${quien} Espera en la calle y dile tu código al conductor al subir, y otra vez al bajar.`;
}
