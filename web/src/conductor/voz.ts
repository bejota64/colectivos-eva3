/**
 * Lectura en voz alta de la solicitud que le llega al conductor (Ley 21.377,
 * backlog NC-01). El conductor escucha cuántas personas son y a qué
 * distancia están sin mirar la pantalla; solo la mira si decide aceptar.
 *
 * - No dice el nombre del pasajero: en el auto puede ir más gente, y así el
 *   texto no lleva ningún dato personal aunque el navegador use una voz que
 *   se genera en internet.
 * - Usa la voz del propio celular (speechSynthesis), sin librerías ni costo.
 *   Prefiere una voz instalada en el equipo y, si hay, una de Chile.
 * - Si el navegador no tiene voz o no la deja hablar (Chrome y Safari piden
 *   que la persona haya tocado la página una vez), no pasa nada: quedan el
 *   sonido, la vibración y el aviso en pantalla.
 */
import type { SolicitudConductor } from '../comun/tipos';

/** Espera para no hablar encima de los tres tonos del aviso (duran ~0,7 s). */
export const ESPERA_VOZ_MS = 800;

/** «a 260 metros», «a 1,2 kilómetros» o «muy cerca». */
export function distanciaHablada(metros: number): string {
  if (metros < 50) {
    return 'muy cerca';
  }
  if (metros < 1000) {
    return `a ${Math.round(metros / 10) * 10} metros`;
  }
  const kilometros = Math.round(metros / 100) / 10;
  if (kilometros === 1) {
    return 'a un kilómetro';
  }
  return `a ${String(kilometros).replace('.', ',')} kilómetros`;
}

/** Lo que se dice en voz alta. Mismo contenido que el aviso, sin el nombre. */
export function textoParaVoz(solicitud: Pick<SolicitudConductor, 'para_este_auto' | 'personas' | 'metros'>): string {
  const quien = solicitud.para_este_auto ? 'Te pidieron a ti' : 'Pedido para el primero que venga';
  const personas = solicitud.personas === 1 ? 'Una persona' : `${solicitud.personas} personas`;
  const donde =
    solicitud.metros === null
      ? 'más adelante en tu recorrido'
      : `${distanciaHablada(solicitud.metros)}, más adelante en tu recorrido`;
  return `${quien}. ${personas}, ${donde}.`;
}

/** Menor es mejor: una voz del equipo vale más que una de Chile que se genera en internet. */
function puntaje(voz: SpeechSynthesisVoice): number {
  return (voz.localService ? 0 : 2) + (voz.lang.toLowerCase().replace('_', '-') === 'es-cl' ? 0 : 1);
}

/** Una voz en español: primero las del equipo (no salen a internet) y, entre ellas, las de Chile. */
export function elegirVoz(voces: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  let mejor: SpeechSynthesisVoice | null = null;
  for (const voz of voces) {
    if (voz.lang.toLowerCase().startsWith('es') && (mejor === null || puntaje(voz) < puntaje(mejor))) {
      mejor = voz;
    }
  }
  return mejor;
}

interface ConVoz {
  speechSynthesis?: SpeechSynthesis;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
}

/** Dice el texto. Devuelve false si este navegador no puede hablar. */
export function hablar(texto: string, ventana: ConVoz = window): boolean {
  const sintesis = ventana.speechSynthesis;
  const Frase = ventana.SpeechSynthesisUtterance;
  if (!sintesis || typeof Frase !== 'function') {
    return false;
  }
  try {
    sintesis.cancel();
    const frase = new Frase(texto);
    frase.lang = 'es-CL';
    const voz = elegirVoz(sintesis.getVoices());
    if (voz) {
      frase.voice = voz;
      frase.lang = voz.lang;
    }
    sintesis.speak(frase);
    return true;
  } catch {
    return false;
  }
}

/** Corta lo que se esté diciendo (al aceptar, rechazar o vencer la solicitud). */
export function callar(ventana: ConVoz = window): void {
  try {
    ventana.speechSynthesis?.cancel();
  } catch {
    // Sin voz no hay nada que cortar.
  }
}
