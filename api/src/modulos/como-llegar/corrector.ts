import { normalizar } from '../catalogo/catalogo.servicio';

/**
 * Corrector de faltas de ortografía para «¿Cómo llego?» (Parte 20).
 *
 * En las pruebas de usabilidad del 08-12-2026 una persona de más de 50 años
 * no logró buscar su destino: «todo debe tener las letras perfectas». Cuando
 * una búsqueda no encuentra nada, cada palabra que no existe se cambia por la
 * más parecida de un vocabulario de calles, comunas y terminales reales del
 * catálogo del MTT (más algunas palabras comunes de lugares), y se busca de
 * nuevo. Es como el «Quizás quisiste decir» de los buscadores.
 *
 * No se usa el buscador de OpenStreetMap para esto: su política no permite
 * sugerencias letra por letra, y el vocabulario propio funciona sin internet.
 */

/** Palabras de lugares que la gente escribe y que no siempre están en nombres de calles. */
export const PALABRAS_COMUNES = [
  'hospital', 'clinica', 'consultorio', 'cesfam', 'plaza', 'metro', 'estacion', 'mall', 'terminal', 'paradero',
  'municipalidad', 'colegio', 'liceo', 'escuela', 'universidad', 'instituto', 'iglesia', 'cementerio', 'parque',
  'supermercado', 'feria', 'mercado', 'villa', 'poblacion', 'avenida', 'calle', 'pasaje', 'esquina', 'puente', 'alto',
];

export interface Vocabulario {
  /** Palabra normalizada → cuántas veces aparece (para desempatar). */
  palabras: Map<string, number>;
}

/** Arma el vocabulario a partir de textos (calles, comunas, terminales). */
export function armarVocabulario(textos: Iterable<string>): Vocabulario {
  const palabras = new Map<string, number>();
  const sumar = (palabra: string, veces = 1) => palabras.set(palabra, (palabras.get(palabra) ?? 0) + veces);
  for (const texto of textos) {
    for (const palabra of normalizar(texto).split(/[^a-z0-9]+/)) {
      if (palabra.length >= 3 && !/^\d+$/.test(palabra)) sumar(palabra);
    }
  }
  // Las comunes cuentan mucho: ante un empate se prefieren.
  for (const palabra of PALABRAS_COMUNES) sumar(palabra, 1_000);
  return { palabras };
}

/**
 * Distancia de edición con trasposiciones (Damerau-Levenshtein restringida):
 * «plasa»→«plaza» es 1 y «hopsital»→«hospital» también. Corta apenas supera
 * el máximo, para no gastar tiempo en palabras lejanas.
 */
export function distancia(a: string, b: string, maximo = 2): number {
  if (Math.abs(a.length - b.length) > maximo) return maximo + 1;
  let antepenultima: number[] = [];
  let penultima = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      let valor = Math.min((penultima[j] ?? 0) + 1, (actual[j - 1] ?? 0) + 1, (penultima[j - 1] ?? 0) + costo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        valor = Math.min(valor, (antepenultima[j - 2] ?? 0) + 1);
      }
      actual.push(valor);
      menor = Math.min(menor, valor);
    }
    if (menor > maximo) return maximo + 1;
    antepenultima = penultima;
    penultima = actual;
  }
  return penultima[b.length] ?? maximo + 1;
}

/** Cuántas letras se pueden corregir: 1 en palabras cortas, 2 en las largas. */
function tolerancia(palabra: string): number {
  return palabra.length >= 6 ? 2 : 1;
}

/** La palabra del vocabulario más parecida, o null si no hay una suficientemente cerca. */
export function corregirPalabra(palabra: string, vocabulario: Vocabulario): string | null {
  if (palabra.length < 4 || /\d/.test(palabra) || vocabulario.palabras.has(palabra)) return null;
  const maximo = tolerancia(palabra);
  let mejor: { palabra: string; distancia: number; veces: number } | null = null;
  for (const [candidata, veces] of vocabulario.palabras) {
    const d = distancia(palabra, candidata, maximo);
    if (d > maximo) continue;
    if (!mejor || d < mejor.distancia || (d === mejor.distancia && veces > mejor.veces)) {
      mejor = { palabra: candidata, distancia: d, veces };
    }
  }
  return mejor?.palabra ?? null;
}

/**
 * Corrige el texto palabra por palabra. Devuelve null si no hay nada que
 * corregir (todas las palabras existen o ninguna tiene una parecida).
 */
export function corregirTexto(texto: string, vocabulario: Vocabulario): string | null {
  const palabras = normalizar(texto).split(' ').filter(Boolean);
  let cambio = false;
  const corregidas = palabras.map((p) => {
    const limpia = p.replace(/[^a-z0-9]/g, '');
    const corregida = corregirPalabra(limpia, vocabulario);
    if (!corregida) return p;
    cambio = true;
    return corregida;
  });
  return cambio ? corregidas.join(' ') : null;
}
