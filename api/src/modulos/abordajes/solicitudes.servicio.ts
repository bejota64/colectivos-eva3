import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { desdeGeoJson, distanciaMetros } from '../../comun/geo';
import type { AvisoEsperaDoc } from '../../comun/mongo/mongo.servicio';
import { type JornadaFila } from '../jornadas/jornadas.repositorio';
import { JornadasServicio } from '../jornadas/jornadas.servicio';
import { VELOCIDAD_DETENIDO_KMH, VIGENCIA_POSICION_S } from '../jornadas/reglas-jornada';
import { UbicacionesRepositorio } from '../jornadas/ubicaciones.repositorio';
import { AbordajesRepositorio } from './abordajes.repositorio';
import { AvisosRepositorio } from './avisos.repositorio';
import { DISTANCIA_MAXIMA_ABORDAJE_M, MAXIMO_ABORDAJES_POR_DIA } from './reglas-abordaje';
import { asientosLibres, estadoVigente, segundosParaResponder, siguienteCodigo } from './reglas-solicitud';

/** Codigo de MongoDB para «valor duplicado en un indice unico». */
const DUPLICADO = 11000;

export interface PosicionAuto {
  distanciaRutaM: number;
  latitud: number;
  longitud: number;
  velocidadKmh: number;
  edadS: number;
}

/**
 * Flujo nuevo (EVA 4): el pasajero pide, el conductor acepta y marca.
 * El pasajero no maneja el viaje; todo lo marca el conductor, con el auto
 * detenido (Ley 21.377). Aceptar si se puede en movimiento: es un toque
 * grande y la solicitud vence sola a los 30 s.
 */
@Injectable()
export class SolicitudesServicio {
  private readonly log = new Logger(SolicitudesServicio.name);

  constructor(
    private readonly avisos: AvisosRepositorio,
    private readonly abordajes: AbordajesRepositorio,
    private readonly jornadas: JornadasServicio,
    private readonly ubicaciones: UbicacionesRepositorio,
  ) {}

  private async posicion(jornadaId: string, ahora: Date): Promise<PosicionAuto | null> {
    const ultima = await this.ubicaciones.ultima(jornadaId);
    if (!ultima) return null;
    const punto = desdeGeoJson(ultima.ubicacion);
    return {
      distanciaRutaM: ultima.distancia_ruta_m,
      latitud: punto.latitud,
      longitud: punto.longitud,
      velocidadKmh: ultima.velocidad_kmh,
      edadS: (ahora.getTime() - ultima.registrada_en.getTime()) / 1000,
    };
  }

  /** Metros en linea recta entre el auto y el punto donde espera el grupo. */
  private distanciaAlGrupo(auto: PosicionAuto | null, aviso: AvisoEsperaDoc): number | null {
    return auto ? Math.round(distanciaMetros(auto, desdeGeoJson(aviso.ubicacion))) : null;
  }

  /** Metros que faltan por el recorrido hasta el grupo (negativo si ya lo paso). */
  private metrosPorLaRuta(auto: PosicionAuto | null, aviso: AvisoEsperaDoc): number | null {
    return auto ? aviso.distancia_ruta_m - auto.distanciaRutaM : null;
  }

  // ---------- Conductor ----------

  /** Todo lo que ve el conductor: solicitudes, grupos que lo esperan y grupos a bordo. */
  async panel(conductorId: string, ahora: Date = new Date()) {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    const auto = await this.posicion(jornada.id, ahora);
    const [aceptados, aBordo] = await Promise.all([
      this.avisos.listarAceptados(jornada.id),
      this.abordajes.listarABordo(jornada.id),
    ]);
    const solicitudes = jornada.sentido_actual_id
      ? await this.avisos.listarSolicitudesPara(
          jornada.id,
          jornada.sentido_actual_id,
          auto?.distanciaRutaM ?? 0,
          ahora,
        )
      : [];
    const reservados = aceptados.reduce((t, a) => t + a.personas, 0);
    const libres = asientosLibres(jornada.asientos_disponibles, reservados);
    const nombres = await this.abordajes.primerosNombres([
      ...solicitudes.map((s) => s.pasajero_id),
      ...aceptados.map((a) => a.pasajero_id),
    ]);
    const nombre = (id: string) => nombres.get(id) ?? 'Pasajero';

    return {
      asientos_disponibles: jornada.asientos_disponibles,
      asientos_libres: libres,
      solicitudes: solicitudes
        // «El primero que venga» solo se ofrece si al auto le caben todos.
        .filter((s) => s.jornada_id === jornada.id || s.personas <= libres)
        .map((s) => ({
          solicitud_id: s.solicitud_id,
          nombre: nombre(s.pasajero_id),
          personas: s.personas,
          para_este_auto: s.jornada_id === jornada.id,
          metros: this.distanciaAlGrupo(auto, s),
          metros_ruta: this.metrosPorLaRuta(auto, s),
          latitud: s.ubicacion.coordinates[1],
          longitud: s.ubicacion.coordinates[0],
          responder_antes: s.responder_antes,
          responder_en_s: segundosParaResponder(s.responder_antes, ahora),
        })),
      te_esperan: aceptados.map((a) => {
        const metros = this.distanciaAlGrupo(auto, a);
        return {
          codigo: a.codigo,
          nombre: nombre(a.pasajero_id),
          personas: a.personas,
          metros,
          metros_ruta: this.metrosPorLaRuta(auto, a),
          latitud: a.ubicacion.coordinates[1],
          longitud: a.ubicacion.coordinates[0],
          puede_marcar: metros !== null && metros <= DISTANCIA_MAXIMA_ABORDAJE_M,
        };
      }),
      a_bordo: aBordo,
    };
  }

  async aceptar(conductorId: string, solicitudId: string, ahora: Date = new Date()) {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    const aceptados = await this.avisos.listarAceptados(jornada.id);
    const aBordo = await this.abordajes.listarABordo(jornada.id);
    const usados = [...aceptados.map((a) => a.codigo ?? 0), ...aBordo.map((g) => g.codigo)];
    const libres = asientosLibres(
      jornada.asientos_disponibles,
      aceptados.reduce((t, a) => t + a.personas, 0),
    );
    const solicitud = (await this.avisos.listarSolicitudesPara(
      jornada.id,
      jornada.sentido_actual_id ?? '',
      0,
      ahora,
    )).find((s) => s.solicitud_id === solicitudId);
    // Solo se acepta lo que este auto ve en su panel: su sentido, vigente y
    // no rechazada por el (aunque alguien conozca el id de otra solicitud).
    if (!solicitud) {
      throw new ConflictException('Esa solicitud ya no está disponible: venció o la tomó otro colectivo');
    }
    if (solicitud.personas > libres) {
      throw new UnprocessableEntityException(
        `No te quedan asientos para ${solicitud.personas} ${solicitud.personas === 1 ? 'persona' : 'personas'}`,
      );
    }

    // Dos intentos: si justo otro grupo tomo el mismo codigo, se usa el siguiente.
    for (let intento = 0; intento < 2; intento += 1) {
      const codigo = siguienteCodigo(usados);
      if (codigo === null) {
        throw new UnprocessableEntityException('Ya llevas el máximo de grupos');
      }
      try {
        const aceptado = await this.avisos.aceptar(solicitudId, jornada.id, codigo, ahora);
        if (!aceptado) {
          throw new ConflictException('Esa solicitud ya no está disponible: venció o la tomó otro colectivo');
        }
        return { codigo, personas: aceptado.personas };
      } catch (error) {
        if ((error as { code?: number }).code !== DUPLICADO) throw error;
        usados.push(codigo);
      }
    }
    throw new ConflictException('No se pudo asignar un código. Intenta de nuevo');
  }

  async rechazar(conductorId: string, solicitudId: string, ahora: Date = new Date()): Promise<void> {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    if (!(await this.avisos.rechazar(solicitudId, jornada.id, ahora))) {
      throw new ConflictException('Esa solicitud ya no está disponible');
    }
  }

  /**
   * Subida, bajada y «No estaba» se marcan con el auto detenido. Subir y
   * «No estaba» exigen ademas estar cerca del punto donde esperaba el grupo:
   * asi nadie marca un viaje que no ocurrio.
   */
  private exigirDetenido(auto: PosicionAuto | null): void {
    if (!auto || auto.edadS > VIGENCIA_POSICION_S) {
      throw new UnprocessableEntityException(
        'Sin señal GPS reciente: no se puede confirmar que el auto esté detenido',
      );
    }
    if (auto.velocidadKmh > VELOCIDAD_DETENIDO_KMH) {
      throw new UnprocessableEntityException('Marca la subida y la bajada con el auto detenido');
    }
  }

  private async grupoCercano(jornada: JornadaFila, codigo: number, ahora: Date) {
    const grupo = await this.avisos.buscarAceptado(jornada.id, codigo);
    if (!grupo) {
      throw new NotFoundException(`No tienes un grupo ${codigo} esperando`);
    }
    const auto = await this.posicion(jornada.id, ahora);
    this.exigirDetenido(auto);
    const metros = this.distanciaAlGrupo(auto, grupo);
    if (metros === null || metros > DISTANCIA_MAXIMA_ABORDAJE_M) {
      throw new UnprocessableEntityException(
        `Todavía estás a ${metros ?? '?'} m del grupo ${codigo}. Márcalo cuando llegues`,
      );
    }
    return { grupo, metros };
  }

  async subio(conductorId: string, codigo: number, ahora: Date = new Date()) {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    const { grupo, metros } = await this.grupoCercano(jornada, codigo, ahora);
    let registrado: { id: string; asientos_disponibles: number } | null;
    try {
      registrado = await this.abordajes.registrarGrupo({
        pasajeroId: grupo.pasajero_id,
        jornadaId: jornada.id,
        distanciaM: metros,
        codigo,
        personas: grupo.personas,
        maximoPorDia: MAXIMO_ABORDAJES_POR_DIA,
      });
    } catch (error) {
      // 23505: el codigo ya va a bordo (doble toque). No se registra dos veces.
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(`El grupo ${codigo} ya está a bordo`);
      }
      throw error;
    }
    if (!registrado) {
      throw new ConflictException('No se pudo registrar la subida. Intenta de nuevo');
    }
    try {
      await this.avisos.cerrarGrupo(jornada.id, codigo, 'a_bordo', ahora);
    } catch (error) {
      // El viaje ya quedo en PostgreSQL; el aviso vence solo a los 20 min.
      this.log.warn(`No se pudo cerrar el aviso del grupo ${codigo}: ${(error as Error).message}`);
    }
    return { codigo, personas: grupo.personas, asientos_disponibles: registrado.asientos_disponibles };
  }

  async noEstaba(conductorId: string, codigo: number, ahora: Date = new Date()): Promise<void> {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    await this.grupoCercano(jornada, codigo, ahora);
    await this.avisos.cerrarGrupo(jornada.id, codigo, 'no_estaba', ahora);
  }

  async bajo(conductorId: string, codigo: number, ahora: Date = new Date()) {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    this.exigirDetenido(await this.posicion(jornada.id, ahora));
    const resultado = await this.abordajes.bajarGrupo(jornada.id, codigo);
    if (!resultado) {
      throw new NotFoundException(`El grupo ${codigo} no va a bordo`);
    }
    return { codigo, asientos_disponibles: resultado.asientos_disponibles };
  }

  // ---------- Pasajero ----------

  /**
   * Lo que la app del pasajero muestra al abrirse: su solicitud, su viaje a
   * bordo o nada. Asi recargar la pagina no pierde el viaje (D-15).
   */
  async actual(pasajeroId: string, ahora: Date = new Date()) {
    const viaje = await this.abordajes.viajeActivo(pasajeroId);
    if (viaje) {
      return {
        estado: viaje.bajado_en ? ('bajado' as const) : ('a_bordo' as const),
        abordaje_id: viaje.abordaje_id,
        patente: viaje.patente,
        sentido_id: viaje.sentido_id,
        codigo: viaje.codigo,
        personas: viaje.personas,
        abordado_en: viaje.abordado_en,
        bajado_en: viaje.bajado_en,
      };
    }

    const aviso = await this.avisos.buscar(pasajeroId);
    if (!aviso || aviso.expira_en.getTime() <= ahora.getTime()) {
      return { estado: 'ninguno' as const };
    }
    const estado = estadoVigente(aviso, ahora);
    // Un aviso cerrado por el pasajero o ya a bordo no se vuelve a mostrar.
    if (aviso.terminado_en !== null && (estado === 'cancelado' || estado === 'a_bordo')) {
      return { estado: 'ninguno' as const };
    }
    return {
      estado,
      solicitud_id: aviso.solicitud_id ?? null,
      jornada_id: aviso.jornada_id ?? null,
      sentido_id: aviso.sentido_id,
      codigo: aviso.codigo ?? null,
      personas: aviso.personas,
      responder_antes: aviso.responder_antes ?? null,
      responder_en_s: estado === 'pendiente' ? segundosParaResponder(aviso.responder_antes, ahora) : null,
      expira_en: aviso.expira_en,
    };
  }
}
