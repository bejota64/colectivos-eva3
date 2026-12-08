import { MAXIMO_ABORDAJES_POR_DIA, motivoPorTopeDiario } from './reglas-abordaje';

describe('Reglas del abordaje', () => {
  it('regla 9: con 5 viajes hoy puede pedir; con 6 ya no', () => {
    expect(MAXIMO_ABORDAJES_POR_DIA).toBe(6);
    expect(motivoPorTopeDiario(5)).toBeNull();
    expect(motivoPorTopeDiario(6)).toMatch(/Ya registraste 6 viajes hoy/);
  });
});
