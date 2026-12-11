/**
 * Pantalla principal del pasajero. Sigue el flujo validado en el prototipo
 * 1.2 de la EVA 2 (recorrido cognitivo con 4 personas tipo):
 *
 *   elegir sentido («Al Hospital» / «A la Plaza»)
 *   -> «Vienen hacia ti»: elegir un colectivo o «El primero que venga»
 *   -> cuántos son -> «Avisar al conductor» (30 s para que acepte)
 *   -> código del grupo (100, 200...) para mostrar al subir
 *   -> el conductor marca la subida y la bajada -> calificar (opcional)
 *
 * Flujo nuevo de la EVA 4: el pasajero no maneja el viaje. La pantalla se
 * arma con GET /avisos-espera/actual, asi que recargar no lo pierde (D-15).
 *
 * Arriba, el mapa del recorrido con los colectivos: cada letrero dice cuantos
 * asientos libres trae («3 libres»). Al abrir, el mapa sigue al colectivo que
 * viene y a la persona (Parte 20); si la persona mueve el mapa, deja de
 * seguirlo hasta que toque «Ver el colectivo que viene». Abajo, una hoja con
 * un solo paso a la vez.
 *
 * En el mapa tambien se ven, finas, las lineas del catalogo oficial que
 * pasan por la zona. Al tocar una (o «Líneas aquí») se ve desde donde y
 * hacia donde va, con su ida y su vuelta resaltadas.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Banknote,
  Bus,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Layers,
  List,
  LocateFixed,
  LogOut,
  MapPinned,
  Route,
  Search,
  Signpost,
  Star,
  UserRound,
  X,
} from 'lucide-react';
import { api, ErrorApi } from '../comun/api';
import { Dialogo } from '../comun/componentes/Dialogo';
import { MensajeError } from '../comun/componentes/Formulario';
import { BotonEscuchar } from '../comun/componentes/BotonEscuchar';
import { Asientos, Letrero, Patente } from '../comun/componentes/Letrero';
import { Mapa } from '../comun/componentes/Mapa';
import { useNotificar } from '../comun/componentes/Notificacion';
import { formatoDistancia, formatoNota, formatoPesos, horaCorta, iniciales, nombreCorto } from '../comun/formato';
import { textoDeError, useAhora, useDatos, useIntervalo, useUbicacion, type Posicion } from '../comun/ganchos';
import {
  distanciaAlRecorridoM,
  distanciaMetros,
  esCuentaDemo,
  LADO_MAXIMO_RECUADRO,
  navegadorDeApp,
  preferencias,
  puntoDemostracion,
  recuadroEnGrilla,
} from '../comun/geo';
import { useSesion, useUsuario } from '../comun/sesion';
import type {
  AvisoCreado,
  ColectivoEnRuta,
  Coordenada,
  DetalleLineaCatalogo,
  LineaCatalogo,
  LineaMapa,
  MapaCatalogo,
  PuntoRuta,
  Recuadro,
  Tarifa,
  Trazado,
  ViajeActual,
} from '../comun/tipos';
import { ConsentimientoUbicacion, olvidarUbicacion, ubicacionAceptada } from './ConsentimientoUbicacion';
import { Guia, guiaVista } from './Guia';
import { FichaLinea, ListaLineas, trazadoDeLinea } from './Lineas';
import { Calificar, EstrellasFijas, Reportar } from './Viajes';
import { enfoqueSeguir } from './seguir';
import { textoProximo } from './textos-voz';
import { ABordo, Aceptado, type Eleccion, EsperandoRespuesta, ListaVienen, maximoPersonas, SelectorPersonas, vienenHaciaTi } from './Pedir';

const CADA_CUANTO_MS = 10_000;
/** La API calcula la llegada solo si el pasajero esta a menos de esto del recorrido. */
const MAXIMO_AL_RECORRIDO_M = 200;
/** Desde este zoom (un barrio) se dibujan las lineas del catalogo. */
const ZOOM_LINEAS = 14;
const MENSAJE_SIN_CONSENTIMIENTO = 'Debes aceptar el uso de tu ubicacion';

/** Cada cuanto se revisa el estado del viaje mientras hay uno en curso. */
const ESTADO_VIAJE_MS = 3_000;

type Viaje =
  | { tipo: 'libre' }
  | { tipo: 'pidiendo'; solicitudId: string; jornadaId: string | null; personas: number; responderAntes: string }
  | { tipo: 'aceptado'; solicitudId: string; jornadaId: string; personas: number; codigo: number }
  | { tipo: 'a-bordo'; abordajeId: string; patente: string; codigo: number }
  | { tipo: 'bajo'; abordajeId: string; patente: string };

/**
 * El plazo para responder, en la hora de ESTE celular: se cuenta desde que
 * llego la respuesta con los segundos que dio el servidor. Asi la cuenta
 * regresiva sirve aunque el telefono tenga la hora mal puesta.
 */
function plazoLocal(segundos: number): string {
  return new Date(Date.now() + segundos * 1000).toISOString();
}

/** Lo que la API dice del viaje, traducido a lo que muestra la pantalla. */
function viajeDesde(actual: ViajeActual): Viaje | null {
  switch (actual.estado) {
    case 'pendiente':
      return actual.solicitud_id && actual.responder_en_s !== null
        ? { tipo: 'pidiendo', solicitudId: actual.solicitud_id, jornadaId: actual.jornada_id, personas: actual.personas, responderAntes: plazoLocal(actual.responder_en_s) }
        : null;
    case 'aceptado':
      return actual.solicitud_id && actual.jornada_id && actual.codigo !== null
        ? { tipo: 'aceptado', solicitudId: actual.solicitud_id, jornadaId: actual.jornada_id, personas: actual.personas, codigo: actual.codigo }
        : null;
    case 'a_bordo':
      return { tipo: 'a-bordo', abordajeId: actual.abordaje_id, patente: actual.patente, codigo: actual.codigo };
    case 'bajado':
      return { tipo: 'bajo', abordajeId: actual.abordaje_id, patente: actual.patente };
    default:
      return null;
  }
}

/** Identifica un viaje para no volver a mostrar uno que ya termino: la solicitud o el abordaje. */
function claveDe(actual: ViajeActual): string | null {
  if ('abordaje_id' in actual) return actual.abordaje_id;
  if ('solicitud_id' in actual) return actual.solicitud_id;
  return null;
}

const MENSAJE_FIN: Partial<Record<ViajeActual['estado'], string>> = {
  rechazado: 'El conductor no puede llevarte. Elige otro colectivo',
  vencido: 'Nadie respondió a tiempo. Elige otro colectivo o «El primero que venga»',
  no_estaba: 'El conductor marcó que no te encontró. Si sigues esperando, vuelve a avisar',
};

export function Inicio() {
  const notificar = useNotificar();
  const trazados = useDatos(() => api<Trazado[]>('/trazados'), 'trazados');
  const [sentidoId, setSentidoId] = useState<string | null>(() => preferencias.leer('sentido'));
  const [conPermiso, setConPermiso] = useState(ubicacionAceptada);
  const [esperandoUbicacion, setEsperandoUbicacion] = useState(false);
  const avisoPendiente = useRef(false);
  // Cuentas de la demo: pueden fijar su ubicacion en la mitad del recorrido (se avisa en pantalla).
  const cuentaDemo = esCuentaDemo(useUsuario().correo_electronico);
  const [ubicacionDemo, setUbicacionDemo] = useState(() => preferencias.leer('ubicacion-demo') === 'si');
  const demoActiva = cuentaDemo && ubicacionDemo;
  const { posicion: posicionReal, estado: estadoReal } = useUbicacion(conPermiso && !demoActiva, (nueva) => {
    if (avisoPendiente.current) {
      avisoPendiente.current = false;
      setEsperandoUbicacion(false);
      void avisarEspera(nueva);
    }
  });
  const [colectivos, setColectivos] = useState<ColectivoEnRuta[] | null>(null);
  const [errorColectivos, setErrorColectivos] = useState('');
  const [elegido, setElegido] = useState<string | null>(null);
  const [eleccion, setEleccion] = useState<Eleccion>('primero');
  const [personas, setPersonas] = useState(1);
  const [listaRecibida, setListaRecibida] = useState<number | null>(null);
  // Viajes que ya terminaron y la persona ya vio (para no repetir el aviso en cada consulta).
  const cerrados = useRef(new Set<string>());
  const [viaje, setViaje] = useState<Viaje>({ tipo: 'libre' });
  // Cada segundo mientras se espera la respuesta del conductor (cuenta regresiva de 30 s).
  const ahora = useAhora(viaje.tipo === 'pidiendo' ? 1_000 : 15_000);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [verPermiso, setVerPermiso] = useState(false);
  const [verMenu, setVerMenu] = useState(false);
  const [verLineas, setVerLineas] = useState(false);
  const [verLista, setVerLista] = useState(false);
  const [verDetalle, setVerDetalle] = useState(false);
  const [verGuia, setVerGuia] = useState(() => !guiaVista());

  // Lineas del catalogo en el mapa
  const [vista, setVista] = useState<{ recuadro: Recuadro; zoom: number } | null>(null);
  const [mostrarLineas, setMostrarLineas] = useState(() => preferencias.leer('lineas') !== 'no');
  const [zona, setZona] = useState<MapaCatalogo | null>(null);
  const [tocadas, setTocadas] = useState<LineaMapa[]>([]);
  const [lineaElegida, setLineaElegida] = useState<LineaCatalogo | null>(null);
  const [verLinea, setVerLinea] = useState(false);
  const [verZona, setVerZona] = useState(false);
  const [enfoque, setEnfoque] = useState<{ clave: string; puntos: Coordenada[] } | null>(null);
  // Parte 20: el mapa sigue al colectivo hasta que la persona lo mueve con la mano.
  const [seguir, setSeguir] = useState(true);
  // En el celular la hoja se puede bajar para ver el mapa (como en las apps de mapas).
  const [plegada, setPlegada] = useState(false);
  const arrastre = useRef<{ y: number; movio: boolean } | null>(null);
  const centrarAlLlegar = useRef(false);

  const todos = trazados.datos ?? [];
  const sentidos = todos.flatMap((t) => t.sentidos.map((s) => ({ ...s, trazado: t })));
  const sentido = sentidos.find((s) => s.id === sentidoId) ?? sentidos[0] ?? null;
  const delMismoTrazado = sentido ? sentidos.filter((s) => s.trazado_id === sentido.trazado_id) : [];

  const recorrido = useDatos(
    () => (sentido ? api<PuntoRuta[]>(`/trazados/sentidos/${sentido.id}/recorrido`) : Promise.resolve([])),
    sentido?.id ?? '',
  );
  const posicionDemo = useMemo((): Posicion | null => {
    const punto = demoActiva && conPermiso ? puntoDemostracion(recorrido.datos ?? []) : null;
    return punto ? { ...punto, precision: 5, velocidadKmh: null } : null;
  }, [demoActiva, conPermiso, recorrido.datos]);
  const posicion = demoActiva ? posicionDemo : posicionReal;
  const estadoUbicacion = demoActiva ? (!conPermiso ? 'apagada' : posicionDemo ? 'activa' : 'buscando') : estadoReal;
  // Con la ubicacion simulada no hay lecturas del GPS: si el aviso quedo pendiente, sale apenas hay punto.
  useEffect(() => {
    if (demoActiva && posicionDemo && avisoPendiente.current) {
      avisoPendiente.current = false;
      setEsperandoUbicacion(false);
      void avisarEspera(posicionDemo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando aparece el punto
  }, [demoActiva, posicionDemo]);
  const dentroDeApp = typeof navigator === 'undefined' ? null : navegadorDeApp(navigator.userAgent);

  /** Boton «mi ubicación»: centra el mapa en la persona (pide el permiso si falta). */
  function irAMiUbicacion() {
    if (estadoUbicacion === 'denegada' || estadoUbicacion === 'no-disponible') {
      notificar(
        dentroDeApp
          ? `El navegador de ${dentroDeApp} no comparte tu ubicación: abre la página en Chrome o Safari`
          : 'Tu navegador no comparte la ubicación: actívala en la configuración del sitio',
      );
      return;
    }
    setSeguir(false);
    if (posicion) {
      setEnfoque({ clave: `yo:${Date.now()}`, puntos: [[posicion.latitud, posicion.longitud]] });
      return;
    }
    centrarAlLlegar.current = true;
    if (!conPermiso) setVerPermiso(true);
  }
  useEffect(() => {
    if (centrarAlLlegar.current && posicion) {
      centrarAlLlegar.current = false;
      setEnfoque({ clave: `yo:${Date.now()}`, puntos: [[posicion.latitud, posicion.longitud]] });
    }
  }, [posicion]);
  // Lejos del recorrido (en la casa, en otra comuna) la API no calcula la llegada y rechaza la
  // ubicacion: se piden los colectivos sin ella, para que el mapa siga moviendose.
  const distanciaAlRecorrido = useMemo(
    () => (posicion && recorrido.datos && recorrido.datos.length > 1 ? distanciaAlRecorridoM(posicion, recorrido.datos) : null),
    [posicion, recorrido.datos],
  );
  const lejosDelRecorrido = distanciaAlRecorrido !== null && distanciaAlRecorrido > MAXIMO_AL_RECORRIDO_M;
  const ubicacionParaLlegada = posicion && !lejosDelRecorrido ? posicion : null;

  function cambiarUbicacionDemo() {
    const activar = !ubicacionDemo;
    setUbicacionDemo(activar);
    preferencias.guardar('ubicacion-demo', activar ? 'si' : null);
    notificar(activar ? 'Ubicación simulada en la mitad del recorrido' : 'Volviste a tu ubicación real');
  }
  const tarifas = useDatos(
    () => (sentido ? api<Tarifa[]>(`/trazados/${sentido.trazado_id}/tarifas`) : Promise.resolve([])),
    sentido?.trazado_id ?? '',
  );

  const recuadro = vista ? recuadroEnGrilla(vista.recuadro) : null;
  const cercaParaLineas =
    vista !== null &&
    recuadro !== null &&
    vista.zoom >= ZOOM_LINEAS &&
    recuadro.norte - recuadro.sur <= LADO_MAXIMO_RECUADRO &&
    recuadro.este - recuadro.oeste <= LADO_MAXIMO_RECUADRO;
  const claveZona = mostrarLineas && cercaParaLineas && recuadro ? [recuadro.sur, recuadro.oeste, recuadro.norte, recuadro.este].join(',') : '';
  useEffect(() => {
    if (!claveZona) return;
    const [sur, oeste, norte, este] = claveZona.split(',').map(Number);
    let vigente = true;
    // Espera a que el mapa se quede quieto antes de pedir.
    const espera = window.setTimeout(() => {
      api<MapaCatalogo>('/catalogo/mapa', { consulta: { sur, oeste, norte, este } }).then(
        (respuesta) => {
          if (vigente) setZona(respuesta);
        },
        () => {
          // Las lineas son una ayuda: si no llegan, el mapa sigue funcionando igual.
        },
      );
    }, 250);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
  }, [claveZona]);
  const lineasEnMapa = useMemo(() => (mostrarLineas && cercaParaLineas ? (zona?.lineas ?? []) : []), [mostrarLineas, cercaParaLineas, zona]);

  const detalleLinea = useDatos(
    () => (lineaElegida ? api<DetalleLineaCatalogo>(`/catalogo/lineas/${lineaElegida.id}`) : Promise.resolve(null)),
    lineaElegida ? String(lineaElegida.id) : '',
  );
  const recorridoElegida = lineaElegida && detalleLinea.datos?.id === lineaElegida.id ? detalleLinea.datos : null;
  const resaltada = useMemo(
    () =>
      recorridoElegida?.sentidos
        .filter((s) => s.puntos.length > 1)
        .map((s) => ({ sentido: s.sentido, puntos: s.puntos.map((p): Coordenada => [p.latitud, p.longitud]) })) ?? null,
    [recorridoElegida],
  );
  const trazadoElegida = lineaElegida ? trazadoDeLinea(todos, lineaElegida.id) : null;

  function abrirLinea(linea: LineaCatalogo) {
    setLineaElegida(linea);
    setTocadas([]);
    setVerZona(false);
    setVerLinea(true);
  }

  function tocarMapa(cerca: LineaMapa[]) {
    const [unica] = cerca;
    if (cerca.length === 1 && unica) abrirLinea(unica);
    else if (cerca.length > 1) setTocadas(cerca);
  }

  function verLineaEnMapa() {
    if (lineaElegida && resaltada) {
      setSeguir(false);
      setEnfoque({ clave: `${lineaElegida.id}:${Date.now()}`, puntos: resaltada.flatMap((s) => s.puntos) });
    }
    setVerLinea(false);
  }

  function cambiarMostrarLineas(mostrar: boolean) {
    setMostrarLineas(mostrar);
    preferencias.guardar('lineas', mostrar ? null : 'no');
  }

  const hayUbicacion = posicion !== null;
  useIntervalo(
    async () => {
      if (!sentido) return;
      const pedir = (donde: { latitud: number; longitud: number } | null) =>
        api<ColectivoEnRuta[]>('/tiempo-real/colectivos', {
          consulta: { sentido_id: sentido.id, latitud: donde?.latitud, longitud: donde?.longitud },
        });
      try {
        let lista: ColectivoEnRuta[];
        try {
          lista = await pedir(ubicacionParaLlegada);
        } catch (e) {
          // En el borde de los 200 m la API puede medir distinto: se repite sin la ubicacion.
          if (!(ubicacionParaLlegada && e instanceof ErrorApi && e.estado === 400)) throw e;
          lista = await pedir(null);
        }
        setColectivos(lista);
        setListaRecibida(Date.now());
        setErrorColectivos('');
      } catch (e) {
        if (e instanceof ErrorApi && e.estado === 403 && e.message.startsWith(MENSAJE_SIN_CONSENTIMIENTO)) {
          // El permiso se retiro desde otro dispositivo: se vuelve a pedir cuando haga falta.
          olvidarUbicacion();
          setConPermiso(false);
          return;
        }
        setErrorColectivos(textoDeError(e));
      }
    },
    sentido ? CADA_CUANTO_MS : null,
    `${sentido?.id ?? ''}:${ubicacionParaLlegada !== null}`,
  );

  // El mapa encuadra el recorrido en la parte que no tapa la hoja.
  const hoja = useRef<HTMLElement>(null);
  const [tapado, setTapado] = useState({ abajo: 360, izquierda: 0 });
  useEffect(() => {
    const elemento = hoja.current;
    if (!elemento || typeof ResizeObserver === 'undefined') return;
    const medir = () => {
      const ancha = window.matchMedia('(min-width: 760px)').matches;
      const caja = elemento.getBoundingClientRect();
      setTapado(ancha ? { abajo: 0, izquierda: Math.round(caja.right) } : { abajo: Math.round(caja.height), izquierda: 0 });
    };
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);

  function elegirSentido(id: string) {
    if (id === sentido?.id) return;
    setSentidoId(id);
    setColectivos(null);
    setElegido(null);
    setSeguir(true);
    preferencias.guardar('sentido', id);
  }

  /** `recien` es la posicion que acaba de llegar, cuando el aviso estaba pendiente. */
  async function avisarEspera(recien?: Posicion) {
    const donde = recien ?? posicion;
    if (!sentido) return;
    if (!conPermiso) {
      avisoPendiente.current = true;
      setVerPermiso(true);
      return;
    }
    if (!donde) {
      avisoPendiente.current = true;
      setEsperandoUbicacion(true);
      return;
    }
    const lejos = recorrido.datos && recorrido.datos.length > 1 ? distanciaAlRecorridoM(donde, recorrido.datos) : 0;
    if (lejos > MAXIMO_AL_RECORRIDO_M) {
      setError(`Estás a ${formatoDistancia(lejos)} del recorrido. Para avisar que esperas tienes que estar en una calle por donde pasa.`);
      return;
    }
    setOcupado(true);
    setError('');
    try {
      const aviso = await api<AvisoCreado>('/avisos-espera', {
        metodo: 'POST',
        cuerpo: {
          latitud: donde.latitud,
          longitud: donde.longitud,
          sentido_id: sentido.id,
          personas,
          ...(eleccion !== 'primero' ? { jornada_id: eleccion } : {}),
        },
      });
      setViaje({
        tipo: 'pidiendo',
        solicitudId: aviso.solicitud_id,
        jornadaId: aviso.jornada_id,
        personas: aviso.personas,
        responderAntes: plazoLocal(aviso.responder_en_s),
      });
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 403 && e.message.startsWith(MENSAJE_SIN_CONSENTIMIENTO)) {
        olvidarUbicacion();
        setConPermiso(false);
        avisoPendiente.current = true;
        setVerPermiso(true);
      } else {
        setError(textoDeError(e));
      }
    } finally {
      setOcupado(false);
    }
  }

  async function dejarDeEsperar() {
    setOcupado(true);
    setError('');
    try {
      await api('/avisos-espera/actual', { metodo: 'DELETE' });
    } catch (e) {
      // Si el aviso ya habia vencido, igual se vuelve al inicio.
      if (!(e instanceof ErrorApi && e.estado === 404)) {
        setError(textoDeError(e));
        setOcupado(false);
        return;
      }
    }
    notificar('Listo, cancelaste el aviso');
    if (viaje.tipo === 'pidiendo' || viaje.tipo === 'aceptado') cerrados.current.add(viaje.solicitudId);
    setViaje({ tipo: 'libre' });
    setOcupado(false);
  }

  /**
   * Estado del viaje segun la API: al abrir la app (D-15) y cada 3 s
   * mientras hay uno en curso. Lo que termino y ya se mostro no se repite.
   */
  useIntervalo(
    async () => {
      let actual: ViajeActual;
      try {
        actual = await api<ViajeActual>('/avisos-espera/actual');
      } catch {
        return; // Sin conexion: se reintenta en la siguiente vuelta.
      }
      const siguiente = viajeDesde(actual);
      const clave = claveDe(actual);
      if (siguiente && clave && !cerrados.current.has(clave)) {
        setViaje(siguiente);
        return;
      }
      const mensaje = MENSAJE_FIN[actual.estado];
      if (mensaje && clave && !cerrados.current.has(clave)) {
        cerrados.current.add(clave);
        notificar(mensaje);
      }
      if (!siguiente && viaje.tipo !== 'libre' && viaje.tipo !== 'bajo') setViaje({ tipo: 'libre' });
    },
    viaje.tipo === 'libre' || viaje.tipo === 'bajo' ? 30_000 : ESTADO_VIAJE_MS,
    viaje.tipo,
  );

  const lista = useMemo(() => colectivos ?? [], [colectivos]);
  // El proximo: el que llega antes; sin ubicacion, el primero de la lista.
  const ordenados = useMemo(
    () => lista.toSorted((a, b) => (a.minutos_estimados ?? Infinity) - (b.minutos_estimados ?? Infinity)),
    [lista],
  );
  const proximo = ordenados.find((c) => c.jornada_id === elegido) ?? ordenados.find((c) => c.minutos_estimados !== null) ?? ordenados[0] ?? null;
  const vienen = useMemo(() => vienenHaciaTi(lista), [lista]);
  const maximo = maximoPersonas(eleccion, vienen);
  // Si el auto elegido ya no viene (paso o se lleno), se vuelve a «el primero que venga».
  useEffect(() => {
    if (eleccion === 'primero' || colectivos === null) return;
    const auto = vienen.find((c) => c.jornada_id === eleccion);
    if (!auto || auto.asientos_disponibles <= 0) setEleccion('primero');
  }, [eleccion, vienen, colectivos]);
  useEffect(() => {
    if (personas > maximo) setPersonas(Math.max(1, maximo));
  }, [personas, maximo]);
  const segundosRespuesta =
    viaje.tipo === 'pidiendo' ? Math.max(0, Math.ceil((new Date(viaje.responderAntes).getTime() - ahora) / 1000)) : 0;
  const autoDelViaje = viaje.tipo === 'pidiendo' || viaje.tipo === 'aceptado' ? (lista.find((c) => c.jornada_id === viaje.jornadaId) ?? null) : null;
  // Parte 20: a quien sigue el mapa: el auto del viaje (pedido, aceptado o a bordo) o el próximo que viene.
  const autoABordo = viaje.tipo === 'a-bordo' ? (lista.find((c) => c.patente === viaje.patente) ?? null) : null;
  const autoDelMapa = autoDelViaje ?? autoABordo ?? proximo;
  // Lejos del recorrido (en la casa) no se incluye a la persona: el mapa quedaria muy lejos del auto.
  const enfoqueAuto = enfoqueSeguir(autoDelMapa, lejosDelRecorrido ? null : posicion, tapado.abajo);
  const siguiendo = seguir && enfoqueAuto !== null;
  function dejarDeSeguir() {
    setSeguir(false);
    // Sin esto el mapa saltaria a un encuadre anterior (por ejemplo, «mi ubicación» de hace rato).
    setEnfoque(null);
  }
  const sinConexionHaceS = errorColectivos && listaRecibida !== null ? Math.round((ahora - listaRecibida) / 1000) : null;
  const buscandoUbicacion = esperandoUbicacion && conPermiso && estadoUbicacion !== 'denegada' && estadoUbicacion !== 'no-disponible';
  const llegaEn = proximo && proximo.minutos_estimados !== null ? `, llega en ${Math.max(0, proximo.minutos_estimados)} min` : '';
  const resumenHoja =
    viaje.tipo === 'pidiendo'
      ? 'Avisando al conductor…'
      : viaje.tipo === 'aceptado'
        ? `Tu código es ${viaje.codigo}${autoDelViaje ? `. ${autoDelViaje.patente}` : ''}`
      : viaje.tipo === 'a-bordo'
        ? `Vas en el ${viaje.patente}`
        : viaje.tipo === 'bajo'
          ? 'Llegaste: califica tu viaje'
          : proximo
            ? `Próximo: ${proximo.patente}${llegaEn}`
            : colectivos === null
              ? 'Buscando colectivos…'
              : 'No hay colectivos en este sentido ahora';
  // Al cambiar de etapa (avisó, subió, bajó) la hoja vuelve a abrirse.
  useEffect(() => setPlegada(false), [viaje.tipo]);

  return (
    <div className="inicio">
      <div className="inicio-mapa">
        <Mapa
          recorrido={recorrido.datos ?? []}
          colectivos={lista}
          miUbicacion={posicion}
          seleccionado={autoDelMapa?.jornada_id ?? null}
          alSeleccionar={(id) => {
            setElegido(id);
            setVerDetalle(true);
          }}
          // Letrero + «¿Hacia dónde vas?» (unos 160 px) y el alto del letrero de un colectivo que se sigue.
          margenSuperior={200}
          margenInferior={tapado.abajo}
          margenIzquierdo={tapado.izquierda}
          lineas={lineasEnMapa}
          lineaResaltada={resaltada}
          alTocarLineas={tocarMapa}
          alMoverse={setVista}
          enfocar={siguiendo ? enfoqueAuto : enfoque}
          ajustarAlRecorrido={!siguiendo}
          alMoverConLaMano={dejarDeSeguir}
        />
        <div className="mapa-controles">
          <button type="button" className="mapa-boton-redondo" onClick={irAMiUbicacion} aria-label="Mostrar mi ubicación">
            <LocateFixed size={22} aria-hidden="true" />
          </button>
          {demoActiva && (
            <span className="mapa-demo" role="status">
              <MapPinned size={16} aria-hidden="true" />
              Ubicación simulada (demostración)
              <button type="button" onClick={cambiarUbicacionDemo} aria-label="Usar mi ubicación real">
                <X size={16} aria-hidden="true" />
              </button>
            </span>
          )}
          {!siguiendo && enfoqueAuto && (
            <button type="button" className="mapa-boton mapa-seguir" onClick={() => setSeguir(true)}>
              <Bus size={16} aria-hidden="true" />
              {autoDelViaje || autoABordo ? 'Ver tu colectivo' : 'Ver el colectivo que viene'}
            </button>
          )}
          <button type="button" className="mapa-boton" onClick={() => setVerZona(true)} aria-haspopup="dialog">
            <Layers size={16} aria-hidden="true" />
            {!mostrarLineas
              ? 'Líneas ocultas'
              : !cercaParaLineas
                ? 'Acerca para ver líneas'
                : zona
                  ? `${zona.lineas.length}${zona.recortado ? '+' : ''} líneas aquí`
                  : 'Líneas aquí'}
          </button>
          {lineaElegida && (
            <span className="mapa-elegida">
              <button type="button" onClick={() => setVerLinea(true)} aria-haspopup="dialog">
                <span className="muestra muestra-ida" aria-hidden="true" />
                {lineaElegida.nombre}
              </button>
              <button type="button" onClick={() => setLineaElegida(null)} aria-label={`Quitar la ${lineaElegida.nombre} del mapa`}>
                <X size={16} aria-hidden="true" />
              </button>
            </span>
          )}
        </div>
      </div>

      <header className="inicio-barra">
        <div className="inicio-fila">
          {sentido && todos.length > 1 ? (
            // Con mas de una linea en la app, el letrero sirve para cambiar de linea.
            <button
              type="button"
              className="inicio-cambiar-linea"
              onClick={() => setVerLineas(true)}
              disabled={viaje.tipo !== 'libre'}
              aria-haspopup="dialog"
              aria-label={`Línea ${sentido.trazado.codigo} hacia ${sentido.destino}. Cambiar de línea`}
            >
              <Letrero codigo={sentido.trazado.codigo} destino={sentido.destino} detalle={`Desde ${sentido.origen}`} className="inicio-letrero" />
              <ChevronDown size={18} aria-hidden="true" className="inicio-cambiar-icono" />
            </button>
          ) : sentido ? (
            <Letrero codigo={sentido.trazado.codigo} destino={sentido.destino} detalle={`Desde ${sentido.origen}`} className="inicio-letrero" />
          ) : (
            <span className="inicio-letrero-vacio">Cargando recorridos…</span>
          )}
          <button type="button" className="boton-flotante boton-avatar" onClick={() => setVerMenu(true)} aria-label="Menú">
            <MenuIniciales />
          </button>
        </div>
        {delMismoTrazado.length > 1 && (
          <div className="sentidos" role="group" aria-labelledby="titulo-sentidos">
            <span className="sentidos-titulo" id="titulo-sentidos">
              ¿Hacia dónde vas?
            </span>
            {delMismoTrazado.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === sentido?.id}
                disabled={viaje.tipo !== 'libre'}
                onClick={() => elegirSentido(s.id)}
              >
                {nombreCorto(s.destino)}
              </button>
            ))}
          </div>
        )}
      </header>

      <section ref={hoja} id="hoja-viaje" className={`hoja${plegada ? ' hoja-plegada' : ''}`} aria-label="Tu viaje">
        <button
          type="button"
          className="hoja-asa"
          aria-expanded={!plegada}
          aria-controls="hoja-viaje"
          aria-label={plegada ? 'Subir el panel' : 'Bajar el panel para ver el mapa'}
          onPointerDown={(e) => {
            arrastre.current = { y: e.clientY, movio: false };
            // Que el soltar llegue al asa aunque el dedo (o el mouse) ya este mas abajo.
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            const inicio = arrastre.current;
            if (!inicio) return;
            const desplazamiento = e.clientY - inicio.y;
            // Deslizar hacia abajo la baja y hacia arriba la sube; un toque la alterna (en onClick).
            if (Math.abs(desplazamiento) > 30) {
              inicio.movio = true;
              setPlegada(desplazamiento > 0);
            }
          }}
          onClick={() => {
            if (arrastre.current?.movio) {
              arrastre.current = null;
              return;
            }
            arrastre.current = null;
            setPlegada(!plegada);
          }}
        />
        {plegada && (
          <button type="button" className="hoja-resumen" onClick={() => setPlegada(false)}>
            <span>{resumenHoja}</span>
            <span className="hoja-ver-mas">
              Ver más
              <ChevronUp size={20} aria-hidden="true" />
            </span>
          </button>
        )}
        {trazados.error && <MensajeError>{trazados.error}</MensajeError>}

        {viaje.tipo === 'libre' && (
          <>
            {/* Parte 20: «Escuchar» lee el próximo colectivo, para quien lee con dificultad. */}
            <div className="hoja-cabecera">
              <LineaTarifa tarifas={tarifas.datos ?? []} />
              {colectivos !== null && (
                <BotonEscuchar
                  className="hoja-escuchar"
                  texto={textoProximo(proximo, { destino: sentido?.destino ?? null, hayUbicacion, lejos: lejosDelRecorrido })}
                />
              )}
            </div>
            {hayUbicacion && !lejosDelRecorrido ? (
              <ListaVienen
                colectivos={vienen}
                cargando={colectivos === null && !errorColectivos}
                eleccion={eleccion}
                alElegir={(e) => {
                  setEleccion(e);
                  if (e !== 'primero') setElegido(e);
                }}
                sinConexionHaceS={sinConexionHaceS}
              />
            ) : (
              <Proximo
                colectivo={proximo}
                cargando={colectivos === null && !errorColectivos}
                hayUbicacion={hayUbicacion}
                lejos={lejosDelRecorrido}
                posicion={posicion}
                alAbrir={() => setVerDetalle(true)}
              />
            )}
            {errorColectivos && sinConexionHaceS === null && <p className="mensaje mensaje-aviso">{errorColectivos}</p>}
            {lejosDelRecorrido && distanciaAlRecorrido !== null && (
              <p className="mensaje mensaje-aviso">
                Estás a {formatoDistancia(distanciaAlRecorrido)} del recorrido: ves por dónde van los colectivos, pero para pedir uno
                tienes que estar en una calle por donde pasa.
              </p>
            )}

            <SelectorPersonas personas={personas} maximo={maximo} alCambiar={setPersonas} />
            {estadoUbicacion === 'denegada' && (
              <p className="mensaje mensaje-aviso">
                {dentroDeApp
                  ? `Estás en el navegador de ${dentroDeApp}, que no comparte tu ubicación. Abre esta página en Chrome o Safari: menú ⋮ o ··· y «Abrir en el navegador».`
                  : 'El teléfono bloqueó la ubicación. Actívala para este sitio en la configuración del navegador y vuelve a intentar.'}
              </p>
            )}
            <MensajeError>{error}</MensajeError>
            <button
              type="button"
              className="boton boton-principal boton-ancho boton-gigante"
              onClick={() => void avisarEspera()}
              disabled={ocupado || buscandoUbicacion || !sentido}
            >
              <Hand />
              <span>
                {buscandoUbicacion ? 'Buscando tu ubicación…' : 'Avisar al conductor'}
                <small>
                  {/* Parte 20: el pedido dice hacia dónde va, para no pedir en el sentido equivocado. */}
                  {eleccion === 'primero'
                    ? sentido
                      ? `Hacia ${sentido.destino}`
                      : 'Le llega a los que vienen con asientos'
                    : `Le llega al ${vienen.find((c) => c.jornada_id === eleccion)?.patente ?? 'colectivo elegido'}${
                        sentido ? `, hacia ${sentido.destino}` : ''
                      }`}
                </small>
              </span>
            </button>
            {/* Parte 20: las pruebas mostraron que dos buscadores confunden; queda uno, como botón. */}
            <div className="hoja-enlaces">
              <Link className="boton boton-secundario hoja-como-llegar" to="/como-llegar">
                <Signpost size={20} aria-hidden="true" />
                ¿Cómo llego?
              </Link>
              <button type="button" className="boton boton-texto" onClick={() => setVerLista(true)}>
                <List size={18} aria-hidden="true" />
                Ver como lista
              </button>
            </div>
          </>
        )}

        {viaje.tipo === 'pidiendo' && (
          <EsperandoRespuesta
            patente={autoDelViaje?.patente ?? (viaje.jornadaId ? 'colectivo' : null)}
            personas={viaje.personas}
            segundosRestantes={segundosRespuesta}
            ocupado={ocupado}
            alCancelar={() => void dejarDeEsperar()}
          />
        )}

        {viaje.tipo === 'aceptado' && (
          <Aceptado
            codigo={viaje.codigo}
            colectivo={autoDelViaje}
            personas={viaje.personas}
            ocupado={ocupado}
            alCancelar={() => void dejarDeEsperar()}
          />
        )}

        {viaje.tipo === 'a-bordo' && <ABordo patente={viaje.patente} codigo={viaje.codigo} />}
        {(viaje.tipo === 'pidiendo' || viaje.tipo === 'aceptado') && <MensajeError>{error}</MensajeError>}
      </section>

      <ConsentimientoUbicacion
        abierto={verPermiso}
        alAceptar={() => {
          setVerPermiso(false);
          setConPermiso(true);
          if (avisoPendiente.current) setEsperandoUbicacion(true);
        }}
        alCancelar={() => {
          setVerPermiso(false);
          avisoPendiente.current = false;
          centrarAlLlegar.current = false;
        }}
      />

      <Dialogo abierto={verDetalle && proximo !== null} alCerrar={() => setVerDetalle(false)} titulo={proximo ? `Colectivo ${proximo.patente}` : ''}>
        {proximo && (
          <DetalleColectivo
            colectivo={proximo}
            destino={sentido?.destino ?? ''}
            posicion={posicion}
            lejos={lejosDelRecorrido}
            puedePedir={viaje.tipo === 'libre' && proximo.viene_hacia_ti !== false && proximo.asientos_disponibles > 0 && hayUbicacion && !lejosDelRecorrido}
            alPedir={() => {
              setEleccion(proximo.jornada_id);
              setVerDetalle(false);
            }}
          />
        )}
        <MensajeError>{verDetalle ? error : ''}</MensajeError>
      </Dialogo>

      <Dialogo abierto={verLista} alCerrar={() => setVerLista(false)} titulo="Colectivos en servicio">
        <ListaColectivos
          colectivos={ordenados}
          alElegir={(c) => {
            setElegido(c.jornada_id);
            setVerLista(false);
            setVerDetalle(true);
          }}
        />
      </Dialogo>

      <DespuesDelViaje
        key={viaje.tipo === 'bajo' ? viaje.abordajeId : 'sin-viaje'}
        viaje={viaje.tipo === 'bajo' ? viaje : null}
        alTerminar={() => {
          if (viaje.tipo === 'bajo') cerrados.current.add(viaje.abordajeId);
          setViaje({ tipo: 'libre' });
          notificar('Gracias por contarnos cómo te fue');
        }}
      />

      <Dialogo
        abierto={verLineas}
        alCerrar={() => setVerLineas(false)}
        titulo="¿En qué línea vas?"
        descripcion={<p>Estas líneas ya usan la aplicación. Para ver otras, usa «Buscar una línea» en el menú.</p>}
      >
        <ul className="lineas-app">
          {todos.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={t.id === sentido?.trazado_id}
                onClick={() => {
                  const primero = t.sentidos[0];
                  if (primero && t.id !== sentido?.trazado_id) elegirSentido(primero.id);
                  setVerLineas(false);
                }}
              >
                <Letrero codigo={t.codigo} chico />
                <span>
                  <b>{t.nombre}</b>
                  <small>{t.comuna}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Dialogo>
      <Dialogo
        abierto={verZona}
        alCerrar={() => setVerZona(false)}
        titulo="Líneas en esta zona"
        descripcion={<p>Recorridos oficiales de colectivos que pasan por lo que ves en el mapa. También puedes tocar una línea en el mapa.</p>}
      >
        <label className="casilla">
          <input type="checkbox" checked={mostrarLineas} onChange={(e) => cambiarMostrarLineas(e.target.checked)} />
          <span>Mostrar las líneas en el mapa</span>
        </label>
        {mostrarLineas && !cercaParaLineas && <p className="mensaje mensaje-aviso">Acerca el mapa para ver las líneas que pasan por la zona.</p>}
        {mostrarLineas && cercaParaLineas && zona && zona.lineas.length === 0 && (
          <p className="proximo-vacio">No hay recorridos dibujados en esta zona.</p>
        )}
        {mostrarLineas && cercaParaLineas && zona && zona.lineas.length > 0 && (
          <>
            <ListaLineas
              lineas={zona.lineas.toSorted((a, b) => (a.numero_linea ?? '~').localeCompare(b.numero_linea ?? '~', 'es', { numeric: true }))}
              alElegir={abrirLinea}
            />
            {zona.recortado && <p className="campo-ayuda">Pasan más líneas por aquí: acerca el mapa para verlas todas.</p>}
          </>
        )}
        <Link className="boton boton-texto" to="/recorridos">
          <Search size={18} aria-hidden="true" />
          Buscar por calle o lugar
        </Link>
      </Dialogo>

      <Dialogo
        abierto={tocadas.length > 0}
        alCerrar={() => setTocadas([])}
        titulo={`Por aquí pasan ${tocadas.length} líneas`}
        descripcion={<p>¿Cuál quieres ver?</p>}
      >
        <ListaLineas lineas={tocadas} alElegir={abrirLinea} />
      </Dialogo>

      <Dialogo
        abierto={verLinea && lineaElegida !== null}
        alCerrar={() => setVerLinea(false)}
        titulo={lineaElegida?.nombre ?? ''}
        descripcion={
          lineaElegida && (
            <p>
              {lineaElegida.desde} – {lineaElegida.hasta}
            </p>
          )
        }
      >
        {lineaElegida && (
          <FichaLinea
            linea={lineaElegida}
            sentidos={resaltada?.map((s) => s.sentido) ?? null}
            enApp={trazadoElegida !== null}
            listo={resaltada !== null}
            alVerEnMapa={verLineaEnMapa}
            alVerColectivos={
              trazadoElegida && viaje.tipo === 'libre'
                ? () => {
                    const primero = trazadoElegida.sentidos[0];
                    if (primero) elegirSentido(primero.id);
                    setLineaElegida(null);
                  }
                : undefined
            }
          />
        )}
        <MensajeError>{verLinea ? (detalleLinea.error ?? '') : ''}</MensajeError>
      </Dialogo>

      <MenuCuenta
        abierto={verMenu}
        alCerrar={() => setVerMenu(false)}
        alVerGuia={() => setVerGuia(true)}
        demo={cuentaDemo ? { activa: demoActiva, cambiar: cambiarUbicacionDemo } : undefined}
      />
      <Guia abierta={verGuia} alCerrar={() => setVerGuia(false)} />
    </div>
  );
}

function MenuIniciales() {
  const usuario = useUsuario();
  return <>{iniciales(usuario.nombre_completo)}</>;
}

function Hand() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 11V6a2 2 0 0 0-4 0v1M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </svg>
  );
}

/** Tarifa vigente arriba de todo: es lo primero que pregunta quien sube. */
function LineaTarifa({ tarifas }: { tarifas: Tarifa[] }) {
  if (tarifas.length === 0) return null;
  return (
    <p className="tarifa-linea">
      <Banknote size={18} aria-hidden="true" />
      <span>
        {tarifas
          .map((t) => `${t.nombre} ${formatoPesos(t.monto)}${t.hora_inicio && t.hora_fin ? ` (${horaCorta(t.hora_inicio)} a ${horaCorta(t.hora_fin)})` : ''}`)
          .join(', ')}
      </span>
    </p>
  );
}

function Proximo({
  colectivo,
  cargando,
  hayUbicacion,
  lejos,
  posicion,
  alAbrir,
}: {
  colectivo: ColectivoEnRuta | null;
  cargando: boolean;
  hayUbicacion: boolean;
  /** La persona esta lejos del recorrido: no hay minutos, pero no porque haya pasado. */
  lejos: boolean;
  posicion: { latitud: number; longitud: number } | null;
  alAbrir(): void;
}) {
  if (cargando) {
    return <p className="proximo-vacio">Buscando colectivos en camino…</p>;
  }
  if (!colectivo) {
    return (
      <div className="proximo-vacio">
        <Route size={28} aria-hidden="true" />
        <p>
          <b>No hay colectivos en servicio en este sentido ahora.</b> La pantalla se actualiza sola.
        </p>
      </div>
    );
  }
  const minutos = colectivo.minutos_estimados;
  const distancia = posicion ? distanciaMetros(posicion, colectivo) : null;
  return (
    <button type="button" className={`proximo${colectivo.atenuado ? ' proximo-atenuado' : ''}`} onClick={alAbrir}>
      <span className="proximo-minutos">
        {minutos === null ? (
          <span className="proximo-sin-minutos">{!hayUbicacion ? 'Sin ubicación' : lejos ? 'Lejos del recorrido' : 'Ya pasó'}</span>
        ) : (
          <>
            <b>{minutos <= 0 ? 'Ya' : minutos}</b>
            <span>{minutos <= 0 ? 'llegando' : minutos === 1 ? 'minuto' : 'minutos'}</span>
          </>
        )}
      </span>
      <span className="proximo-datos">
        <span className="proximo-titulo">Próximo: {colectivo.patente}</span>
        <span className="proximo-fila">
          <Asientos cantidad={colectivo.asientos_disponibles} />
          <span className="proximo-vehiculo">{colectivo.vehiculo}</span>
        </span>
        <span className="proximo-nota">
          {colectivo.atenuado
            ? `Sin señal: última posición hace ${colectivo.actualizado_hace_s} s`
            : distancia !== null
              ? `A ${formatoDistancia(distancia)} de ti`
              : 'Activa tu ubicación para ver cuánto falta'}
        </span>
      </span>
      <ChevronRight className="proximo-flecha" size={22} aria-hidden="true" />
    </button>
  );
}

function DetalleColectivo({
  colectivo,
  destino,
  posicion,
  lejos,
  puedePedir,
  alPedir,
}: {
  colectivo: ColectivoEnRuta;
  destino: string;
  posicion: { latitud: number; longitud: number } | null;
  lejos: boolean;
  puedePedir: boolean;
  alPedir(): void;
}) {
  const distancia = posicion ? distanciaMetros(posicion, colectivo) : null;
  return (
    <>
      <dl className="ficha">
        <div>
          <dt>Patente</dt>
          <dd>
            <Patente>{colectivo.patente}</Patente>
          </dd>
        </div>
        <div>
          <dt>Auto</dt>
          <dd>{colectivo.vehiculo}</dd>
        </div>
        <div>
          <dt>Asientos</dt>
          <dd>
            <Asientos cantidad={colectivo.asientos_disponibles} />
          </dd>
        </div>
        <div>
          <dt>Nota del conductor</dt>
          <dd className="nota">
            <Star size={16} aria-hidden="true" />
            {formatoNota(colectivo.nota_promedio)}
          </dd>
        </div>
        <div>
          <dt>Llega en</dt>
          <dd>
            {colectivo.minutos_estimados !== null
              ? colectivo.minutos_estimados <= 0
                ? 'Está llegando'
                : `${colectivo.minutos_estimados} min`
              : !posicion
                ? 'Activa tu ubicación'
                : lejos
                  ? 'Estás lejos del recorrido'
                  : 'Ya pasó por tu punto'}
          </dd>
        </div>
        <div>
          <dt>Va hacia</dt>
          <dd>{destino}</dd>
        </div>
      </dl>
      {puedePedir ? (
        <>
          <button type="button" className="boton boton-principal boton-ancho boton-grande" onClick={alPedir}>
            Pedir este colectivo
          </button>
          <p className="campo-ayuda">
            Después dices cuántos son y tocas «Avisar al conductor»
            {distancia !== null ? `. Está a ${formatoDistancia(distancia)} de ti` : ''}.
          </p>
        </>
      ) : (
        <p className="campo-ayuda">
          {colectivo.asientos_disponibles <= 0
            ? 'Va lleno: elige otro de la lista.'
            : colectivo.viene_hacia_ti === false
              ? 'Ya pasó por donde estás.'
              : 'Para pedirlo, activa tu ubicación y espera en una calle del recorrido.'}
        </p>
      )}
    </>
  );
}

function ListaColectivos({
  colectivos,
  posicion,
  alElegir,
  deshabilitado,
}: {
  colectivos: ColectivoEnRuta[];
  posicion?: { latitud: number; longitud: number } | null;
  alElegir(colectivo: ColectivoEnRuta): void;
  deshabilitado?: boolean;
}) {
  if (colectivos.length === 0) {
    return <p className="proximo-vacio">No hay colectivos en servicio en este sentido.</p>;
  }
  return (
    <ul className="elegir">
      {colectivos.map((c) => (
        <li key={c.jornada_id}>
          <button type="button" className="elegir-opcion" disabled={deshabilitado} onClick={() => alElegir(c)}>
            <Patente>{c.patente}</Patente>
            <span className="elegir-vehiculo">
              {c.minutos_estimados === null ? c.vehiculo : `Llega en ${c.minutos_estimados} min`}
            </span>
            {posicion ? (
              <span className="elegir-distancia">{formatoDistancia(distanciaMetros(posicion, c))}</span>
            ) : (
              <Asientos cantidad={c.asientos_disponibles} />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Al bajar: calificar con estrellas y, si quiere, felicitar o reportar (CU-06). */
function DespuesDelViaje({
  viaje,
  alTerminar,
}: {
  viaje: { abordajeId: string; patente: string } | null;
  alTerminar(): void;
}) {
  const [reporte, setReporte] = useState<'queja' | 'felicitacion' | null>(null);
  const [estrellas, setEstrellas] = useState<number | null>(null);
  return (
    <>
      <Dialogo
        abierto={viaje !== null && reporte === null}
        alCerrar={alTerminar}
        titulo="Califica tu viaje"
        descripcion={viaje && <p>Colectivo {viaje.patente}. Toca una estrella.</p>}
      >
        {viaje &&
          (estrellas === null ? (
            <Calificar viajeId={viaje.abordajeId} alCalificar={setEstrellas} />
          ) : (
            <div className="calificado">
              <EstrellasFijas valor={estrellas} />
              <p>¡Gracias! Tu calificación ayuda a otros pasajeros.</p>
            </div>
          ))}
        <div className="dialogo-acciones">
          <button type="button" className="boton boton-secundario boton-ancho" onClick={() => setReporte('felicitacion')}>
            Felicitar al conductor
          </button>
          <button type="button" className="boton boton-secundario boton-ancho" onClick={() => setReporte('queja')}>
            Reportar un problema
          </button>
          <button type="button" className="boton boton-texto" onClick={alTerminar}>
            Listo
          </button>
        </div>
      </Dialogo>
      {reporte && viaje && (
        <Reportar
          abordajeId={viaje.abordajeId}
          tipoInicial={reporte}
          alCerrar={() => setReporte(null)}
          alEnviar={() => {
            setReporte(null);
            alTerminar();
          }}
        />
      )}
    </>
  );
}

function MenuCuenta({
  abierto,
  alCerrar,
  alVerGuia,
  demo,
}: {
  abierto: boolean;
  alCerrar(): void;
  alVerGuia(): void;
  /** Solo en las cuentas de la demo. */
  demo?: { activa: boolean; cambiar(): void };
}) {
  const usuario = useUsuario();
  const { salir } = useSesion();
  return (
    <Dialogo abierto={abierto} alCerrar={alCerrar} titulo={usuario.nombre_completo} descripcion={<p>{usuario.correo_electronico}</p>}>
      <nav className="menu">
        <Link className="menu-opcion" to="/como-llegar" onClick={alCerrar}>
          <Signpost size={20} aria-hidden="true" />
          ¿Cómo llego?
        </Link>
        <Link className="menu-opcion" to="/recorridos" onClick={alCerrar}>
          <Search size={20} aria-hidden="true" />
          Buscar una línea
        </Link>
        <Link className="menu-opcion" to="/viajes" onClick={alCerrar}>
          <Route size={20} aria-hidden="true" />
          Mis viajes
        </Link>
        <Link className="menu-opcion" to="/cuenta" onClick={alCerrar}>
          <UserRound size={20} aria-hidden="true" />
          Mi cuenta y privacidad
        </Link>
        <button
          type="button"
          className="menu-opcion"
          onClick={() => {
            alCerrar();
            alVerGuia();
          }}
        >
          <CircleHelp size={20} aria-hidden="true" />
          ¿Cómo funciona?
        </button>
        {demo && (
          <button
            type="button"
            className="menu-opcion"
            onClick={() => {
              alCerrar();
              demo.cambiar();
            }}
          >
            <MapPinned size={20} aria-hidden="true" />
            {demo.activa ? 'Usar mi ubicación real' : 'Simular mi ubicación (demostración)'}
          </button>
        )}
        <button type="button" className="menu-opcion" onClick={() => void salir()}>
          <LogOut size={20} aria-hidden="true" />
          Cerrar sesión
        </button>
      </nav>
    </Dialogo>
  );
}
