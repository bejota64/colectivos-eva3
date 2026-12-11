import { describe, expect, it } from 'vitest';
import { deletrearPatente, textoCodigo, textoProximo } from '../src/pasajero/textos-voz';

const auto = { patente: 'ZZZZ01', vehiculo: 'Nissan Versa', asientos_disponibles: 3, minutos_estimados: 4 };
const aqui = { destino: 'Hospital Sótero del Río', hayUbicacion: true, lejos: false };

describe('lo que la app dice en voz alta (Parte 20)', () => {
  it('la patente se dice letra por letra', () => {
    expect(deletrearPatente('ZZZZ01')).toBe('Z Z Z Z 0 1');
    expect(deletrearPatente('AB·CD-12')).toBe('A B C D 1 2');
  });

  it('el próximo colectivo: patente, auto, asientos, minutos y qué tocar', () => {
    expect(textoProximo(auto, aqui)).toBe(
      'El próximo colectivo hacia Hospital Sótero del Río es el Z Z Z Z 0 1, un Nissan Versa. Trae 3 asientos libres. ' +
        'Llega en 4 minutos. Para pedirlo, elige cuántos son y toca «Avisar al conductor».',
    );
    expect(textoProximo({ ...auto, asientos_disponibles: 1, minutos_estimados: 1 }, aqui)).toContain('Trae 1 asiento libre. Llega en 1 minuto.');
    expect(textoProximo({ ...auto, minutos_estimados: 0 }, aqui)).toContain('Ya está llegando.');
  });

  it('un colectivo completo no invita a pedirlo', () => {
    const texto = textoProximo({ ...auto, asientos_disponibles: 0 }, aqui);
    expect(texto).toContain('Va completo.');
    expect(texto).not.toContain('Avisar al conductor');
  });

  it('sin minutos dice por qué', () => {
    const sinMinutos = { ...auto, minutos_estimados: null };
    expect(textoProximo(sinMinutos, { ...aqui, hayUbicacion: false })).toContain('Activa tu ubicación');
    expect(textoProximo(sinMinutos, { ...aqui, lejos: true })).toContain('Estás lejos del recorrido');
    expect(textoProximo(sinMinutos, aqui)).toContain('Ya pasó por donde estás.');
    expect(textoProximo(null, aqui)).toBe('No hay colectivos en servicio hacia Hospital Sótero del Río en este momento. La pantalla se actualiza sola.');
  });

  it('el código se repite y dice qué auto viene', () => {
    expect(textoCodigo(200, auto)).toBe(
      'Tu código es 200. Repito: 200. Te va a buscar el colectivo Z Z Z Z 0 1, un Nissan Versa. ' +
        'Espera en la calle y dile tu código al conductor al subir, y otra vez al bajar.',
    );
    expect(textoCodigo(100, null)).toContain('Un colectivo te va a buscar.');
  });
});
