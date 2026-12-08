import type { ConfigService } from '@nestjs/config';
import { aLugares, type Buscar, GeocodificadorServicio } from './geocodificador.servicio';

const configuracion = (valores: Record<string, string>) =>
  ({ get: (clave: string) => valores[clave] }) as unknown as ConfigService;

const NOMINATIM = [
  { lat: '-33.51976', lon: '-70.59618', name: 'Avenida Vicuña Mackenna', address: { road: 'Avenida Vicuña Mackenna', city: 'La Florida' } },
  { lat: '48.85', lon: '2.35', name: 'París' },
  { lat: 'x', lon: '-70.6', name: 'Sin coordenadas' },
];

describe('Buscador de direcciones (Nominatim)', () => {
  it('solo deja lugares dentro de Chile, con nombre y comuna', () => {
    expect(aLugares(NOMINATIM)).toEqual([
      { nombre: 'Avenida Vicuña Mackenna', detalle: 'La Florida', latitud: -33.51976, longitud: -70.59618, fuente: 'osm' },
    ]);
    expect(aLugares({ error: 'x' })).toEqual([]);
  });

  it('manda solo el texto, se identifica y guarda la respuesta: la misma búsqueda no se repite', async () => {
    const llamadas: { url: string; opciones: RequestInit }[] = [];
    const buscar: Buscar = (url, opciones) => {
      llamadas.push({ url, opciones });
      return Promise.resolve(new Response(JSON.stringify(NOMINATIM), { status: 200 }));
    };
    const servicio = new GeocodificadorServicio(configuracion({ NODE_ENV: 'production' }), buscar);
    expect(await servicio.buscar('Vicuña Mackenna')).toHaveLength(1);
    expect(await servicio.buscar('  vicuña mackenna ')).toHaveLength(1);
    expect(llamadas).toHaveLength(1);
    const url = new URL(llamadas[0]?.url ?? '');
    expect(url.searchParams.get('q')).toBe('Vicuña Mackenna');
    expect(url.searchParams.get('countrycodes')).toBe('cl');
    expect(url.searchParams.has('lat')).toBe(false);
    const cabeceras = (llamadas[0]?.opciones.headers ?? {}) as Record<string, string>;
    expect(cabeceras['User-Agent']).toMatch(/SistemaIntegralColectivos/);
  });

  it('si Nominatim falla, responde vacío y la búsqueda sigue con el catálogo', async () => {
    const servicio = new GeocodificadorServicio(configuracion({ NODE_ENV: 'production' }), () => Promise.reject(new Error('sin red')));
    await expect(servicio.buscar('Hospital')).resolves.toEqual([]);
  });

  it('en las pruebas automáticas no sale a internet', async () => {
    let llamado = false;
    const servicio = new GeocodificadorServicio(configuracion({ NODE_ENV: 'test' }), () => {
      llamado = true;
      return Promise.resolve(new Response('[]'));
    });
    await servicio.buscar('Plaza');
    expect(llamado).toBe(false);
  });
});
