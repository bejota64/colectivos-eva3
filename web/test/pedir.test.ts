import { describe, expect, it } from 'vitest';
import type { ColectivoEnRuta } from '../src/comun/tipos';
import { maximoPersonas, vienenHaciaTi } from '../src/pasajero/Pedir';

const auto = (jornada_id: string, minutos: number | null, asientos: number, viene: boolean | null = true): ColectivoEnRuta => ({
  jornada_id,
  patente: jornada_id.toUpperCase(),
  vehiculo: 'Auto',
  asientos_disponibles: asientos,
  nota_promedio: null,
  latitud: -33.6,
  longitud: -70.57,
  actualizado_hace_s: 5,
  atenuado: false,
  minutos_estimados: minutos,
  viene_hacia_ti: viene,
});

describe('«Vienen hacia ti» (flujo nuevo)', () => {
  it('oculta los que ya pasaron y ordena por minutos (H-01)', () => {
    const lista = vienenHaciaTi([auto('b', 9, 2), auto('a', 0, 3), auto('pasado', null, 4, false), auto('sin-ubicacion', null, 1, null)]);
    expect(lista.map((c) => c.jornada_id)).toEqual(['a', 'b', 'sin-ubicacion']);
  });

  it('no deja pedir para más personas que los asientos del auto elegido', () => {
    const lista = [auto('a', 4, 1), auto('b', 9, 3)];
    expect(maximoPersonas('a', lista)).toBe(1);
    expect(maximoPersonas('b', lista)).toBe(3);
    expect(maximoPersonas('primero', lista)).toBe(4);
  });
});
