/**
 * «¿Cómo llego?» (EVA 4): de un punto a otro con un solo colectivo, aunque
 * la linea todavia no use la aplicacion (catalogo oficial del MTT).
 *
 * - El lugar se busca al tocar «Buscar», nunca letra por letra: el servidor
 *   consulta OpenStreetMap respetando su politica de uso (1 por segundo,
 *   con cache). Si no lo encuentra, se puede elegir en el mapa.
 * - Los puntos elegidos quedan en la direccion (?desde=…&hasta=…): «Atrás»
 *   vuelve de una opcion a la lista sin buscar de nuevo, y se puede recargar.
 * - Primera version: sin trasbordos; la caminata, en linea recta, con un
 *   enlace a Google Maps para ver las calles.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { BusFront, Clock, ExternalLink, LocateFixed, MapPin, Mic, MicOff, Search } from 'lucide-react';
import { api } from '../comun/api';
import { Dialogo } from '../comun/componentes/Dialogo';
import { MensajeError } from '../comun/componentes/Formulario';
import { Letrero } from '../comun/componentes/Letrero';
import { Mapa, type Marca } from '../comun/componentes/Mapa';
import { Cargando } from '../comun/componentes/OtraApp';
import { dictar, puedeDictar } from '../comun/dictado';
import { formatoDistancia } from '../comun/formato';
import { textoDeError, useDatos } from '../comun/ganchos';
import { preferencias } from '../comun/geo';
import { useSesion } from '../comun/sesion';
import type { Coordenada, LineaDeOpcion, LugaresEncontrados, OpcionesViaje, OpcionViaje, PuntoDeViaje } from '../comun/tipos';
import { ConsentimientoUbicacion, ubicacionAceptada } from './ConsentimientoUbicacion';
import { guardarReciente, leerRecientes, type LugarReciente } from './recientes';
import { Subpagina } from './Subpagina';

type Campo = 'desde' | 'hasta';

export interface Punto {
  nombre: string;
  latitud: number;
  longitud: number;
}

export const TU_UBICACION = 'Tu ubicación';
const PUNTO_EN_EL_MAPA = 'Punto elegido en el mapa';

function dentroDeChile(latitud: number, longitud: number): boolean {
  return latitud >= -56.5 && latitud <= -17 && longitud >= -76 && longitud <= -66;
}

/** Lee ?desde=-33.61,-70.57&desde_nombre=… (o hasta). Lo que no calza se ignora. */
export function leerPunto(parametros: URLSearchParams, campo: Campo): Punto | null {
  const [latitud, longitud] = (parametros.get(campo) ?? '').split(',').map(Number);
  if (latitud === undefined || longitud === undefined) return null;
  if (!Number.isFinite(latitud) || !Number.isFinite(longitud) || !dentroDeChile(latitud, longitud)) return null;
  const nombre = (parametros.get(`${campo}_nombre`) ?? '').trim().slice(0, 80) || PUNTO_EN_EL_MAPA;
  return { nombre, latitud, longitud };
}

/** Deja solo lo que acepta el servidor (letras, numeros, espacios y . , ' ° # -). */
export function limpiarBusqueda(texto: string): string {
  return texto
    .replace(/[^\p{L}\p{N} .,'°#-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/**
 * Solo se enlaza a Google Maps: la API arma el enlace con numeros, pero la
 * web no abre una direccion que no sea esa (defensa en profundidad).
 */
export function enlaceSeguro(url: string): string | null {
  return url.startsWith('https://www.google.com/maps/dir/?') ? url : null;
}

/** Los parametros de ahora mismo (la ubicacion llega despues de un rato, con la pagina ya cambiada). */
function actuales(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

/** «hacia el norte», «hacia el sureste»… */
function haciaRumbo(rumbo: PuntoDeViaje['rumbo']): string {
  return `hacia el ${rumbo}`;
}

function minutos(n: number): string {
  return `${n} ${n === 1 ? 'minuto' : 'minutos'}`;
}

/** Lineas como letreros del techo: las primeras y «+6» si hay mas. */
function Letreros({ lineas, maximo }: { lineas: LineaDeOpcion[]; maximo: number }) {
  const visibles = lineas.slice(0, maximo);
  const resto = lineas.length - visibles.length;
  return (
    <span className="viaje-letreros">
      <span className="solo-lector">{lineas.length === 1 ? 'Línea' : 'Líneas'} </span>
      {visibles.map((l) => (
        <Letrero key={l.numero} codigo={l.numero} chico />
      ))}
      {resto > 0 && (
        <span className="viaje-letreros-mas">
          +{resto}
          <span className="solo-lector"> {resto === 1 ? 'línea más' : 'líneas más'}</span>
        </span>
      )}
    </span>
  );
}

/** Proporcion del viaje: caminar, colectivo, caminar (solo dibujo; el texto va al lado). */
function Tira({ opcion }: { opcion: OpcionViaje }) {
  return (
    <span className="viaje-tira" aria-hidden="true">
      <span className="viaje-tira-pie" style={{ flexGrow: opcion.subida.minutos_a_pie }} />
      <span className="viaje-tira-colectivo" style={{ flexGrow: opcion.minutos_viaje }} />
      <span className="viaje-tira-pie" style={{ flexGrow: opcion.bajada.minutos_a_pie }} />
    </span>
  );
}

export function ComoLlegar() {
  const [parametros, setParametros] = useSearchParams();
  const navegar = useNavigate();
  const desde = leerPunto(parametros, 'desde');
  const hasta = leerPunto(parametros, 'hasta');
  const textoOpcion = parametros.get('opcion');
  const indice = textoOpcion === null ? -1 : Number(textoOpcion);
  const [editando, setEditando] = useState<Campo | null>(() => (hasta ? null : 'hasta'));
  const [enMapa, setEnMapa] = useState<Campo | null>(null);
  const [verPermiso, setVerPermiso] = useState(false);
  const [ubicando, setUbicando] = useState(false);
  const [errorUbicacion, setErrorUbicacion] = useState('');
  // Parte 20: los últimos lugares elegidos, solo en este teléfono y con esta cuenta.
  const { estado } = useSesion();
  const usuarioId = estado.tipo === 'con-sesion' ? estado.usuario.id : null;
  const [recientes, setRecientes] = useState<LugarReciente[]>(() => (usuarioId ? leerRecientes(usuarioId) : []));

  const clave = desde && hasta ? `${desde.latitud},${desde.longitud}|${hasta.latitud},${hasta.longitud}` : '';
  const resultado = useDatos(
    () =>
      desde && hasta
        ? api<OpcionesViaje>('/como-llegar/opciones', {
            consulta: {
              desde_latitud: desde.latitud,
              desde_longitud: desde.longitud,
              hasta_latitud: hasta.latitud,
              hasta_longitud: hasta.longitud,
            },
          })
        : Promise.resolve(null),
    clave,
  );
  const datos = clave && !resultado.cargando ? resultado.datos : null;
  const opcion = Number.isInteger(indice) && indice >= 0 ? datos?.opciones[indice] : undefined;

  function fijar(campo: Campo, punto: Punto) {
    const siguiente = actuales();
    // La ubicacion de la persona queda en la direccion (y en el historial del navegador)
    // con 4 decimales, unos 10 m: alcanza para el viaje y no la deja exacta.
    const decimales = punto.nombre === TU_UBICACION ? 4 : 5;
    siguiente.set(campo, `${punto.latitud.toFixed(decimales)},${punto.longitud.toFixed(decimales)}`);
    siguiente.set(`${campo}_nombre`, punto.nombre);
    siguiente.delete('opcion');
    // «Tu ubicación» y un punto del mapa no se guardan: no tienen un nombre útil y serían la posición de la persona.
    if (usuarioId && punto.nombre !== TU_UBICACION && punto.nombre !== PUNTO_EN_EL_MAPA) {
      guardarReciente(usuarioId, punto);
      setRecientes(leerRecientes(usuarioId));
    }
    setParametros(siguiente, { replace: true });
    setEditando(null);
    setEnMapa(null);
    // Con el destino elegido y sin punto de partida, se parte desde la ubicacion.
    if (campo === 'hasta' && !leerPunto(siguiente, 'desde')) usarMiUbicacion();
  }

  function usarMiUbicacion() {
    setErrorUbicacion('');
    if (!ubicacionAceptada()) {
      setVerPermiso(true);
      return;
    }
    if (!('geolocation' in navigator)) {
      setErrorUbicacion('Este navegador no entrega la ubicación. Busca tu punto de partida o elígelo en el mapa.');
      setEditando('desde');
      return;
    }
    setUbicando(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setUbicando(false);
        if (!dentroDeChile(coords.latitude, coords.longitude)) {
          setErrorUbicacion('Tu ubicación está fuera de la zona de los colectivos. Busca tu punto de partida o elígelo en el mapa.');
          setEditando('desde');
          return;
        }
        fijar('desde', { nombre: TU_UBICACION, latitud: coords.latitude, longitud: coords.longitude });
      },
      () => {
        setUbicando(false);
        setErrorUbicacion('No pudimos saber dónde estás. Busca tu punto de partida o elígelo en el mapa.');
        setEditando('desde');
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  function conOpcion(i: number | null): string {
    const siguiente = new URLSearchParams(parametros);
    if (i === null) siguiente.delete('opcion');
    else siguiente.set('opcion', String(i));
    return `?${siguiente.toString()}`;
  }

  /** «Ver dónde vienen»: el inicio abre la linea elegida (la misma preferencia que usa al cambiar de linea). */
  function verEnLaApp(linea: LineaDeOpcion) {
    if (!linea.sentido_id) return;
    preferencias.guardar('sentido', linea.sentido_id);
    void navegar('/');
  }

  if (opcion && desde && hasta) {
    return (
      <Subpagina titulo="¿Cómo llego?" volverA={`/como-llegar${conOpcion(null)}`}>
        <DetalleOpcion opcion={opcion} desde={desde} hasta={hasta} alVerEnLaApp={verEnLaApp} />
      </Subpagina>
    );
  }

  return (
    <Subpagina titulo="¿Cómo llego?">
      <section className="tarjeta viaje-puntos" aria-label="Tu viaje">
        <CampoLugar
          campo="desde"
          etiqueta="¿Dónde estás?"
          punto={desde}
          vacio={ubicando ? 'Buscando tu ubicación…' : TU_UBICACION}
          abierto={editando === 'desde'}
          alAbrir={() => setEditando('desde')}
          alCerrar={() => setEditando(null)}
          alElegir={(p) => fijar('desde', p)}
          alElegirEnMapa={() => setEnMapa('desde')}
          recientes={recientes}
          alUsarUbicacion={() => {
            setEditando(null);
            usarMiUbicacion();
          }}
        />
        <CampoLugar
          campo="hasta"
          etiqueta="¿Adónde vas?"
          punto={hasta}
          vacio="Todavía no eliges el lugar"
          abierto={editando === 'hasta'}
          alAbrir={() => setEditando('hasta')}
          alCerrar={hasta ? () => setEditando(null) : undefined}
          alElegir={(p) => fijar('hasta', p)}
          alElegirEnMapa={() => setEnMapa('hasta')}
          recientes={recientes}
        />
      </section>

      <MensajeError>{errorUbicacion}</MensajeError>

      {!hasta && (
        <p className="viaje-explicacion">
          Te decimos qué colectivo tomar, dónde subirte y dónde bajarte. Por ahora, con un solo colectivo (sin trasbordos).
        </p>
      )}

      {ubicando && <Cargando texto="Buscando tu ubicación…" />}
      {clave && resultado.cargando && <Cargando texto="Buscando colectivos…" />}
      <MensajeError>{clave && !resultado.cargando ? resultado.error : ''}</MensajeError>

      {datos && !editando && <Resultados datos={datos} conOpcion={conOpcion} />}

      <p className="fuente">
        Recorridos: Registro Nacional de Transporte Público de Pasajeros (MTT), julio de 2026. Mapa y direcciones: © colaboradores
        de OpenStreetMap.
      </p>

      {enMapa && (
        <ElegirEnMapa
          campo={enMapa}
          inicial={(enMapa === 'desde' ? (desde ?? hasta) : (hasta ?? desde)) ?? null}
          alElegir={(c) => fijar(enMapa, { nombre: PUNTO_EN_EL_MAPA, latitud: c[0], longitud: c[1] })}
          alCerrar={() => setEnMapa(null)}
        />
      )}

      <ConsentimientoUbicacion
        abierto={verPermiso}
        alAceptar={() => {
          setVerPermiso(false);
          usarMiUbicacion();
        }}
        alCancelar={() => {
          setVerPermiso(false);
          setEditando('desde');
        }}
      />
    </Subpagina>
  );
}

interface PropsCampo {
  campo: Campo;
  etiqueta: string;
  punto: Punto | null;
  /** Lo que se muestra cuando todavia no hay punto. */
  vacio: string;
  abierto: boolean;
  alAbrir(): void;
  alCerrar?(): void;
  alElegir(punto: Punto): void;
  alElegirEnMapa(): void;
  alUsarUbicacion?(): void;
  /** Lugares elegidos antes (Parte 20), para tocarlos en vez de escribir. */
  recientes: LugarReciente[];
}

/** Una fila del viaje («¿Dónde estás?», «¿Adónde vas?»): muestra el punto o, abierta, el buscador. */
function CampoLugar({
  campo,
  etiqueta,
  punto,
  vacio,
  abierto,
  alAbrir,
  alCerrar,
  alElegir,
  alElegirEnMapa,
  alUsarUbicacion,
  recientes,
}: PropsCampo) {
  const [texto, setTexto] = useState('');
  const [buscado, setBuscado] = useState('');
  const [encontrados, setEncontrados] = useState<LugaresEncontrados | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const id = `buscar-${campo}`;
  // Parte 20: decir el lugar en vez de escribirlo (si el navegador puede dictar).
  const conDictado = puedeDictar();
  const [escuchando, setEscuchando] = useState(false);
  const cancelarDictado = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelarDictado.current?.(), []);

  // Al abrir el buscador (lo pidio la persona), el cursor queda en el texto.
  useEffect(() => {
    if (abierto) entrada.current?.focus();
  }, [abierto]);

  async function buscar(evento: FormEvent) {
    evento.preventDefault();
    await buscarTexto(texto);
  }

  async function buscarTexto(valor: string) {
    const limpio = limpiarBusqueda(valor);
    if (limpio.length < 3) {
      setError('Escribe al menos 3 letras: una calle, un número o un lugar.');
      return;
    }
    setError('');
    setBuscando(true);
    try {
      setEncontrados(await api<LugaresEncontrados>('/como-llegar/lugares', { consulta: { texto: limpio } }));
      setBuscado(limpio);
    } catch (e) {
      setError(textoDeError(e));
    } finally {
      setBuscando(false);
    }
  }

  function hablar() {
    if (escuchando) {
      cancelarDictado.current?.();
      return;
    }
    setError('');
    const cancelar = dictar({
      alTexto: (dicho) => {
        setTexto(dicho);
        void buscarTexto(dicho);
      },
      alTerminar: (problema) => {
        setEscuchando(false);
        cancelarDictado.current = null;
        if (problema) setError(problema);
      },
    });
    if (cancelar) {
      cancelarDictado.current = cancelar;
      setEscuchando(true);
    }
  }

  /** Al volver a abrir el buscador se parte de cero: así se ven los lugares elegidos antes. */
  function abrir() {
    setTexto('');
    setBuscado('');
    setEncontrados(null);
    setError('');
    alAbrir();
  }

  const sinBuscar = !texto.trim() && !encontrados && !buscando && !escuchando;

  return (
    <div className="viaje-campo" data-campo={campo} data-abierto={abierto || undefined}>
      <span className="viaje-campo-via" aria-hidden="true" />
      {!abierto ? (
        <div className="viaje-campo-fila">
          <span className="viaje-campo-texto">
            <span className="viaje-campo-etiqueta">{etiqueta}</span>
            <b className={punto ? '' : 'viaje-campo-vacio'}>{punto?.nombre ?? vacio}</b>
          </span>
          <button type="button" className="boton boton-texto" onClick={abrir}>
            {punto || campo === 'desde' ? 'Cambiar' : 'Elegir'}
            <span className="solo-lector"> {campo === 'hasta' ? 'el lugar adonde vas' : 'dónde estás'}</span>
          </button>
        </div>
      ) : (
        <div className="viaje-campo-buscador">
          <form className="buscador-form" onSubmit={buscar} role="search">
            <label htmlFor={id} className="viaje-campo-etiqueta">
              {etiqueta}
            </label>
            <div className="buscador-fila">
              <input
                id={id}
                ref={entrada}
                className="entrada"
                type="search"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder={campo === 'hasta' ? 'Ej.: Hospital Sótero del Río' : 'Ej.: Plaza de Puente Alto'}
                maxLength={80}
                enterKeyHint="search"
                autoComplete="off"
              />
              <button type="submit" className="boton boton-oscuro" aria-label="Buscar" disabled={buscando}>
                <Search size={20} aria-hidden="true" />
              </button>
            </div>
          </form>
          {escuchando && (
            <p className="viaje-escuchando" role="status">
              Te escuchamos: di el lugar, por ejemplo «{campo === 'hasta' ? 'Hospital Sótero del Río' : 'Plaza de Puente Alto'}».
            </p>
          )}
          <div className="viaje-atajos">
            {conDictado && (
              <button
                type="button"
                className={`boton boton-secundario boton-microfono${escuchando ? ' escuchando' : ''}`}
                onClick={hablar}
                aria-pressed={escuchando}
                aria-label={escuchando ? 'Dejar de escuchar' : 'Decir el lugar con la voz'}
              >
                {escuchando ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
                {escuchando ? 'Dejar de escuchar' : 'Decir el lugar'}
              </button>
            )}
            {alUsarUbicacion && (
              <button type="button" className="boton boton-secundario" onClick={alUsarUbicacion}>
                <LocateFixed size={18} aria-hidden="true" />
                Usar mi ubicación
              </button>
            )}
            <button type="button" className="boton boton-secundario" onClick={alElegirEnMapa}>
              <MapPin size={18} aria-hidden="true" />
              Elegir en el mapa
            </button>
            {alCerrar && (
              <button type="button" className="boton boton-texto" onClick={alCerrar}>
                Cancelar
              </button>
            )}
          </div>
          <MensajeError>{error}</MensajeError>
          {sinBuscar && recientes.length > 0 && (
            <div className="viaje-lugares viaje-recientes">
              <p className="viaje-campo-etiqueta" id={`${id}-recientes`}>
                Elegiste antes
              </p>
              <ul aria-labelledby={`${id}-recientes`}>
                {recientes.map((l) => (
                  <li key={`${l.latitud},${l.longitud},${l.nombre}`}>
                    <button type="button" className="viaje-lugar" onClick={() => alElegir(l)}>
                      <Clock size={18} aria-hidden="true" />
                      <span>
                        <b>{l.nombre}</b>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {buscando && <Cargando texto="Buscando el lugar…" />}
          {encontrados && !buscando && (
            <div className="viaje-lugares">
              {encontrados.corregido && encontrados.lugares.length > 0 && (
                <p className="viaje-corregido" role="status">
                  No encontramos «{buscado}» tal cual. Te mostramos lo que encontramos para <b>«{encontrados.corregido}»</b>.
                </p>
              )}
              {encontrados.lugares.length === 0 ? (
                <p className="viaje-sin-lugares">
                  No encontramos «{buscado}». Prueba con la calle y el número, o elige el punto en el mapa.
                </p>
              ) : (
                <ul aria-label="Lugares encontrados">
                  {encontrados.lugares.map((l) => (
                    <li key={`${l.latitud},${l.longitud},${l.nombre}`}>
                      <button
                        type="button"
                        className="viaje-lugar"
                        onClick={() => alElegir({ nombre: l.nombre, latitud: l.latitud, longitud: l.longitud })}
                      >
                        <MapPin size={18} aria-hidden="true" />
                        <span>
                          <b>{l.nombre}</b>
                          {(l.detalle || l.fuente === 'catalogo') && (
                            <span>{l.fuente === 'catalogo' ? `Terminal de colectivos${l.detalle ? `, ${l.detalle}` : ''}` : l.detalle}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {encontrados.atribucion && <p className="viaje-atribucion">{encontrados.atribucion}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Resultados({ datos, conOpcion }: { datos: OpcionesViaje; conOpcion(i: number): string }) {
  if (datos.opciones.length === 0) {
    const cerca = datos.a_pie_m < 400;
    return (
      <section className="tarjeta viaje-vacio">
        <h2>{cerca ? 'Está cerca: mejor camina' : 'Ningún colectivo te deja cerca'}</h2>
        <p>
          {cerca
            ? `Son ${formatoDistancia(datos.a_pie_m)}, unos ${minutos(datos.minutos_a_pie)} a pie.`
            : 'Buscamos líneas que pasen a menos de 800 m de los dos puntos, en ese orden. Prueba con otro punto de partida o destino. Los viajes con trasbordo todavía no están.'}
        </p>
        {cerca && enlaceSeguro(datos.enlace_a_pie) && (
          <a className="boton boton-secundario" href={enlaceSeguro(datos.enlace_a_pie) ?? undefined} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={18} aria-hidden="true" />
            Ver el camino en Google Maps
          </a>
        )}
      </section>
    );
  }
  return (
    <>
      <p className="resultado-resumen">
        {datos.opciones.length === 1 ? 'Una forma de llegar' : `${datos.opciones.length} formas de llegar`} con un solo colectivo
      </p>
      <ol className="viaje-opciones">
        {datos.opciones.map((o, i) => (
          <li key={`${o.subida.latitud},${o.subida.longitud},${o.lineas[0]?.numero ?? i}`}>
            <Link className="viaje-opcion" to={conOpcion(i)}>
              <span className="viaje-opcion-arriba">
                <Letreros lineas={o.lineas} maximo={3} />
                <span className="viaje-opcion-minutos">
                  <b>{o.minutos_total}</b> min
                </span>
              </span>
              <span className="viaje-opcion-hacia">Hacia {o.hacia}</span>
              <Tira opcion={o} />
              <span className="viaje-opcion-detalle">
                Caminas {formatoDistancia(o.subida.caminar_m)}, vas {formatoDistancia(o.viaje_m)} en colectivo y caminas{' '}
                {formatoDistancia(o.bajada.caminar_m)}.
              </span>
              {o.en_app && (
                <span className="pildora pildora-verde">Puedes ver dónde viene</span>
              )}
            </Link>
          </li>
        ))}
      </ol>
      <p className="viaje-nota">Los minutos no incluyen la espera del colectivo.</p>
    </>
  );
}

/** Un paso del viaje con su tramo de la linea a la izquierda (punteado a pie, negro y amarillo en colectivo). */
function Paso({ nodo, linea, children }: { nodo?: 'extremo' | 'parada' | 'destino'; linea?: 'pie' | 'colectivo'; children: ReactNode }) {
  return (
    <li className="ruta-paso">
      <span className="ruta-paso-via" data-nodo={nodo} data-linea={linea ?? 'nada'} aria-hidden="true" />
      <div className="ruta-paso-contenido">{children}</div>
    </li>
  );
}

function Caminata({ punto, destino }: { punto: PuntoDeViaje; destino: string }) {
  if (punto.caminar_m < 25) {
    return <p className="ruta-paso-titulo">{destino} está a pasos</p>;
  }
  return (
    <>
      <p className="ruta-paso-titulo">
        Camina {formatoDistancia(punto.caminar_m)} {haciaRumbo(punto.rumbo)}
      </p>
      <p className="ruta-paso-detalle">Unos {minutos(punto.minutos_a_pie)}, en línea recta.</p>
      {enlaceSeguro(punto.enlace_a_pie) && (
        <a className="ruta-paso-enlace" href={enlaceSeguro(punto.enlace_a_pie) ?? undefined} target="_blank" rel="noopener noreferrer">
          Ver las calles en Google Maps
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      )}
    </>
  );
}

function DetalleOpcion({
  opcion,
  desde,
  hasta,
  alVerEnLaApp,
}: {
  opcion: OpcionViaje;
  desde: Punto;
  hasta: Punto;
  alVerEnLaApp(linea: LineaDeOpcion): void;
}) {
  const tramo = opcion.tramo.map(([latitud, longitud], i) => ({ orden: i + 1, latitud, longitud, distancia_acumulada_m: 0 }));
  const origen: Coordenada = [desde.latitud, desde.longitud];
  const destino: Coordenada = [hasta.latitud, hasta.longitud];
  const subida: Coordenada = [opcion.subida.latitud, opcion.subida.longitud];
  const bajada: Coordenada = [opcion.bajada.latitud, opcion.bajada.longitud];
  const marcas: Marca[] = [
    { clave: 'desde', latitud: origen[0], longitud: origen[1], texto: `Desde: ${desde.nombre}`, sinTexto: true },
    { clave: 'hasta', latitud: destino[0], longitud: destino[1], texto: `Hasta: ${hasta.nombre}`, sinTexto: true },
    { clave: 'subida', latitud: subida[0], longitud: subida[1], texto: 'Súbete aquí' },
    { clave: 'bajada', latitud: bajada[0], longitud: bajada[1], texto: 'Bájate aquí' },
  ];
  const enApp = opcion.lineas.find((l) => l.en_app && l.sentido_id);
  const unaLinea = opcion.lineas.length === 1;

  return (
    <>
      <section className="tarjeta viaje-resumen">
        <Letreros lineas={opcion.lineas} maximo={opcion.lineas.length} />
        <h2>
          Unos {opcion.minutos_total} minutos hasta {hasta.nombre}
        </h2>
        <p>
          {unaLinea ? 'Una línea' : `${opcion.lineas.length} líneas`} hacia {opcion.hacia}. Sin contar la espera del colectivo.
        </p>
      </section>

      <div className="recorrido-mapa viaje-mapa">
        <Mapa
          recorrido={tramo}
          caminatas={[
            [origen, subida],
            [bajada, destino],
          ]}
          marcas={marcas}
          enfocar={{ clave: `${origen.join()}|${destino.join()}|${subida.join()}`, puntos: [origen, ...opcion.tramo, destino] }}
          controlesZoom
        />
      </div>

      <section className="tarjeta">
        <h2>Paso a paso</h2>
        <ol className="ruta-pasos">
          <Paso nodo="extremo" linea="pie">
            <p className="ruta-paso-titulo">{desde.nombre === TU_UBICACION ? 'Sales desde donde estás' : `Sales de ${desde.nombre}`}</p>
          </Paso>
          <Paso linea="pie">
            <Caminata punto={opcion.subida} destino="El colectivo" />
          </Paso>
          <Paso nodo="parada" linea="colectivo">
            <p className="ruta-paso-titulo">{unaLinea ? 'Toma esta línea' : 'Toma cualquiera de estas líneas'}</p>
            <Letreros lineas={opcion.lineas} maximo={opcion.lineas.length} />
            <p className="ruta-paso-detalle">Hacia {opcion.hacia}. Hazle una seña al conductor en el punto marcado.</p>
            {enApp && (
              <button type="button" className="boton boton-secundario" onClick={() => alVerEnLaApp(enApp)}>
                <BusFront size={18} aria-hidden="true" />
                Ver dónde viene la {enApp.numero}
              </button>
            )}
          </Paso>
          <Paso linea="colectivo">
            <p className="ruta-paso-titulo">Viaja {formatoDistancia(opcion.viaje_m)}</p>
            <p className="ruta-paso-detalle">Unos {minutos(opcion.minutos_viaje)} arriba del colectivo.</p>
          </Paso>
          <Paso nodo="parada" linea="pie">
            <p className="ruta-paso-titulo">Bájate en el punto marcado</p>
            <p className="ruta-paso-detalle">Avísale al conductor una cuadra antes.</p>
          </Paso>
          <Paso linea="pie">
            <Caminata punto={opcion.bajada} destino={hasta.nombre} />
          </Paso>
          <Paso nodo="destino">
            <p className="ruta-paso-titulo">Llegas a {hasta.nombre}</p>
          </Paso>
        </ol>
      </section>

      <p className="fuente">
        Tiempos aproximados. La caminata se mide en línea recta; el enlace muestra las calles. Recorridos: Registro Nacional de
        Transporte Público de Pasajeros (MTT), julio de 2026. Mapa y direcciones: © colaboradores de OpenStreetMap.
      </p>
    </>
  );
}

/** Elegir un punto moviendo el mapa bajo un alfiler fijo (cuando la busqueda no encuentra el lugar). */
function ElegirEnMapa({
  campo,
  inicial,
  alElegir,
  alCerrar,
}: {
  campo: Campo;
  inicial: Punto | null;
  alElegir(punto: Coordenada): void;
  alCerrar(): void;
}) {
  const [centro, setCentro] = useState<Coordenada | null>(null);
  // Leaflet mide el contenedor al crearse: el mapa se arma cuando la ventana ya esta abierta.
  const [lista, setLista] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setLista(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <Dialogo
      abierto
      alCerrar={alCerrar}
      titulo={campo === 'desde' ? 'Elige desde dónde sales' : 'Elige a dónde vas'}
      descripcion="Mueve el mapa hasta que el alfiler quede sobre el lugar."
    >
      <div className="elegir-mapa">
        {lista && (
          <Mapa
            recorrido={[]}
            controlesZoom
            enfocar={inicial ? { clave: 'inicial', puntos: [[inicial.latitud, inicial.longitud]] } : null}
            alMoverse={({ recuadro }) => setCentro([(recuadro.sur + recuadro.norte) / 2, (recuadro.oeste + recuadro.este) / 2])}
          />
        )}
        <span className="elegir-mapa-alfiler" aria-hidden="true">
          <MapPin size={40} strokeWidth={2.25} />
        </span>
      </div>
      <button type="button" className="boton boton-principal boton-ancho" disabled={!centro} onClick={() => centro && alElegir(centro)}>
        Usar este punto
      </button>
    </Dialogo>
  );
}
