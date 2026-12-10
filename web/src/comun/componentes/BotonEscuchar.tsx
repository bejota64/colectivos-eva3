/**
 * Botón «Escuchar» (Parte 20): lee un texto con la voz del teléfono, para
 * quien lee con dificultad. Si el navegador no puede hablar, no se muestra.
 * Un segundo toque calla. Al salir de la pantalla deja de leer.
 */
import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { callar, leer, puedeLeer } from '../leer-en-voz-alta';

interface Props {
  texto: string;
  /** Texto del botón; por defecto «Escuchar». */
  etiqueta?: string;
  className?: string;
}

export function BotonEscuchar({ texto, etiqueta = 'Escuchar', className = '' }: Props) {
  const [leyendo, setLeyendo] = useState(false);
  useEffect(() => () => callar(), []);
  if (!puedeLeer()) return null;
  return (
    <button
      type="button"
      className={`boton boton-secundario boton-escuchar ${className}`.trim()}
      aria-pressed={leyendo}
      onClick={() => {
        if (leyendo) {
          callar();
          setLeyendo(false);
          return;
        }
        setLeyendo(leer(texto, undefined, () => setLeyendo(false)));
      }}
    >
      {leyendo ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
      {leyendo ? 'Callar' : etiqueta}
    </button>
  );
}
