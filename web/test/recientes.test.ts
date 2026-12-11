import { beforeEach, describe, expect, it } from 'vitest';
import { guardarReciente, leerRecientes, MAXIMO_RECIENTES, olvidarRecientes } from '../src/pasajero/recientes';

const hospital = { nombre: 'Hospital Sótero del Río', latitud: -33.578, longitud: -70.583 };
const plaza = { nombre: 'Plaza de Puente Alto', latitud: -33.611, longitud: -70.575 };

describe('lugares recientes de «¿Cómo llego?» (Parte 20)', () => {
  beforeEach(() => window.localStorage.clear());

  it('guarda el último primero y sin repetir el mismo lugar', () => {
    guardarReciente('u-1', hospital);
    guardarReciente('u-1', plaza);
    guardarReciente('u-1', { ...hospital, nombre: 'hospital sotero del rio' });
    expect(leerRecientes('u-1').map((l) => l.nombre)).toEqual(['hospital sotero del rio', 'Plaza de Puente Alto']);
  });

  it(`deja solo los últimos ${MAXIMO_RECIENTES}`, () => {
    for (let i = 1; i <= 6; i++) guardarReciente('u-1', { nombre: `Lugar ${i}`, latitud: -33.6, longitud: -70.5 });
    expect(leerRecientes('u-1').map((l) => l.nombre)).toEqual(['Lugar 6', 'Lugar 5', 'Lugar 4', 'Lugar 3']);
  });

  it('otra cuenta en el mismo teléfono no los ve', () => {
    guardarReciente('u-1', hospital);
    expect(leerRecientes('u-2')).toEqual([]);
  });

  it('se borran al cerrar sesión, y lo guardado a mano o dañado no rompe nada', () => {
    guardarReciente('u-1', hospital);
    olvidarRecientes();
    expect(leerRecientes('u-1')).toEqual([]);
    window.localStorage.setItem('colectivos.recientes', '{no es json');
    expect(leerRecientes('u-1')).toEqual([]);
    window.localStorage.setItem('colectivos.recientes', JSON.stringify({ usuario: 'u-1', lugares: [{ nombre: '<b>', latitud: 'x' }, hospital] }));
    expect(leerRecientes('u-1')).toEqual([hospital]);
  });
});
