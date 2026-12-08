import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { aGeoJson, type Coordenada, numeroTramo } from '../../comun/geo';
import { JornadasRepositorio } from '../jornadas/jornadas.repositorio';
import { JornadasServicio } from '../jornadas/jornadas.servicio';
import { UbicacionesRepositorio } from '../jornadas/ubicaciones.repositorio';
import {
  MAXIMO_DISTANCIA_AL_RECORRIDO_M,
  RutasServicio,
} from '../trazados/rutas.servicio';
import { TrazadosRepositorio } from '../trazados/trazados.repositorio';
import { ConsentimientosServicio } from '../usuarios/consentimientos.servicio';
import { AbordajesRepositorio } from './abordajes.repositorio';
import { AvisosRepositorio } from './avisos.repositorio';
import { DemandaRepositorio } from './demanda.repositorio';
import { DURACION_AVISO_MS, motivoPorTopeDiario } from './reglas-abordaje';
import {
  asientosLibres,
  estadoVigente,
  motivoParaRechazarSolicitud,
  RESPUESTA_MAXIMA_MS,
  yaPaso,
} from './reglas-solicitud';

export interface ResultadoAviso {
  numero_tramo: number;
  personas: number;
  expira_en: Date;
  /** true si se reactivo un aviso de los ultimos 20 min (no suma demanda otra vez). */
  reactivado: boolean;
  /** Flujo nuevo: la solicitud queda pendiente hasta que un conductor acepte. */
  solicitud_id: string;
  jornada_id: string | null;
  estado: 'pendiente';
  responder_antes: Date;
  /** Segundos para que el conductor responda, segun el reloj del servidor. */
  responder_en_s: number;
}

@Injectable()
export class AvisosServicio {
  constructor(
    private readonly avisos: AvisosRepositorio,
    private readonly demanda: DemandaRepositorio,
    private readonly rutas: RutasServicio,
    private readonly trazados: TrazadosRepositorio,
    private readonly consentimientos: ConsentimientosServicio,
    private readonly jornadas: JornadasServicio,
    private readonly ubicaciones: UbicacionesRepositorio,
    private readonly jornadasRepo: JornadasRepositorio,
    private readonly abordajes: AbordajesRepositorio,
  ) {}

  /**
   * Flujo nuevo: el pedido a un auto en particular solo se acepta si ese auto
   * esta en servicio en el mismo sentido, con señal, todavia no pasa por
   * donde esta el pasajero y le quedan asientos para todo el grupo.
   */
  private async validarColectivo(
    jornadaId: string,
    sentidoId: string,
    distanciaPasajeroM: number,
    personas: number,
    ahora: Date,
  ): Promise<void> {
    const jornada = await this.jornadasRepo.buscarAbierta(jornadaId);
    if (!jornada || jornada.sentido_actual_id !== sentidoId) {
      throw new NotFoundException('Ese colectivo ya no está en servicio en este sentido');
    }
    const ultima = await this.ubicaciones.ultima(jornada.id);
    const motivo = motivoParaRechazarSolicitud({
      personas,
      asientosLibres: asientosLibres(
        jornada.asientos_disponibles,
        await this.avisos.personasAceptadas(jornada.id),
      ),
      edadSenalS: ultima ? (ahora.getTime() - ultima.registrada_en.getTime()) / 1000 : null,
      yaPaso: ultima ? yaPaso(ultima.distancia_ruta_m, distanciaPasajeroM) : false,
    });
    if (motivo) {
      throw new UnprocessableEntityException(motivo);
    }
  }

  /**
   * "Estoy esperando". Escribe en las DOS bases en la misma peticion
   * (LEEME, regla 7): el aviso en MongoDB y el contador en PostgreSQL.
   * No hay transaccion entre dos motores distintos, por eso si falla
   * PostgreSQL se deshace el aviso a mano (compensacion) y no quedan
   * datos a medias.
   */
  async avisar(
    pasajeroId: string,
    datos: {
      sentidoId: string;
      coordenada: Coordenada;
      personas: number;
      /** Flujo nuevo: el auto elegido, o null/ausente para «el primero que venga». */
      jornadaId?: string | null;
    },
    ahora: Date = new Date(),
  ): Promise<ResultadoAviso> {
    await this.consentimientos.exigirGeolocalizacion(pasajeroId);
    // Regla 9: con el tope del dia cumplido no se pide un colectivo que
    // despues el conductor no podria registrar (lo vuelve a revisar la base).
    const tope = motivoPorTopeDiario(await this.abordajes.contarDeHoy(pasajeroId));
    if (tope) throw new UnprocessableEntityException(tope);
    if (!(await this.trazados.buscarSentido(datos.sentidoId))) {
      throw new NotFoundException('Sentido no encontrado');
    }

    const proyeccion = await this.rutas.proyectar(
      datos.sentidoId,
      datos.coordenada,
    );
    if (
      !proyeccion ||
      proyeccion.distanciaAlRecorridoM > MAXIMO_DISTANCIA_AL_RECORRIDO_M
    ) {
      throw new UnprocessableEntityException(
        'Debes estar sobre el recorrido para avisar que esperas',
      );
    }
    const tramo = numeroTramo(proyeccion.distanciaRutaM);

    const existente = await this.avisos.buscar(pasajeroId);
    const vigente = existente && existente.expira_en.getTime() > ahora.getTime();
    if (
      vigente &&
      existente.terminado_en === null &&
      estadoVigente(existente, ahora) === 'aceptado'
    ) {
      throw new ConflictException(
        'Ya tienes un colectivo en camino. Cancélalo antes de pedir otro',
      );
    }
    const jornadaId = datos.jornadaId ?? null;
    if (jornadaId) {
      await this.validarColectivo(jornadaId, datos.sentidoId, proyeccion.distanciaRutaM, datos.personas, ahora);
    }

    const solicitud = {
      solicitud_id: randomUUID(),
      jornada_id: jornadaId,
      estado: 'pendiente' as const,
      responder_antes: new Date(ahora.getTime() + RESPUESTA_MAXIMA_MS),
      rechazado_por: [],
      codigo: null,
      aceptado_en: null,
    };
    const cambios = {
      sentido_id: datos.sentidoId,
      ubicacion: aGeoJson(datos.coordenada),
      distancia_ruta_m: proyeccion.distanciaRutaM,
      personas: datos.personas,
      ...solicitud,
    };
    const respuesta = {
      numero_tramo: tramo,
      personas: datos.personas,
      solicitud_id: solicitud.solicitud_id,
      jornada_id: jornadaId,
      estado: solicitud.estado,
      responder_antes: solicitud.responder_antes,
      responder_en_s: RESPUESTA_MAXIMA_MS / 1000,
    };

    if (vigente) {
      await this.avisos.reactivar(pasajeroId, cambios);
      return { ...respuesta, expira_en: existente.expira_en, reactivado: true };
    }
    if (existente) {
      // Vencido pero aun no borrado por MongoDB (el TTL corre cada ~60 s).
      await this.avisos.eliminar(pasajeroId);
    }

    const expiraEn = new Date(ahora.getTime() + DURACION_AVISO_MS);
    const creado = await this.avisos.crear({
      pasajero_id: pasajeroId,
      ...cambios,
      creado_en: ahora,
      expira_en: expiraEn,
      terminado_en: null,
    });
    if (!creado) {
      throw new ConflictException('Ya tienes un aviso activo');
    }

    try {
      await this.demanda.sumarAviso({
        sentidoId: datos.sentidoId,
        numeroTramo: tramo,
        personas: datos.personas,
      });
    } catch (error) {
      await this.avisos.eliminar(pasajeroId);
      throw error;
    }

    return { ...respuesta, expira_en: expiraEn, reactivado: false };
  }

  async cancelar(pasajeroId: string, ahora: Date = new Date()): Promise<void> {
    if (!(await this.avisos.terminar(pasajeroId, ahora))) {
      throw new NotFoundException('No tienes un aviso activo');
    }
  }

  /** Para el conductor: cuanta gente espera mas adelante en su sentido. */
  async listarAdelante(conductorId: string, ahora: Date = new Date()) {
    const jornada = await this.jornadas.exigirAbierta(conductorId);
    if (!jornada.sentido_actual_id) {
      return [];
    }
    const ultima = await this.ubicaciones.ultima(jornada.id);
    const desde = ultima?.distancia_ruta_m ?? 0;
    const avisos = await this.avisos.listarAdelante(
      jornada.sentido_actual_id,
      desde,
      ahora,
    );
    return avisos.map((a) => ({
      metros_adelante: a.distancia_ruta_m - desde,
      numero_tramo: numeroTramo(a.distancia_ruta_m),
      personas: a.personas,
    }));
  }
}
