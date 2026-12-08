import {
  metrosAlTerminal,
  motivoAsientosInvalidos,
  motivoParaNoCambiarAsientos,
  motivoParaNoCambiarSentido,
  RADIO_TERMINAL_M,
  velocidadEntre,
} from './reglas-jornada';

describe('Asientos solo con el auto detenido (Ley 21.377)', () => {
  it('acepta con el auto detenido y señal reciente', () => {
    expect(
      motivoParaNoCambiarAsientos({ velocidadKmh: 0, edadSegundos: 5 }),
    ).toBeNull();
  });

  it('rechaza en movimiento', () => {
    expect(
      motivoParaNoCambiarAsientos({ velocidadKmh: 30, edadSegundos: 5 }),
    ).toContain('detenido');
  });

  it('rechaza sin posicion o con una posicion vieja: no se puede confirmar que este detenido', () => {
    expect(motivoParaNoCambiarAsientos(null)).not.toBeNull();
    expect(
      motivoParaNoCambiarAsientos({ velocidadKmh: 0, edadSegundos: 61 }),
    ).not.toBeNull();
  });
});

describe('Asientos dentro de la capacidad (regla 3)', () => {
  it('acepta de 0 a la capacidad', () => {
    expect(motivoAsientosInvalidos(0, 4)).toBeNull();
    expect(motivoAsientosInvalidos(4, 4)).toBeNull();
  });

  it('rechaza mas que la capacidad del vehiculo', () => {
    expect(motivoAsientosInvalidos(4, 3)).not.toBeNull();
  });

  it('rechaza negativos y decimales', () => {
    expect(motivoAsientosInvalidos(-1, 4)).not.toBeNull();
    expect(motivoAsientosInvalidos(1.5, 4)).not.toBeNull();
  });
});

describe('velocidadEntre', () => {
  const a = { latitud: -33.6105, longitud: -70.5757 };
  const b = { latitud: -33.6062, longitud: -70.5764 }; // 483 m mas alla

  it('483 m en 60 s son unos 29 km/h', () => {
    const v = velocidadEntre(
      { coordenada: a, en: new Date(0) },
      { coordenada: b, en: new Date(60_000) },
    );
    expect(Math.round(v ?? 0)).toBe(29);
  });

  it('483 m en 5 s (348 km/h) es un salto imposible', () => {
    const v = velocidadEntre(
      { coordenada: a, en: new Date(0) },
      { coordenada: b, en: new Date(5_000) },
    );
    expect(v ?? 0).toBeGreaterThan(150);
  });

  it('con menos de 1 s entre muestras calcula como si fuera 1 s: un salto igual se detecta', () => {
    // Antes devolvia null y dos envios seguidos se saltaban el control (pentest PT-NEG-02).
    const v = velocidadEntre(
      { coordenada: a, en: new Date(0) },
      { coordenada: b, en: new Date(500) },
    );
    expect(v).toBeGreaterThan(1_000);
  });

  it('dos envios casi simultaneos desde el mismo lugar no son un salto', () => {
    expect(
      velocidadEntre(
        { coordenada: a, en: new Date(0) },
        { coordenada: a, en: new Date(10) },
      ),
    ).toBe(0);
  });
});

describe('Cambio de sentido solo en el terminal (CU-08)', () => {
  const LARGO = 3700;

  it('metrosAlTerminal: lo que falta para el final, nunca negativo', () => {
    expect(metrosAlTerminal(LARGO, 483)).toBe(3217);
    expect(metrosAlTerminal(LARGO, LARGO)).toBe(0);
    expect(metrosAlTerminal(LARGO, LARGO + 40)).toBe(0);
  });

  it('acepta en el terminal y justo en el borde del radio', () => {
    expect(motivoParaNoCambiarSentido(LARGO, LARGO)).toBeNull();
    expect(motivoParaNoCambiarSentido(LARGO, LARGO - RADIO_TERMINAL_M)).toBeNull();
  });

  it('rechaza un metro fuera del radio y dice cuanto falta', () => {
    expect(motivoParaNoCambiarSentido(LARGO, LARGO - RADIO_TERMINAL_M - 1)).toBe(
      'Todavía no llegas al terminal: faltan 301 m. Si necesitas dar la vuelta antes, termina la jornada y abre una nueva en el otro sentido.',
    );
  });

  it('a mitad del recorrido lo dice en kilometros', () => {
    expect(motivoParaNoCambiarSentido(LARGO, 483)).toContain('faltan 3,2 km');
  });

  it('sin posiciones en el sentido actual (recien abrio o cambio) se acepta', () => {
    expect(motivoParaNoCambiarSentido(LARGO, null)).toBeNull();
  });
});
