import { agrupar, enlaceAPie, minutosAPie, minutosTotales, rumbo } from './reglas-viaje';

describe('Reglas de «Cómo llegar»', () => {
  const PLAZA = { latitud: -33.6105, longitud: -70.5757 };

  it('dice hacia dónde caminar con los 8 puntos cardinales', () => {
    expect(rumbo(PLAZA, { latitud: -33.6, longitud: -70.5757 })).toBe('norte');
    expect(rumbo(PLAZA, { latitud: -33.6105, longitud: -70.56 })).toBe('este');
    expect(rumbo(PLAZA, { latitud: -33.62, longitud: -70.5757 })).toBe('sur');
    expect(rumbo(PLAZA, { latitud: -33.6105, longitud: -70.59 })).toBe('oeste');
    expect(rumbo(PLAZA, { latitud: -33.6, longitud: -70.5630 })).toBe('noreste');
    expect(rumbo(PLAZA, { latitud: -33.62, longitud: -70.5880 })).toBe('suroeste');
  });

  it('400 m a pie son 6 minutos; el total suma caminata y colectivo', () => {
    expect(minutosAPie(400)).toBe(6);
    expect(
      minutosTotales({ subida: PLAZA, bajada: PLAZA, caminarSubidaM: 400, caminarBajadaM: 300, viajeM: 8500 }),
    ).toBe(10 + 21);
  });

  it('junta las líneas que se toman y se dejan en el mismo lugar, sin cambiar el orden', () => {
    const lejos = { latitud: -33.52, longitud: -70.596 };
    const base = { caminarSubidaM: 90, caminarBajadaM: 300, viajeM: 10_000 };
    const grupos = agrupar([
      { ...base, nombre: '4008', subida: PLAZA, bajada: lejos },
      { ...base, nombre: '4017', subida: { latitud: -33.6106, longitud: -70.5758 }, bajada: lejos },
      { ...base, nombre: '4001', subida: { latitud: -33.6, longitud: -70.57 }, bajada: lejos },
    ]);
    expect(grupos.map((g) => g.map((c) => c.nombre))).toEqual([['4008', '4017'], ['4001']]);
  });

  it('el enlace a pie abre Google Maps con el origen y el destino, sin datos de la persona', () => {
    expect(enlaceAPie(PLAZA, { latitud: -33.6, longitud: -70.57 })).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=-33.610500,-70.575700&destination=-33.600000,-70.570000&travelmode=walking',
    );
  });
});
