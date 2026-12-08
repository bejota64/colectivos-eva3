/** Mensaje breve que confirma una accion ("Tarifa guardada") y se va solo. */
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

const Contexto = createContext<(texto: string) => void>(() => undefined);

export function ProveedorNotificaciones({ children }: { children: ReactNode }) {
  const [mensaje, setMensaje] = useState<{ texto: string; id: number } | null>(null);
  const contador = useRef(0);

  const notificar = useCallback((texto: string) => {
    contador.current += 1;
    setMensaje({ texto, id: contador.current });
  }, []);

  // Cada mensaje se borra solo a si mismo. Al volver de la suspension (celular
  // bloqueado 15 min) los temporizadores atrasados se disparan juntos: el del
  // mensaje anterior borraba el nuevo («Tu aviso venció» no alcanzaba a salir).
  useEffect(() => {
    if (!mensaje) return;
    const id = window.setTimeout(() => setMensaje((actual) => (actual?.id === mensaje.id ? null : actual)), 4_000);
    return () => window.clearTimeout(id);
  }, [mensaje]);

  return (
    <Contexto value={notificar}>
      {children}
      <div role="status" aria-live="polite">
        {mensaje && (
          <p key={mensaje.id} className="notificacion">
            {mensaje.texto}
          </p>
        )}
      </div>
    </Contexto>
  );
}

export function useNotificar(): (texto: string) => void {
  return use(Contexto);
}
