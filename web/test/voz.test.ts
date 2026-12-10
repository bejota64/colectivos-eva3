import { describe, expect, it, vi } from 'vitest';
import { callar, distanciaHablada, elegirVoz, hablar, textoParaVoz } from '../src/conductor/voz';

const voz = (lang: string, localService: boolean, name = lang) => ({ lang, localService, name }) as SpeechSynthesisVoice;

describe('Lectura en voz alta de la solicitud (Ley 21.377, NC-01)', () => {
  it('dice para quién es, cuántas personas son y a qué distancia', () => {
    expect(textoParaVoz({ para_este_auto: true, personas: 2, metros: 263 })).toBe(
      'Te pidieron a ti. 2 personas, a 260 metros, más adelante en tu recorrido.',
    );
    expect(textoParaVoz({ para_este_auto: false, personas: 1, metros: null })).toBe(
      'Pedido para el primero que venga. Una persona, más adelante en tu recorrido.',
    );
  });

  it('nunca dice el nombre del pasajero', () => {
    const solicitud = { nombre: 'Camila', para_este_auto: true, personas: 3, metros: 120 };
    expect(textoParaVoz(solicitud)).not.toContain('Camila');
  });

  it('dice la distancia como se habla', () => {
    expect(distanciaHablada(30)).toBe('muy cerca');
    expect(distanciaHablada(995)).toBe('a 1000 metros');
    expect(distanciaHablada(1000)).toBe('a un kilómetro');
    expect(distanciaHablada(1240)).toBe('a 1,2 kilómetros');
  });

  it('prefiere una voz del equipo y de Chile', () => {
    const elegida = elegirVoz([voz('en-US', true), voz('es-ES', false), voz('es-ES', true), voz('es-CL', true)]);
    expect(elegida?.lang).toBe('es-CL');
    expect(elegida?.localService).toBe(true);
    expect(elegirVoz([voz('en-US', true)])).toBeNull();
  });

  it('habla en español de Chile y corta lo anterior', () => {
    const dichas: { text: string; lang: string }[] = [];
    class Frase {
      lang = '';
      voice: SpeechSynthesisVoice | null = null;
      constructor(public text: string) {}
    }
    const sintesis = {
      cancel: vi.fn(),
      getVoices: () => [],
      speak: vi.fn((frase: Frase) => dichas.push({ text: frase.text, lang: frase.lang })),
    };
    const ventana = { speechSynthesis: sintesis, SpeechSynthesisUtterance: Frase } as never;
    expect(hablar('Te pidieron a ti.', ventana)).toBe(true);
    expect(sintesis.cancel).toHaveBeenCalledTimes(1);
    expect(dichas).toEqual([{ text: 'Te pidieron a ti.', lang: 'es-CL' }]);
    callar(ventana);
    expect(sintesis.cancel).toHaveBeenCalledTimes(2);
  });

  it('sin voz en el navegador no falla: quedan el sonido y la pantalla', () => {
    expect(hablar('Hola', {})).toBe(false);
    expect(() => callar({})).not.toThrow();
  });
});
