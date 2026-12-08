import {
  asientosLibres,
  estadoVigente,
  metrosPorRecorrer,
  motivoParaRechazarSolicitud,
  RESPUESTA_MAXIMA_MS,
  segundosParaResponder,
  siguienteCodigo,
  yaPaso,
} from './reglas-solicitud';

describe('Reglas del flujo nuevo (solicitud, codigo y asientos)', () => {
  const AHORA = new Date('2026-12-09T12:00:00Z');
  const en = (ms: number) => new Date(AHORA.getTime() + ms);

  it('una solicitud pendiente vence sola a los 30 s, sin que nadie la toque', () => {
    const aviso = { estado: 'pendiente' as const, responder_antes: en(RESPUESTA_MAXIMA_MS) };
    expect(estadoVigente(aviso, en(29_000))).toBe('pendiente');
    expect(estadoVigente(aviso, en(30_000))).toBe('vencido');
    expect(estadoVigente({ estado: 'aceptado', responder_antes: en(-1) }, AHORA)).toBe('aceptado');
    expect(estadoVigente({}, AHORA)).toBe('pendiente');
  });

  it('los segundos para responder salen del reloj del servidor, entre 0 y 30', () => {
    expect(segundosParaResponder(en(30_000), AHORA)).toBe(30);
    expect(segundosParaResponder(en(12_400), AHORA)).toBe(13);
    expect(segundosParaResponder(en(-5_000), AHORA)).toBe(0);
    expect(segundosParaResponder(en(10 * 86_400_000), AHORA)).toBe(30);
    expect(segundosParaResponder(undefined, AHORA)).toBe(0);
  });

  it('el codigo es el menor multiplo de 100 libre, y se reutiliza cuando el grupo baja', () => {
    expect(siguienteCodigo([])).toBe(100);
    expect(siguienteCodigo([100, 200])).toBe(300);
    expect(siguienteCodigo([200, 300])).toBe(100);
    expect(siguienteCodigo([100, 200, 300, 400, 500, 600, 700, 800, 900])).toBeNull();
  });

  it('los grupos aceptados que aun no suben apartan sus asientos', () => {
    expect(asientosLibres(3, 2)).toBe(1);
    expect(asientosLibres(1, 2)).toBe(0);
  });

  it('un auto que ya paso no se puede pedir; el ruido del GPS (50 m) no cuenta como pasado', () => {
    expect(yaPaso(1500, 1463)).toBe(false);
    expect(yaPaso(1514, 1463)).toBe(true);
    expect(metrosPorRecorrer(977, 1463)).toBe(486);
    expect(metrosPorRecorrer(1500, 1463)).toBe(0);
  });

  it('no se pide para mas personas que asientos libres, ni a un auto sin señal o que ya paso', () => {
    const base = { personas: 2, asientosLibres: 3, edadSenalS: 5, yaPaso: false };
    expect(motivoParaRechazarSolicitud(base)).toBeNull();
    expect(motivoParaRechazarSolicitud({ ...base, personas: 4 })).toBe('Ese colectivo tiene 3 asientos libres');
    expect(motivoParaRechazarSolicitud({ ...base, asientosLibres: 1 })).toBe('Ese colectivo tiene 1 asiento libre');
    expect(motivoParaRechazarSolicitud({ ...base, asientosLibres: 0 })).toBe('Ese colectivo va lleno. Elige otro');
    expect(motivoParaRechazarSolicitud({ ...base, yaPaso: true })).toMatch(/ya pasó/);
    expect(motivoParaRechazarSolicitud({ ...base, edadSenalS: 121 })).toMatch(/señal/);
    expect(motivoParaRechazarSolicitud({ ...base, edadSenalS: null })).toMatch(/señal/);
  });
});
