/**
 * Formas de los datos que devuelve la API. Se escriben a mano a partir de
 * los controladores de api/src/modulos; si la API cambia una respuesta,
 * este archivo es el primer lugar a revisar.
 */

export type Rol = 'pasajero' | 'conductor' | 'representante' | 'administrador';

export interface Usuario {
  id: string;
  nombre_completo: string;
  correo_electronico: string;
  rol: Rol;
}

export interface Sesion {
  token_acceso: string;
  usuario: Usuario;
}

export type NombreSentido = 'ida' | 'vuelta';

export interface Sentido {
  id: string;
  trazado_id: string;
  sentido: NombreSentido;
  origen: string;
  destino: string;
}

export interface Trazado {
  id: string;
  codigo: string;
  nombre: string;
  comuna: string;
  /** Linea del catalogo de la que salio el trazado; null si no salio del catalogo. */
  linea_catalogo_id: number | null;
  sentidos: Sentido[];
}

export interface TrazadoPropio {
  id: string;
  codigo: string;
  nombre: string;
  comuna: string;
}

export interface PuntoRuta {
  orden: number;
  latitud: number;
  longitud: number;
  distancia_acumulada_m: number;
}

/** Colectivo en servicio, como lo ve el pasajero en el mapa. */
export interface ColectivoEnRuta {
  jornada_id: string;
  patente: string;
  vehiculo: string;
  asientos_disponibles: number;
  nota_promedio: number | null;
  latitud: number;
  longitud: number;
  actualizado_hace_s: number;
  /** La ultima senal tiene mas de 30 segundos: se muestra atenuado. */
  atenuado: boolean;
  /** null si el pasajero no compartio su ubicacion o si el colectivo ya paso; 0 si esta llegando. */
  minutos_estimados: number | null;
  /** Flujo nuevo: false si ya paso por donde esta el pasajero; null sin su ubicacion. */
  viene_hacia_ti?: boolean | null;
}

export interface AvisoCreado {
  numero_tramo: number;
  personas: number;
  expira_en: string;
  reactivado: boolean;
  solicitud_id: string;
  /** null = «el primero que venga». */
  jornada_id: string | null;
  estado: 'pendiente';
  responder_antes: string;
  /** Segundos para que el conductor responda, segun el reloj del servidor. */
  responder_en_s: number;
}

// ---------- Flujo nuevo (EVA 4): pedir colectivo, codigo de grupo ----------

/** Lo que la app del pasajero muestra al abrirse: GET /avisos-espera/actual. */
export type ViajeActual =
  | { estado: 'ninguno' }
  | {
      estado: 'pendiente' | 'aceptado' | 'rechazado' | 'vencido' | 'no_estaba';
      solicitud_id: string | null;
      jornada_id: string | null;
      sentido_id: string;
      codigo: number | null;
      personas: number;
      responder_antes: string | null;
      responder_en_s: number | null;
      expira_en: string;
    }
  | {
      estado: 'a_bordo' | 'bajado';
      abordaje_id: string;
      patente: string;
      sentido_id: string;
      codigo: number;
      personas: number;
      abordado_en: string;
      bajado_en: string | null;
    };

export interface SolicitudConductor {
  solicitud_id: string;
  nombre: string;
  personas: number;
  para_este_auto: boolean;
  metros: number | null;
  /** Metros por el recorrido (negativo si el auto ya paso). */
  metros_ruta: number | null;
  latitud: number;
  longitud: number;
  responder_antes: string;
  /** Segundos que quedan, segun el reloj del servidor (la hora del celular puede estar mal). */
  responder_en_s: number;
}

export interface GrupoEsperando {
  codigo: number;
  nombre: string;
  personas: number;
  metros: number | null;
  metros_ruta: number | null;
  latitud: number;
  longitud: number;
  puede_marcar: boolean;
}

export interface GrupoABordo {
  codigo: number;
  personas: number;
  nombre: string;
}

/** GET /jornadas/actual/pasajeros: lo que ve el conductor. */
export interface PanelPasajeros {
  asientos_disponibles: number;
  asientos_libres: number;
  solicitudes: SolicitudConductor[];
  te_esperan: GrupoEsperando[];
  a_bordo: GrupoABordo[];
}

export interface Abordaje {
  id: string;
  abordado_en: string;
  distancia_al_vehiculo_m: number;
}

export type TipoReporte = 'queja' | 'felicitacion';
export type EstadoReporte = 'pendiente' | 'en_revision' | 'cerrado';
export type CategoriaReporte =
  | 'conduccion_riesgosa'
  | 'uso_de_celular'
  | 'sospecha_de_alcohol'
  | 'trato_al_pasajero'
  | 'cobro_incorrecto'
  | 'buen_servicio'
  | 'otro';

export interface Viaje {
  id: string;
  abordado_en: string;
  patente: string;
  sentido: NombreSentido;
  estrellas: number | null;
  reporte_tipo: TipoReporte | null;
  reporte_estado: EstadoReporte | null;
  reporte_respuesta: string | null;
}

// ---------- Conductor ----------

export interface Jornada {
  id: string;
  patente: string;
  sentido_id: string;
  asientos_disponibles: number;
  capacidad: number;
  iniciada_en: string;
}

export interface VehiculoDisponible {
  id: string;
  patente: string;
  marca: string;
  modelo: string;
  capacidad: number;
}

/** Lo que responde la API al aceptar una posicion del conductor. */
export interface RespuestaPosicion {
  distancia_ruta_m: number;
  numero_tramo: number;
  velocidad_kmh: number;
  /** Lo que falta para el final del recorrido del sentido actual. */
  metros_al_terminal: number;
}

export interface EsperaAdelante {
  metros_adelante: number;
  numero_tramo: number;
  personas: number;
}

// ---------- Representante ----------

export interface JornadaAbierta {
  id: string;
  patente: string;
  iniciada_en: string;
}

export interface AvisoDelTrazado {
  sentido: NombreSentido;
  numero_tramo: number;
  distancia_ruta_m: number;
  personas: number;
}

export interface Reporte {
  id: string;
  tipo: TipoReporte;
  categoria: CategoriaReporte;
  descripcion: string;
  estado: EstadoReporte;
  respuesta: string | null;
  creado_en: string;
  cerrado_en: string | null;
  patente: string;
  conductor: string;
}

export interface Tarifa {
  id: string;
  nombre: string;
  monto: number;
  hora_inicio: string | null;
  hora_fin: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
}

export interface Vehiculo {
  id: string;
  patente: string;
  marca: string;
  modelo: string;
  anio: number;
  capacidad: number;
  activo: boolean;
  en_servicio: boolean;
}

export interface Conductor {
  usuario_id: string;
  nombre_completo: string;
  correo_electronico: string;
  habilitado: boolean;
  en_servicio: boolean;
}

export interface DemandaFila {
  sentido: NombreSentido;
  numero_tramo: number;
  hora: number;
  avisos: number;
  personas: number;
}

export interface EstadisticaConductor {
  conductor: string;
  abordajes: number;
  nota_promedio: number | null;
  quejas: number;
  felicitaciones: number;
}

// ---------- Administrador ----------

export type TipoEvento =
  | 'inicio_sesion_exitoso'
  | 'inicio_sesion_fallido'
  | 'cierre_sesion'
  | 'acceso_denegado'
  | 'inicio_jornada'
  | 'fin_jornada'
  | 'cambio_tarifa'
  | 'cambio_estado_reporte'
  | 'cambio_datos_maestros'
  | 'eliminacion_cuenta';

export interface EventoAuditoria {
  tipo: TipoEvento;
  usuario_id: string | null;
  direccion_ip?: string;
  detalle?: Record<string, unknown>;
  ocurrido_en: string;
}

export interface PaginaAuditoria {
  pagina: number;
  por_pagina: number;
  eventos: EventoAuditoria[];
}

// ---------- Catalogo oficial de recorridos (RNTPP) ----------

export interface LineaCatalogo {
  id: number;
  nombre: string;
  numero_linea: string | null;
  empresa: string | null;
  tipo_servicio: 'urbano' | 'rural';
  variante: string;
  alternativo: boolean;
  circular: boolean;
  desde: string;
  hasta: string;
  comunas: string[];
  tiene_trazado: boolean;
  distancia_m?: number;
}

export interface SentidoCatalogo {
  sentido: NombreSentido;
  calles: { orden: number; calle: string; comuna: string }[];
  puntos: { latitud: number; longitud: number; distancia_acumulada_m: number }[];
}

export interface DetalleLineaCatalogo extends LineaCatalogo {
  folio: number;
  flota_vigente: number | null;
  origen: string;
  comuna_origen: string;
  lugar_origen: string | null;
  destino: string;
  comuna_destino: string;
  lugar_destino: string | null;
  sentidos: SentidoCatalogo[];
}

/** [latitud, longitud] */
export type Coordenada = [number, number];

/** Linea del catalogo en el mapa principal: su resumen y los pedazos que caen en la zona visible. */
export interface LineaMapa extends LineaCatalogo {
  tramos: { sentido: NombreSentido; puntos: Coordenada[] }[];
}

export interface MapaCatalogo {
  lineas: LineaMapa[];
  /** Pasan mas lineas por la zona que las que vienen: hay que acercar el mapa. */
  recortado: boolean;
}

/** Recuadro del mapa en grados. */
export interface Recuadro {
  sur: number;
  oeste: number;
  norte: number;
  este: number;
}

// ---------- Administracion de trazados y representantes (CU-13) ----------

export interface TrazadoAdministracion {
  id: string;
  codigo: string;
  nombre: string;
  comuna: string;
  activo: boolean;
  representante: { id: string; nombre_completo: string; correo_electronico: string; activo: boolean };
  sentidos: { sentido: NombreSentido; origen: string; destino: string }[];
  vehiculos: number;
  conductores: number;
  en_servicio: number;
}

export interface RepresentanteAdministracion {
  id: string;
  nombre_completo: string;
  correo_electronico: string;
  activo: boolean;
  creado_en?: string;
  trazados: { id: string; codigo: string; nombre: string; activo: boolean }[];
}

// ---------- «Cómo llegar» (EVA 4): un colectivo, sin trasbordos ----------

export interface LugarEncontrado {
  nombre: string;
  /** Comuna o sector, para distinguir dos lugares con el mismo nombre. */
  detalle: string | null;
  latitud: number;
  longitud: number;
  /** osm = buscador de OpenStreetMap; catalogo = terminal de una linea. */
  fuente: 'osm' | 'catalogo';
}

export interface LugaresEncontrados {
  lugares: LugarEncontrado[];
  /** Texto de atribucion de OpenStreetMap, cuando hay resultados suyos. */
  atribucion: string | null;
  /**
   * Parte 20: si lo escrito no encontraba nada y se corrigieron faltas de
   * ortografia, el texto con que se encontraron estos lugares.
   */
  corregido?: string | null;
}

export type Rumbo = 'norte' | 'noreste' | 'este' | 'sureste' | 'sur' | 'suroeste' | 'oeste' | 'noroeste';

/** Donde se toma o se deja el colectivo, y la caminata hasta ahi (o desde ahi). */
export interface PuntoDeViaje {
  latitud: number;
  longitud: number;
  caminar_m: number;
  minutos_a_pie: number;
  rumbo: Rumbo;
  /** Google Maps a pie, calle por calle. Lo abre la persona; la app no lo consulta. */
  enlace_a_pie: string;
}

export interface LineaDeOpcion {
  id: number;
  numero: string;
  nombre: string;
  /** La linea usa la aplicacion: se puede ver donde vienen sus autos. */
  en_app: boolean;
  trazado_id: string | null;
  sentido_id: string | null;
}

export interface OpcionViaje {
  /** Lineas que se toman y se dejan en el mismo lugar (las de la app primero). */
  lineas: LineaDeOpcion[];
  en_app: boolean;
  hacia: string;
  subida: PuntoDeViaje;
  bajada: PuntoDeViaje;
  viaje_m: number;
  minutos_viaje: number;
  minutos_total: number;
  /** Puntos del recorrido entre la subida y la bajada, como [latitud, longitud]. */
  tramo: [number, number][];
}

export interface OpcionesViaje {
  a_pie_m: number;
  minutos_a_pie: number;
  enlace_a_pie: string;
  opciones: OpcionViaje[];
}
