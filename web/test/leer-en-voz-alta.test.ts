import { describe, expect, it, vi } from 'vitest';
import { callar, elegirVozEspanol, leer, puedeLeer } from '../src/comun/leer-en-voz-alta';
import { PASOS } from '../src/pasajero/Guia';

const voz = (lang: string, localService = true) => ({ lang, localService, name: lang }) as SpeechSynthesisVoice;

function ventanaQueHabla(voces: SpeechSynthesisVoice[] = []) {
  const dichas: SpeechSynthesisUtterance[] = [];
  class Frase {
    lang = '';
    rate = 1;
    voice: SpeechSynthesisVoice | null = null;
    oyentes: string[] = [];
    constructor(public text: string) {}
    addEventListener(tipo: string) {
      this.oyentes.push(tipo);
    }
  }
  const speechSynthesis = {
    cancel: vi.fn(),
    speak: vi.fn((f: SpeechSynthesisUtterance) => dichas.push(f)),
    getVoices: () => voces,
  } as unknown as SpeechSynthesis;
  return { ventana: { speechSynthesis, SpeechSynthesisUtterance: Frase as unknown as typeof SpeechSynthesisUtterance }, dichas, speechSynthesis };
}

describe('Lectura en voz alta (Parte 20)', () => {
  it('sin speechSynthesis no ofrece leer y no falla', () => {
    expect(puedeLeer(null)).toBe(false);
    expect(puedeLeer({} as never)).toBe(false);
    expect(leer('Hola', null)).toBe(false);
    expect(() => callar(null)).not.toThrow();
  });

  it('prefiere la voz de Chile instalada, luego cualquier español', () => {
    expect(elegirVozEspanol([voz('en-US'), voz('es-ES'), voz('es-CL', false), voz('es_CL')])?.lang).toBe('es_CL');
    expect(elegirVozEspanol([voz('en-US'), voz('es-MX')])?.lang).toBe('es-MX');
    expect(elegirVozEspanol([voz('en-US')])).toBeNull();
  });

  it('lee en español de Chile, cortando lo que se estaba leyendo', () => {
    const { ventana, dichas, speechSynthesis } = ventanaQueHabla([voz('es-CL')]);
    expect(leer('Paso 1 de 4', ventana)).toBe(true);
    expect(speechSynthesis.cancel).toHaveBeenCalledTimes(1);
    expect(dichas).toHaveLength(1);
    expect(dichas[0]?.text).toBe('Paso 1 de 4');
    expect(dichas[0]?.lang).toBe('es-CL');
    callar(ventana);
    expect(speechSynthesis.cancel).toHaveBeenCalledTimes(2);
    // Avisa cuando termina, para que el botón vuelva a decir «Escuchar».
    leer('Paso 2 de 4', ventana, () => undefined);
    expect((dichas[1] as unknown as { oyentes: string[] }).oyentes).toEqual(['end', 'error']);
  });
});

describe('Guía «Así funciona» (Parte 20)', () => {
  it('explica el flujo nuevo y no nombra botones que ya no existen', () => {
    const todo = PASOS.map((p) => `${p.titulo} ${p.texto}`).join(' ');
    expect(PASOS).toHaveLength(4);
    expect(todo).toContain('Avisar al conductor');
    expect(todo).toContain('código');
    expect(todo).not.toMatch(/Estoy esperando|Me subí|Ya bajé/);
  });
});
