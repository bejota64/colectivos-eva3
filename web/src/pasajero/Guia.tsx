/**
 * Guia de cuatro pasos la primera vez que alguien entra. Se puede volver a ver
 * desde el menu («¿Cómo funciona?»). Que ya se vio se recuerda solo en este
 * navegador.
 *
 * Parte 20 (pruebas de usabilidad del 08-12-2026):
 * - explica el flujo nuevo (pedir, código, el conductor marca subida y bajada);
 *   la guía anterior todavía hablaba de «Estoy esperando» y «Me subí»;
 * - cada paso muestra cómo se ve el botón o el dato en la app, para
 *   reconocerlo en vez de tener que leer y recordar;
 * - «Escuchar» lee el paso en voz alta con la voz del teléfono.
 */
import { useState, type ReactNode } from 'react';
import { BusFront, Hand, MapPin, Star, Volume2, VolumeX } from 'lucide-react';
import { Dialogo } from '../comun/componentes/Dialogo';
import { preferencias } from '../comun/geo';
import { callar, leer, puedeLeer } from '../comun/leer-en-voz-alta';

interface Paso {
  Icono: typeof MapPin;
  titulo: string;
  texto: string;
  ejemplo: ReactNode;
}

export const PASOS: Paso[] = [
  {
    Icono: MapPin,
    titulo: 'Elige hacia dónde vas',
    texto:
      'Arriba, en «¿Hacia dónde vas?», toca tu destino. El mapa te muestra el colectivo que viene y cuántos asientos libres trae.',
    ejemplo: (
      <div className="guia-ejemplo-sentidos">
        <span className="activo">Al Hospital</span>
        <span>A la Plaza</span>
      </div>
    ),
  },
  {
    Icono: Hand,
    titulo: 'Pide el colectivo',
    texto:
      'Elige «El primero que venga» o un colectivo de la lista. Di cuántos son, contándote a ti, y toca «Avisar al conductor». Espera en la calle del recorrido.',
    ejemplo: (
      <span className="guia-ejemplo-boton">
        <Hand size={22} aria-hidden="true" />
        Avisar al conductor
      </span>
    ),
  },
  {
    Icono: BusFront,
    titulo: 'Dile tu código al conductor',
    texto:
      'Cuando te acepten, verás qué auto te va a buscar, en cuántos minutos llega y tu código. Al subir, dile el código: él marca que subiste. Pagas en efectivo, como siempre.',
    ejemplo: (
      <span className="guia-ejemplo-codigo">
        <b>
          <small>Tu código</small>100
        </b>
        <span>
          Al subir di: <strong>«Somos el 100»</strong>
        </span>
      </span>
    ),
  },
  {
    Icono: Star,
    titulo: 'Al bajar, repite tu código',
    texto:
      'Tu código sigue en la pantalla mientras viajas. Al bajar, díselo otra vez al conductor: él marca que te bajaste. Después puedes calificar el viaje, felicitar al conductor o reportar un problema.',
    ejemplo: (
      <span className="guia-ejemplo-codigo">
        <b>
          <small>Grupo</small>100
        </b>
        <span>
          Al bajar di: <strong>«Me bajo, el 100»</strong>
        </span>
      </span>
    ),
  },
];

export function guiaVista(): boolean {
  return preferencias.leer('guia') === 'vista';
}

export function Guia({ abierta, alCerrar }: { abierta: boolean; alCerrar(): void }) {
  const [paso, setPaso] = useState(0);
  const [leyendo, setLeyendo] = useState(false);
  const actual = PASOS[paso] ?? PASOS[0];
  const ultimo = paso === PASOS.length - 1;
  const conVoz = puedeLeer();

  /** Al cambiar de paso o cerrar la guía se deja de leer. */
  function irA(siguiente: number) {
    callar();
    setLeyendo(false);
    setPaso(siguiente);
  }

  function cerrar() {
    irA(0);
    preferencias.guardar('guia', 'vista');
    alCerrar();
  }

  function escuchar() {
    if (!actual) return;
    if (leyendo) {
      callar();
      setLeyendo(false);
      return;
    }
    setLeyendo(leer(`Paso ${paso + 1} de ${PASOS.length}. ${actual.titulo}. ${actual.texto}`, undefined, () => setLeyendo(false)));
  }

  if (!actual) return null;
  const { Icono } = actual;
  return (
    <Dialogo abierto={abierta} alCerrar={cerrar} titulo="Así funciona">
      <div className="guia">
        <div className="guia-cabeza">
          <span className="guia-icono" aria-hidden="true">
            <Icono size={34} />
          </span>
          {conVoz && (
            <button type="button" className="boton boton-secundario guia-escuchar" onClick={escuchar} aria-pressed={leyendo}>
              {leyendo ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
              {leyendo ? 'Callar' : 'Escuchar'}
            </button>
          )}
        </div>
        <p className="guia-paso">
          Paso {paso + 1} de {PASOS.length}
        </p>
        <h3>{actual.titulo}</h3>
        <p>{actual.texto}</p>
        <div className="guia-ejemplo">
          <p className="guia-ejemplo-titulo">En la app se ve así</p>
          <div aria-hidden="true">{actual.ejemplo}</div>
        </div>
        <div className="guia-puntos" aria-hidden="true">
          {PASOS.map((p, i) => (
            <i key={p.titulo} className={i === paso ? 'activo' : ''} />
          ))}
        </div>
      </div>
      <div className="dialogo-acciones">
        <button
          type="button"
          className="boton boton-principal boton-ancho boton-grande"
          onClick={() => (ultimo ? cerrar() : irA(paso + 1))}
        >
          {ultimo ? 'Entendido' : 'Siguiente'}
        </button>
        {paso > 0 && (
          <button type="button" className="boton boton-secundario boton-ancho" onClick={() => irA(paso - 1)}>
            Atrás
          </button>
        )}
        {!ultimo && (
          <button type="button" className="boton boton-texto" onClick={cerrar}>
            Saltar
          </button>
        )}
      </div>
    </Dialogo>
  );
}
