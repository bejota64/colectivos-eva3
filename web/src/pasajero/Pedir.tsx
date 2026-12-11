/**
 * Flujo nuevo (EVA 4): el pasajero no maneja el viaje. Solo elige un
 * colectivo (o «el primero que venga»), dice cuántos son y espera. El
 * conductor acepta y marca la subida; la app muestra el código del grupo.
 */
import { BellRing, BusFront, Check, Clock, UsersRound, WifiOff } from 'lucide-react';
import { BotonEscuchar } from '../comun/componentes/BotonEscuchar';
import { Patente } from '../comun/componentes/Letrero';
import { OpcionRadio } from '../comun/componentes/OpcionRadio';
import type { ColectivoEnRuta } from '../comun/tipos';
import { textoCodigo } from './textos-voz';

/** El auto elegido, o «primero» para avisar a todos los que vienen con asientos. */
export type Eleccion = string | 'primero';

function textoMinutos(c: ColectivoEnRuta): string {
  if (c.minutos_estimados === null) return 'En el recorrido';
  if (c.minutos_estimados <= 0) return 'Está llegando';
  return `Llega en ${c.minutos_estimados} min`;
}

/** Colectivos que vienen: sin los que ya pasaron, ordenados por minutos. */
export function vienenHaciaTi(colectivos: ColectivoEnRuta[]): ColectivoEnRuta[] {
  return colectivos
    .filter((c) => c.viene_hacia_ti !== false)
    .toSorted((a, b) => (a.minutos_estimados ?? Infinity) - (b.minutos_estimados ?? Infinity));
}

/** Máximo de personas para la elección: los asientos del auto, o 4 para «el primero que venga». */
export function maximoPersonas(eleccion: Eleccion, colectivos: ColectivoEnRuta[]): number {
  if (eleccion === 'primero') return 4;
  return colectivos.find((c) => c.jornada_id === eleccion)?.asientos_disponibles ?? 4;
}

interface PropsLista {
  colectivos: ColectivoEnRuta[];
  cargando: boolean;
  eleccion: Eleccion;
  alElegir(eleccion: Eleccion): void;
  /** Hace cuántos segundos llegó la última lista, si la última consulta falló (H-05). */
  sinConexionHaceS: number | null;
}

/** «Vienen hacia ti», estilo Uber: los llenos se ven apagados y no se pueden pedir. */
export function ListaVienen({ colectivos, cargando, eleccion, alElegir, sinConexionHaceS }: PropsLista) {
  const conAsientos = colectivos.filter((c) => c.asientos_disponibles > 0);
  return (
    <fieldset className="vienen" role="radiogroup" aria-labelledby="titulo-vienen">
      <legend id="titulo-vienen">Vienen hacia ti</legend>
      {sinConexionHaceS !== null && (
        <p className="mensaje mensaje-aviso vienen-sin-conexion" role="status">
          <WifiOff size={18} aria-hidden="true" />
          Sin conexión. Esta lista es de hace {sinConexionHaceS < 60 ? `${sinConexionHaceS} s` : `${Math.round(sinConexionHaceS / 60)} min`}.
        </p>
      )}
      {cargando && <p className="vienen-nota">Buscando colectivos…</p>}
      {!cargando && colectivos.length === 0 && (
        <p className="vienen-nota">No viene ningún colectivo hacia ti en este sentido. Puedes avisar igual: le llega al primero que entre al recorrido.</p>
      )}
      <OpcionRadio className="vienen-fila vienen-primero" marcada={eleccion === 'primero'} alElegir={() => alElegir('primero')}>
        <BellRing size={22} aria-hidden="true" />
        <span className="vienen-datos">
          <b>El primero que venga</b>
          <small>
            {conAsientos.length > 0
              ? `Avisamos a ${conAsientos.length === 1 ? 'el que trae' : `los ${conAsientos.length} que traen`} asientos`
              : 'Avisamos a los que entren al recorrido'}
          </small>
        </span>
      </OpcionRadio>
      {colectivos.map((c) => {
        const lleno = c.asientos_disponibles <= 0;
        return (
          <OpcionRadio
            key={c.jornada_id}
            className={`vienen-fila${lleno ? ' vienen-lleno' : ''}${c.atenuado ? ' vienen-atenuado' : ''}`}
            marcada={eleccion === c.jornada_id}
            deshabilitada={lleno}
            alElegir={() => alElegir(c.jornada_id)}
          >
            <Patente>{c.patente}</Patente>
            <span className="vienen-datos">
              <b>{textoMinutos(c)}</b>
              <small>
                {lleno ? 'Va lleno' : c.asientos_disponibles === 1 ? '1 asiento libre' : `${c.asientos_disponibles} asientos libres`}
                {c.atenuado ? ' · señal antigua' : ''}
              </small>
            </span>
          </OpcionRadio>
        );
      })}
    </fieldset>
  );
}

export function SelectorPersonas({ personas, maximo, alCambiar }: { personas: number; maximo: number; alCambiar(n: number): void }) {
  return (
    <fieldset className="segmentos" role="radiogroup" aria-labelledby="titulo-personas">
      <legend id="titulo-personas">¿Cuántos son? Cuéntate a ti</legend>
      {[1, 2, 3, 4].map((n) => (
        <OpcionRadio key={n} className="segmento" marcada={personas === n} deshabilitada={n > maximo} alElegir={() => alCambiar(n)}>
          <span>{n}</span>
        </OpcionRadio>
      ))}
    </fieldset>
  );
}

interface PropsEspera {
  patente: string | null;
  personas: number;
  segundosRestantes: number;
  ocupado: boolean;
  alCancelar(): void;
}

/** Esperando que el conductor acepte (30 s). */
export function EsperandoRespuesta({ patente, personas, segundosRestantes, ocupado, alCancelar }: PropsEspera) {
  return (
    <div className="estado" role="status" aria-live="polite">
      <p className="estado-marca">
        <Clock size={18} aria-hidden="true" />
        Avisando al conductor
      </p>
      <h2>{patente ? `Esperando que el ${patente} acepte` : 'Esperando que un colectivo acepte'}</h2>
      <div className="cuenta-regresiva" aria-label={`Quedan ${segundosRestantes} segundos`}>
        <b>{segundosRestantes}</b>
        <span>segundos</span>
      </div>
      <p className="estado-detalle">
        {personas === 1 ? 'Pediste para 1 persona.' : `Pediste para ${personas} personas.`}{' '}
        {patente ? 'Si no puede, te mostramos los otros que vienen.' : 'El primero que acepte te va a buscar.'}
      </p>
      <button type="button" className="boton boton-texto" onClick={alCancelar} disabled={ocupado}>
        Cancelar
      </button>
    </div>
  );
}

interface PropsAceptado {
  codigo: number;
  colectivo: ColectivoEnRuta | null;
  personas: number;
  ocupado: boolean;
  alCancelar(): void;
}

/** El conductor aceptó: el código que el grupo muestra al subir. */
export function Aceptado({ codigo, colectivo, personas, ocupado, alCancelar }: PropsAceptado) {
  return (
    <div className="estado">
      <p className="estado-marca estado-marca-ok">
        <Check size={18} aria-hidden="true" />
        {colectivo ? `El ${colectivo.patente} te va a buscar` : 'Te van a buscar'}
      </p>
      <div className="codigo-grupo" aria-label={`Tu código es ${codigo}`}>
        <span>Tu código</span>
        <b>{codigo}</b>
      </div>
      {/* Parte 20: el código en voz alta, para recordarlo sin tener que leerlo. */}
      <BotonEscuchar texto={textoCodigo(codigo, colectivo)} etiqueta="Escuchar mi código" />
      <h2>{colectivo ? textoMinutos(colectivo) : 'El colectivo viene en camino'}</h2>
      <p className="estado-detalle">
        <UsersRound size={16} aria-hidden="true" /> {personas === 1 ? '1 persona' : `${personas} personas`}. Espera en la calle
        del recorrido y muéstrale este número al conductor al subir. Él marca la subida: no tienes que tocar nada más.
      </p>
      <button type="button" className="boton boton-texto" onClick={alCancelar} disabled={ocupado}>
        Ya no lo necesito
      </button>
    </div>
  );
}

/** A bordo: lo marcó el conductor. */
export function ABordo({ patente, codigo }: { patente: string; codigo: number }) {
  return (
    <div className="estado">
      <p className="estado-marca">
        <BusFront size={18} aria-hidden="true" />
        En viaje · grupo {codigo}
      </p>
      <h2>Vas en el {patente}</h2>
      <p className="estado-detalle">
        No tienes que hacer nada más. Paga en efectivo al conductor. Cuando el conductor marque que bajaste, podrás calificar
        el viaje si quieres.
      </p>
    </div>
  );
}
