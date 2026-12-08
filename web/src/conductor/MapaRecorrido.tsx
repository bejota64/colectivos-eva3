/**
 * Mapa del recorrido para el conductor: sirve para aprender una ruta nueva.
 *
 * Se sigue solo, centrado en el auto, para no tener que tocarlo manejando
 * (Ley 21.377): con el auto en movimiento el boton de «Ver todo el
 * recorrido» se bloquea, igual que el contador de asientos. Muestra el
 * recorrido del sentido en que va, donde esta el auto y la gente que espera
 * mas adelante. No es navegacion paso a paso.
 *
 * Se descarga recien cuando el conductor lo abre (import dinamico): quien no
 * lo usa no paga el peso del mapa.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Hand, X } from 'lucide-react';
import { api } from '../comun/api';
import { Mapa, type Espera } from '../comun/componentes/Mapa';
import { formatoDistancia } from '../comun/formato';
import { useDatos, type Posicion } from '../comun/ganchos';
import { puntoEnRecorrido, RADIO_TERMINAL_M } from '../comun/geo';
import type { Coordenada, EsperaAdelante, PuntoRuta } from '../comun/tipos';

/** Cuanto recorrido por delante muestra el mapa al seguir al auto. */
const ADELANTE_M = 800;

interface Props {
  sentidoId: string;
  origen: string;
  destino: string;
  posicion: Posicion | null;
  /** Metros recorridos segun la ultima posicion aceptada por la API (null si aun no hay). */
  distanciaRuta: number | null;
  metrosAlTerminal: number | null;
  esperas: EsperaAdelante[] | null;
  enMovimiento: boolean;
  alCerrar(): void;
}

export default function MapaRecorrido({
  sentidoId,
  origen,
  destino,
  posicion,
  distanciaRuta,
  metrosAlTerminal,
  esperas,
  enMovimiento,
  alCerrar,
}: Props) {
  const recorrido = useDatos(() => api<PuntoRuta[]>(`/trazados/sentidos/${sentidoId}/recorrido`), sentidoId);
  const [verTodo, setVerTodo] = useState(false);
  const cerrar = useRef<HTMLButtonElement>(null);
  const alCerrarActual = useRef(alCerrar);
  const puntos = useMemo(() => recorrido.datos ?? [], [recorrido.datos]);

  useEffect(() => {
    alCerrarActual.current = alCerrar;
  });

  // Foco en «cerrar» solo al abrir (no en cada posicion nueva) y Escape para salir.
  useEffect(() => {
    cerrar.current?.focus();
    const conEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') alCerrarActual.current();
    };
    document.addEventListener('keydown', conEscape);
    return () => document.removeEventListener('keydown', conEscape);
  }, []);

  // Las esperas llegan como «a X m adelante»: se ubican sobre el recorrido desde donde va el auto.
  const marcas = useMemo<Espera[]>(() => {
    if (distanciaRuta === null || puntos.length < 2) return [];
    return (esperas ?? []).flatMap((e) => {
      const punto = puntoEnRecorrido(puntos, distanciaRuta + e.metros_adelante);
      return punto ? [{ clave: `${e.numero_tramo}-${e.metros_adelante}`, ...punto, personas: e.personas }] : [];
    });
  }, [esperas, distanciaRuta, puntos]);

  // Seguir al auto: cada posicion nueva vuelve a encuadrar el auto y los
  // proximos 800 m del recorrido (para ver la siguiente vuelta), sin tocarlo.
  const enfocar = useMemo(() => {
    if (puntos.length < 2) return null;
    if (verTodo || !posicion) {
      return { clave: `todo-${sentidoId}`, puntos: puntos.map((p): Coordenada => [p.latitud, p.longitud]) };
    }
    const tramo: Coordenada[] = [[posicion.latitud, posicion.longitud]];
    if (distanciaRuta !== null) {
      const hasta = distanciaRuta + ADELANTE_M;
      for (const p of puntos) {
        if (p.distancia_acumulada_m > distanciaRuta && p.distancia_acumulada_m < hasta) tramo.push([p.latitud, p.longitud]);
      }
      const fin = puntoEnRecorrido(puntos, hasta);
      if (fin) tramo.push([fin.latitud, fin.longitud]);
    }
    return { clave: `auto-${posicion.latitud}-${posicion.longitud}`, puntos: tramo };
  }, [verTodo, posicion, puntos, sentidoId, distanciaRuta]);

  const estadoTerminal =
    metrosAlTerminal === null
      ? `Desde ${origen}`
      : metrosAlTerminal <= RADIO_TERMINAL_M
        ? 'Llegaste al terminal'
        : `Faltan ${formatoDistancia(metrosAlTerminal)} para el terminal`;

  return (
    <div className="c-mapa" role="dialog" aria-modal="true" aria-labelledby="titulo-mapa-recorrido">
      <header className="c-mapa-barra">
        <div>
          <h2 id="titulo-mapa-recorrido">Hacia {destino}</h2>
          <p>{estadoTerminal}</p>
        </div>
        <button ref={cerrar} type="button" className="c-mapa-cerrar" onClick={alCerrar} aria-label="Cerrar el mapa">
          <X size={28} aria-hidden="true" />
        </button>
      </header>
      {recorrido.error ? (
        <p className="mensaje mensaje-error c-margen" role="alert">
          {recorrido.error}
        </p>
      ) : (
        <Mapa
          className="c-mapa-lienzo"
          recorrido={puntos}
          miUbicacion={posicion}
          esperas={marcas}
          enfocar={enfocar}
        />
      )}
      <footer className="c-mapa-pie">
        {enMovimiento ? (
          <p className="c-bloqueo" role="status">
            <Hand size={20} aria-hidden="true" />
            El mapa te sigue solo. No lo toques mientras manejas.
          </p>
        ) : (
          <button type="button" className="boton boton-secundario boton-ancho" onClick={() => setVerTodo((v) => !v)}>
            {verTodo ? 'Seguir al auto' : 'Ver todo el recorrido'}
          </button>
        )}
      </footer>
    </div>
  );
}
