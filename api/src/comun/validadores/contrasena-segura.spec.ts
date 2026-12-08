import { esContrasenaDebil } from './contrasena-segura';

describe('esContrasenaDebil (D-21, ASVS 2.1.7)', () => {
  it.each([
    'aaaaaaaaaaaa',
    'abababababab',
    '123456789012',
    '210987654321',
    'abcdefghijkl',
    'qwertyuiopas',
    'Contraseña123',
    'PASSWORD1234',
    'colectivo123',
  ])('rechaza %p', (c) => expect(esContrasenaDebil(c)).toBe(true));

  it.each([
    'una frase larga de semilla',
    'Clave.Prueba.2026',
    'micolectivopasaalas7',
    'perro azul come pan',
  ])('acepta %p', (c) => expect(esContrasenaDebil(c)).toBe(false));
});
