import { armarVocabulario, corregirPalabra, corregirTexto, distancia } from './corrector';

/** Un vocabulario chico con calles y comunas reales del catalogo. */
const vocabulario = armarVocabulario([
  'Av. Concha y Toro Puente Alto',
  'Doctor Sotero del Rio Puente Alto',
  'Av. Vicuña Mackenna La Florida',
  'Av. Tobalaba Peñalolén',
  'Eyzaguirre Puente Alto',
  'Gabriela Mistral Puente Alto',
]);

describe('Corrector de faltas de ortografía (Parte 20)', () => {
  it('mide la distancia con trasposiciones y corta temprano', () => {
    expect(distancia('plasa', 'plaza')).toBe(1);
    expect(distancia('hopsital', 'hospital')).toBe(1);
    expect(distancia('makena', 'mackenna')).toBe(2);
    expect(distancia('tobalaba', 'tobalaba')).toBe(0);
    // Mas lejos que el maximo: devuelve maximo + 1 sin terminar la cuenta.
    expect(distancia('florida', 'mackenna', 2)).toBe(3);
  });

  it('corrige las faltas típicas de quien escribe apurado', () => {
    expect(corregirTexto('plasa puente alto', vocabulario)).toBe('plaza puente alto');
    expect(corregirTexto('ospital sotero del rio', vocabulario)).toBe('hospital sotero del rio');
    expect(corregirTexto('consha y toro', vocabulario)).toBe('concha y toro');
    expect(corregirTexto('Vicuña Makena', vocabulario)).toBe('vicuna mackenna');
    expect(corregirTexto('tobalava', vocabulario)).toBe('tobalaba');
    expect(corregirTexto('eyzaguire', vocabulario)).toBe('eyzaguirre');
  });

  it('no toca lo que está bien escrito, los números ni las palabras cortas', () => {
    expect(corregirTexto('Gabriela Mistral', vocabulario)).toBeNull();
    expect(corregirTexto('Concha y Toro 1690', vocabulario)).toBeNull();
    expect(corregirPalabra('del', vocabulario)).toBeNull();
    expect(corregirPalabra('1690', vocabulario)).toBeNull();
  });

  it('no inventa: si nada se parece, deja el texto como estaba', () => {
    expect(corregirTexto('donde la tia', vocabulario)).toBeNull();
    expect(corregirPalabra('xqwzrt', vocabulario)).toBeNull();
  });

  it('ante un empate prefiere las palabras comunes de lugares', () => {
    // «plaza» viene de la lista de palabras comunes; «playa» no esta.
    expect(corregirPalabra('plaxa', vocabulario)).toBe('plaza');
  });
});
