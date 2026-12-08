import { describe, expect, it } from 'vitest';
import { enlaceSeguro, leerPunto, limpiarBusqueda } from '../src/pasajero/ComoLlegar';

describe('«¿Cómo llego?»', () => {
  it('lee los puntos de la dirección y descarta lo que no calza', () => {
    const p = new URLSearchParams('desde=-33.6012,-70.5774&desde_nombre=Tu ubicación&hasta=48.85,2.35&hasta_nombre=París');
    expect(leerPunto(p, 'desde')).toEqual({ nombre: 'Tu ubicación', latitud: -33.6012, longitud: -70.5774 });
    // Fuera de Chile, sin coordenadas o con texto: como si no hubiera punto.
    expect(leerPunto(p, 'hasta')).toBeNull();
    expect(leerPunto(new URLSearchParams('hasta=-33.6'), 'hasta')).toBeNull();
    expect(leerPunto(new URLSearchParams('hasta=abc,def'), 'hasta')).toBeNull();
    // Sin nombre: se dice que fue elegido en el mapa.
    expect(leerPunto(new URLSearchParams('hasta=-33.58,-70.58'), 'hasta')?.nombre).toBe('Punto elegido en el mapa');
  });

  it('deja la búsqueda con lo que acepta el servidor', () => {
    expect(limpiarBusqueda('  Av. O\'Higgins   1234 ')).toBe("Av. O'Higgins 1234");
    expect(limpiarBusqueda('Pasaje 3/4 <script>')).toBe('Pasaje 3 4 script');
    expect(limpiarBusqueda('x'.repeat(100))).toHaveLength(80);
  });

  it('solo enlaza a Google Maps', () => {
    const bueno = 'https://www.google.com/maps/dir/?api=1&origin=-33.6,-70.5&destination=-33.5,-70.6&travelmode=walking';
    expect(enlaceSeguro(bueno)).toBe(bueno);
    expect(enlaceSeguro('javascript:alert(1)')).toBeNull();
    expect(enlaceSeguro('https://www.google.com.evil.example/maps/dir/?api=1')).toBeNull();
  });
});
