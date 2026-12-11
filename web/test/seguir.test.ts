import { describe, expect, it } from 'vitest';
import { enfoqueSeguir } from '../src/pasajero/seguir';

const auto = { jornada_id: 'j-1', latitud: -33.61001, longitud: -70.57502 };
const persona = { latitud: -33.6123, longitud: -70.5781 };

describe('enfoqueSeguir (Parte 20: el mapa sigue al colectivo que viene)', () => {
  it('sin colectivo no hay nada que seguir', () => {
    expect(enfoqueSeguir(null, persona, 300)).toBeNull();
  });

  it('encuadra el auto y, si se sabe, a la persona', () => {
    expect(enfoqueSeguir(auto, null, 300)?.puntos).toEqual([[-33.61001, -70.57502]]);
    expect(enfoqueSeguir(auto, persona, 300)?.puntos).toEqual([
      [-33.61001, -70.57502],
      [-33.6123, -70.5781],
    ]);
  });

  it('se vuelve a encuadrar cuando el auto avanza, pero no con cada temblor del GPS de la persona', () => {
    const antes = enfoqueSeguir(auto, persona, 300)?.clave;
    // El auto avanzo unos 20 m: cambia la clave y el mapa lo sigue.
    expect(enfoqueSeguir({ ...auto, latitud: -33.61019 }, persona, 300)?.clave).not.toBe(antes);
    // La persona «se movio» 2 m por el GPS: misma clave, el mapa no salta.
    expect(enfoqueSeguir(auto, { latitud: -33.61232, longitud: -70.57811 }, 300)?.clave).toBe(antes);
  });

  it('cambiar de colectivo o el alto de la hoja tambien vuelve a encuadrar', () => {
    const antes = enfoqueSeguir(auto, persona, 300)?.clave;
    expect(enfoqueSeguir({ ...auto, jornada_id: 'j-2' }, persona, 300)?.clave).not.toBe(antes);
    expect(enfoqueSeguir(auto, persona, 120)?.clave).not.toBe(antes);
  });
});
