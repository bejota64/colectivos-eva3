import { describe, expect, it, vi } from 'vitest';
import { dictar, mensajeErrorDictado, puedeDictar, type VentanaDictado } from '../src/comun/dictado';

interface Falso {
  abortado: boolean;
  emitir(tipo: string, datos: object): void;
}

/** Un reconocedor de voz falso: la prueba decide qué «escucha». */
function ventanaCon(guion: (r: Falso) => void, { fallaAlEmpezar = false } = {}) {
  const creados: ReconocedorFalso[] = [];
  class ReconocedorFalso extends EventTarget implements Falso {
    lang = '';
    interimResults = true;
    continuous = true;
    maxAlternatives = 5;
    abortado = false;
    constructor() {
      super();
      creados.push(this);
    }
    start() {
      if (fallaAlEmpezar) throw new Error('ya hay otro dictado');
      guion(this);
    }
    abort() {
      this.abortado = true;
      this.emitir('error', { error: 'aborted' });
      this.emitir('end', {});
    }
    emitir(tipo: string, datos: object) {
      this.dispatchEvent(Object.assign(new Event(tipo), datos));
    }
  }
  return { ventana: { webkitSpeechRecognition: ReconocedorFalso } as unknown as VentanaDictado, creados };
}

describe('dictado (Parte 20: decir el lugar en vez de escribirlo)', () => {
  it('sin reconocimiento de voz en el navegador no se ofrece', () => {
    expect(puedeDictar({})).toBe(false);
    expect(puedeDictar(null)).toBe(false);
    expect(dictar({ alTexto: vi.fn(), alTerminar: vi.fn() }, {})).toBeNull();
  });

  it('escucha en español de Chile, una sola frase, y entrega el texto', () => {
    const { ventana, creados } = ventanaCon((r) => {
      r.emitir('result', { results: [[{ transcript: ' hospital sotero del rio ' }]] });
      r.emitir('end', {});
    });
    const alTexto = vi.fn();
    const alTerminar = vi.fn();
    expect(puedeDictar(ventana)).toBe(true);
    expect(dictar({ alTexto, alTerminar }, ventana)).toBeTypeOf('function');
    expect(creados[0]).toMatchObject({ lang: 'es-CL', interimResults: false, continuous: false, maxAlternatives: 1 });
    expect(alTexto).toHaveBeenCalledWith('hospital sotero del rio');
    expect(alTerminar).toHaveBeenCalledWith(undefined);
  });

  it('si el teléfono no deja usar el micrófono, lo explica en palabras simples', () => {
    const { ventana } = ventanaCon((r) => {
      r.emitir('error', { error: 'not-allowed' });
      r.emitir('end', {});
    });
    const alTerminar = vi.fn();
    dictar({ alTexto: vi.fn(), alTerminar }, ventana);
    expect(alTerminar).toHaveBeenCalledWith(mensajeErrorDictado('not-allowed'));
    expect(mensajeErrorDictado('not-allowed')).toContain('micrófono');
    expect(mensajeErrorDictado('no-speech')).toContain('No te escuchamos');
  });

  it('cancelar no se muestra como error', () => {
    const { ventana, creados } = ventanaCon(() => undefined);
    const alTerminar = vi.fn();
    const cancelar = dictar({ alTexto: vi.fn(), alTerminar }, ventana);
    cancelar?.();
    expect(creados[0]?.abortado).toBe(true);
    expect(alTerminar).toHaveBeenCalledWith(undefined);
  });

  it('si el navegador no puede empezar, avisa y no queda escuchando', () => {
    const { ventana } = ventanaCon(() => undefined, { fallaAlEmpezar: true });
    const alTerminar = vi.fn();
    expect(dictar({ alTexto: vi.fn(), alTerminar }, ventana)).toBeNull();
    expect(alTerminar).toHaveBeenCalledWith(mensajeErrorDictado('desconocido'));
  });
});
