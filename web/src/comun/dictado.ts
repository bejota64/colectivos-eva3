/**
 * Dictado: decir un lugar en vez de escribirlo (Parte 20, para quien no sabe
 * o no puede escribir en el teléfono).
 *
 * Usa el reconocimiento de voz del navegador (Chrome en Android, Safari en
 * iPhone). La app solo recibe el texto; el audio lo procesa el servicio de
 * dictado del navegador (Google o Apple), como en el teclado del teléfono.
 * Si el navegador no lo tiene, el botón del micrófono no se muestra.
 */

/** Lo minimo que se usa del reconocimiento de voz (los tipos del DOM no lo traen en todos los navegadores). */
interface ResultadoVoz {
  readonly results: ArrayLike<ArrayLike<{ readonly transcript: string }> & { readonly isFinal?: boolean }>;
}
interface ErrorVoz {
  readonly error: string;
}
export interface Reconocedor {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start(): void;
  abort(): void;
  addEventListener(tipo: 'result', fn: (e: ResultadoVoz) => void): void;
  addEventListener(tipo: 'error', fn: (e: ErrorVoz) => void): void;
  addEventListener(tipo: 'end', fn: () => void): void;
}
type ConstructorReconocedor = new () => Reconocedor;
export type VentanaDictado = { SpeechRecognition?: ConstructorReconocedor; webkitSpeechRecognition?: ConstructorReconocedor };

function ventanaActual(): VentanaDictado | null {
  return typeof window === 'undefined' ? null : (window as unknown as VentanaDictado);
}

function constructor(ventana: VentanaDictado | null): ConstructorReconocedor | null {
  return ventana?.SpeechRecognition ?? ventana?.webkitSpeechRecognition ?? null;
}

/** true si el navegador puede dictar. */
export function puedeDictar(ventana: VentanaDictado | null = ventanaActual()): boolean {
  return constructor(ventana) !== null;
}

/** El mensaje para la persona según el error del navegador. */
export function mensajeErrorDictado(codigo: string): string {
  switch (codigo) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'El teléfono no dejó usar el micrófono. Permítelo para esta página o escribe el lugar.';
    case 'no-speech':
      return 'No te escuchamos. Toca el micrófono y di el lugar cerca del teléfono.';
    case 'audio-capture':
      return 'No encontramos el micrófono del teléfono. Escribe el lugar.';
    case 'network':
      return 'Para dictar se necesita internet. Revisa la conexión o escribe el lugar.';
    default:
      return 'No pudimos entenderte. Prueba otra vez o escribe el lugar.';
  }
}

export interface OpcionesDictado {
  /** El texto reconocido (la mejor alternativa). */
  alTexto(texto: string): void;
  /** Terminó: con un mensaje si hubo un error (cancelar no es error). */
  alTerminar(error?: string): void;
}

/**
 * Escucha una frase en español de Chile. Devuelve una función para cancelar,
 * o null si el navegador no puede dictar.
 */
export function dictar(opciones: OpcionesDictado, ventana: VentanaDictado | null = ventanaActual()): (() => void) | null {
  const Clase = constructor(ventana);
  if (!Clase) return null;
  const reconocedor = new Clase();
  reconocedor.lang = 'es-CL';
  reconocedor.interimResults = false;
  reconocedor.continuous = false;
  reconocedor.maxAlternatives = 1;
  let error: string | undefined;
  let cancelado = false;
  reconocedor.addEventListener('result', (evento) => {
    const texto = Array.from(evento.results)
      .map((r) => r[0]?.transcript ?? '')
      .join(' ')
      .trim();
    if (texto) opciones.alTexto(texto);
  });
  reconocedor.addEventListener('error', (evento) => {
    // «aborted» es cuando la persona cancela: no se muestra como error.
    if (evento.error !== 'aborted') error = mensajeErrorDictado(evento.error);
  });
  reconocedor.addEventListener('end', () => {
    opciones.alTerminar(cancelado ? undefined : error);
  });
  try {
    reconocedor.start();
  } catch {
    // Algunos navegadores lanzan si ya hay otro dictado en curso.
    opciones.alTerminar(mensajeErrorDictado('desconocido'));
    return null;
  }
  return () => {
    cancelado = true;
    reconocedor.abort();
  };
}
