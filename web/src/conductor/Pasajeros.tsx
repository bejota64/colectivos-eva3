/**
 * Flujo nuevo (EVA 4), lado del conductor: solicitudes tipo Uber, grupos
 * que lo esperan y grupos a bordo, identificados por su codigo (100, 200...).
 *
 * Ley 21.377: la solicitud es un solo toque grande, se lee en voz alta para
 * no tener que mirar la pantalla y vence sola a los 30 s; subida, bajada y
 * «No estaba» se marcan con el auto detenido (la API tambien lo exige).
 */
import { useEffect, useRef } from 'react';
import { MapPin, UserRoundX, UsersRound } from 'lucide-react';
import { formatoDistancia } from '../comun/formato';
import type { GrupoABordo, GrupoEsperando, SolicitudConductor } from '../comun/tipos';
import { callar, ESPERA_VOZ_MS, hablar, textoParaVoz } from './voz';

const PLAZO_S = 30;

/** Tres tonos cortos y vibracion. Solo suena con la app abierta (una web no suena en segundo plano). */
function avisarConSonido() {
  try {
    navigator.vibrate?.([250, 120, 250, 120, 250]);
  } catch {
    // Algunos navegadores no vibran: no importa.
  }
  try {
    const Contexto = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Contexto) return;
    const audio = new Contexto();
    [0, 0.25, 0.5].forEach((inicio) => {
      const tono = audio.createOscillator();
      const volumen = audio.createGain();
      tono.frequency.value = 880;
      volumen.gain.setValueAtTime(0.25, audio.currentTime + inicio);
      volumen.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + inicio + 0.18);
      tono.connect(volumen).connect(audio.destination);
      tono.start(audio.currentTime + inicio);
      tono.stop(audio.currentTime + inicio + 0.2);
    });
    window.setTimeout(() => void audio.close(), 1_500);
  } catch {
    // Sin audio (permiso del navegador): queda la vibracion y la pantalla.
  }
}

interface PropsSolicitud {
  solicitud: SolicitudConductor;
  /** Segundos que quedan: los del servidor menos lo que paso desde que llegaron. */
  restantes: number;
  ocupado: boolean;
  alAceptar(): void;
  alRechazar(): void;
}

/** Solicitud a pantalla completa, con cuenta regresiva de 30 s y lectura en voz alta. */
export function SolicitudEntrante({ solicitud, restantes, ocupado, alAceptar, alRechazar }: PropsSolicitud) {
  // La distancia se actualiza cada 3 s mientras la solicitud sigue abierta:
  // se lee una sola vez, con lo que se sabe al llegar.
  const texto = textoParaVoz(solicitud);
  const textoActual = useRef(texto);
  useEffect(() => {
    textoActual.current = texto;
  }, [texto]);
  useEffect(() => {
    avisarConSonido();
    const espera = window.setTimeout(() => hablar(textoActual.current), ESPERA_VOZ_MS);
    return () => {
      window.clearTimeout(espera);
      callar();
    };
  }, [solicitud.solicitud_id]);
  const radio = 52;
  const vuelta = 2 * Math.PI * radio;
  return (
    <div className="c-solicitud" role="alertdialog" aria-modal="true" aria-labelledby="c-solicitud-titulo" aria-describedby="c-solicitud-detalle">
      <p className="c-solicitud-tipo">{solicitud.para_este_auto ? 'Te pidieron a ti' : 'Pedido para el primero que venga'}</p>
      <div className="c-anillo" aria-label={`Quedan ${restantes} segundos`}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={radio} className="c-anillo-fondo" />
          <circle
            cx="60"
            cy="60"
            r={radio}
            className="c-anillo-avance"
            strokeDasharray={vuelta}
            strokeDashoffset={vuelta * (1 - restantes / PLAZO_S)}
          />
        </svg>
        <b>{restantes}</b>
      </div>
      <h2 id="c-solicitud-titulo">
        {solicitud.nombre} · {solicitud.personas} {solicitud.personas === 1 ? 'persona' : 'personas'}
      </h2>
      <p id="c-solicitud-detalle" className="c-solicitud-distancia">
        <MapPin size={22} aria-hidden="true" />
        {solicitud.metros !== null ? `A ${formatoDistancia(solicitud.metros)}, más adelante en tu recorrido` : 'Más adelante en tu recorrido'}
      </p>
      <div className="c-solicitud-botones">
        <button type="button" className="boton boton-principal c-boton-aceptar" onClick={alAceptar} disabled={ocupado || restantes === 0}>
          Aceptar
        </button>
        <button type="button" className="boton boton-secundario c-boton-no-puedo" onClick={alRechazar} disabled={ocupado}>
          No puedo
        </button>
      </div>
    </div>
  );
}

interface PropsEsperan {
  grupos: GrupoEsperando[];
  bloqueado: boolean;
  ocupado: boolean;
  alSubir(codigo: number): void;
  alNoEstaba(codigo: number): void;
}

/** «Te esperan»: cada grupo con su codigo; los botones se activan al llegar (200 m) y detenido. */
export function TeEsperan({ grupos, bloqueado, ocupado, alSubir, alNoEstaba }: PropsEsperan) {
  if (grupos.length === 0) return null;
  return (
    <section className="c-esperan" aria-labelledby="titulo-esperan">
      <h2 id="titulo-esperan">Te esperan</h2>
      <ul className="c-grupos">
        {grupos.map((g) => {
          const activo = g.puede_marcar && !bloqueado && !ocupado;
          return (
            <li key={g.codigo} className="c-grupo">
              <b className="c-codigo">{g.codigo}</b>
              <span className="c-grupo-datos">
                <b>{g.nombre}</b>
                <span>
                  <UsersRound size={16} aria-hidden="true" /> {g.personas} · {g.metros !== null ? formatoDistancia(g.metros) : 'sin GPS'}
                </span>
              </span>
              <span className="c-grupo-botones">
                <button type="button" className="boton boton-principal" onClick={() => alSubir(g.codigo)} disabled={!activo}>
                  Subió el {g.codigo}
                </button>
                <button type="button" className="boton boton-texto" onClick={() => alNoEstaba(g.codigo)} disabled={!activo}>
                  <UserRoundX size={18} aria-hidden="true" />
                  No estaba
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {grupos.some((g) => !g.puede_marcar) && <p className="c-nota">Los botones se activan cuando llegas donde espera el grupo.</p>}
    </section>
  );
}

interface PropsBajada {
  grupos: GrupoABordo[];
  ocupado: boolean;
  puedeSinApp: boolean;
  alBajar(codigo: number): void;
  alBajarSinApp(): void;
}

/** «¿Quién se bajó?»: al tocar un codigo se liberan los asientos de ese grupo. */
export function QuienSeBajo({ grupos, ocupado, puedeSinApp, alBajar, alBajarSinApp }: PropsBajada) {
  return (
    <div className="c-bajada">
      {grupos.length === 0 && <p className="c-nota">No va nadie que haya pedido con la app.</p>}
      <ul className="c-bajada-lista">
        {grupos.map((g) => (
          <li key={g.codigo}>
            <button type="button" className="boton boton-secundario boton-ancho c-bajada-grupo" onClick={() => alBajar(g.codigo)} disabled={ocupado}>
              <b>{g.codigo}</b>
              <span>
                {g.nombre} · {g.personas} {g.personas === 1 ? 'persona' : 'personas'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="boton boton-texto boton-ancho" onClick={alBajarSinApp} disabled={ocupado || !puedeSinApp}>
        Alguien sin app
      </button>
    </div>
  );
}
