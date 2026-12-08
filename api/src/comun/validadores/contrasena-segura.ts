/**
 * Contrasenas que cumplen el largo minimo pero se adivinan con un
 * diccionario (OWASP ASVS 2.1.7). En la prueba exploratoria se creo una
 * cuenta con «aaaaaaaaaaaa» (hallazgos H-04 y D-21). Complementa la lista
 * CONTRASENAS_COMUNES de la politica (ContrasenasServicio). No se exigen
 * mayusculas ni simbolos (ASVS 2.1.9): se recomienda una frase larga.
 */
const COMUNES = new Set(
  [
    '123456789012', '1234567890123', '12345678901234', '123456789012345', '1234567890abc',
    'contraseña123', 'contrasena123', 'contraseña1234', 'contrasena1234', 'micontraseña1',
    'password1234', 'password12345', 'passwordpassword', 'password123456', 'qwerty123456',
    'qwertyuiopas', 'qwertyuiop123', 'asdfghjklñ12', 'asdfghjkl123', 'zxcvbnm12345',
    'iloveyou1234', 'teamo1234567', 'teamomucho12', 'colocolo1234', 'universidad1',
    'chile1234567', 'chilechile12', 'santiago1234', 'colectivo123', 'colectivos12',
    'administrador', 'admin1234567', 'administrador1', 'bienvenido123', 'holahola1234',
    'abcdefghijkl', 'abc123abc123', 'abcd1234abcd', '1q2w3e4r5t6y', '1qaz2wsx3edc',
    'qazwsxedcrfv', 'superman1234', 'pokemon12345', 'football1234', 'princesa1234',
  ].map((c) => c.toLowerCase()),
);
const SECUENCIAS = [
  '01234567890123456789',
  'abcdefghijklmnñopqrstuvwxyz',
  'qwertyuiopasdfghjklñzxcvbnm',
];
export const MENSAJE_CONTRASENA =
  'Esa contraseña es muy fácil de adivinar. Usa una frase de 3 o 4 palabras';

export function esContrasenaDebil(contrasena: string): boolean {
  const c = contrasena.toLowerCase().replace(/\s+/g, '');
  if (c.length === 0) return true;
  if (new Set(c).size < 4) return true; // «aaaaaaaaaaaa», «abababababab»
  if (COMUNES.has(c)) return true;
  return SECUENCIAS.some((s) => {
    const r = [...s].reverse().join('');
    return s.repeat(3).includes(c) || r.repeat(3).includes(c);
  });
}
