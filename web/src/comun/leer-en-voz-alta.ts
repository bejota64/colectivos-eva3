/**
 * Lectura en voz alta para quien lee con dificultad (pruebas de usabilidad
 * del 08-12-2026: una persona de más de 50 años no logró usar la guía sola).
 *
 * Usa la voz del propio teléfono (speechSynthesis): no se envía nada a
 * ningún servidor. Si el navegador no puede hablar, el botón «Escuchar» no
 * se muestra y el texto sigue en pantalla.
 */

type Ventana = Pick<Window, 'speechSynthesis'> & { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance };

function ventanaActual(): Ventana | null {
  return typeof window === 'undefined' ? null : window;
}

/** true si el navegador puede leer en voz alta. */
export function puedeLeer(ventana: Ventana | null = ventanaActual()): boolean {
  return Boolean(ventana?.speechSynthesis && ventana.SpeechSynthesisUtterance);
}

/**
 * Prefiere una voz en español de Chile instalada en el teléfono; si no hay,
 * cualquier español instalado; si tampoco, la que elija el navegador.
 */
function puntaje(v: SpeechSynthesisVoice): number {
  const idioma = v.lang.toLowerCase().replace('_', '-');
  if (!idioma.startsWith('es')) return 0;
  return (idioma === 'es-cl' ? 2 : 1) + (v.localService ? 0.5 : 0);
}

export function elegirVozEspanol(voces: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  let mejor: SpeechSynthesisVoice | null = null;
  for (const voz of voces) {
    if (puntaje(voz) > 0 && (!mejor || puntaje(voz) > puntaje(mejor))) mejor = voz;
  }
  return mejor;
}

/**
 * Lee el texto, cortando lo que se estuviera leyendo. `alTerminar` se llama
 * cuando termina o falla. Devuelve false si no se puede leer.
 */
export function leer(texto: string, ventana: Ventana | null = ventanaActual(), alTerminar?: () => void): boolean {
  if (!ventana || !puedeLeer(ventana) || !ventana.SpeechSynthesisUtterance) return false;
  const sintesis = ventana.speechSynthesis;
  sintesis.cancel();
  const frase = new ventana.SpeechSynthesisUtterance(texto);
  frase.lang = 'es-CL';
  frase.rate = 0.95;
  const voz = elegirVozEspanol(sintesis.getVoices());
  if (voz) frase.voice = voz;
  if (alTerminar) {
    frase.addEventListener('end', alTerminar, { once: true });
    frase.addEventListener('error', alTerminar, { once: true });
  }
  sintesis.speak(frase);
  return true;
}

/** Deja de leer (al cambiar de paso o cerrar la guía). */
export function callar(ventana: Ventana | null = ventanaActual()): void {
  if (ventana && puedeLeer(ventana)) ventana.speechSynthesis.cancel();
}
