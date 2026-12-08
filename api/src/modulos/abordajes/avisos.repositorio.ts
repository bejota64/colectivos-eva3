import { Injectable } from '@nestjs/common';
import {
  type AvisoEsperaDoc,
  DUPLICADO_MONGO,
  MongoServicio,
} from '../../comun/mongo/mongo.servicio';

export interface AvisoAdelante {
  distancia_ruta_m: number;
  personas: number;
}

/** Avisos "estoy esperando" en MongoDB. Caducan solos (indice TTL en expira_en). */
@Injectable()
export class AvisosRepositorio {
  constructor(private readonly mongo: MongoServicio) {}

  private get coleccion() {
    return this.mongo.coleccion<AvisoEsperaDoc>('avisos_espera');
  }

  buscar(pasajeroId: string): Promise<AvisoEsperaDoc | null> {
    return this.coleccion.findOne(
      { pasajero_id: pasajeroId },
      { projection: { _id: 0 } },
    );
  }

  /** Devuelve false si el pasajero ya tenia un aviso (indice unico de pasajero_id). */
  async crear(aviso: AvisoEsperaDoc): Promise<boolean> {
    try {
      await this.coleccion.insertOne({ ...aviso });
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === DUPLICADO_MONGO) {
        return false;
      }
      throw error;
    }
  }

  /** Reactiva el mismo documento: la demanda no se vuelve a sumar. */
  async reactivar(
    pasajeroId: string,
    cambios: Pick<
      AvisoEsperaDoc,
      'sentido_id' | 'ubicacion' | 'distancia_ruta_m' | 'personas'
    > &
      Partial<AvisoEsperaDoc>,
  ): Promise<void> {
    await this.coleccion.updateOne(
      { pasajero_id: pasajeroId },
      { $set: { ...cambios, terminado_en: null } },
    );
  }

  async eliminar(pasajeroId: string): Promise<void> {
    await this.coleccion.deleteOne({ pasajero_id: pasajeroId });
  }

  /** Marca el aviso como terminado (cancelado o abordado). false si no habia uno activo. */
  async terminar(
    pasajeroId: string,
    ahora: Date,
    estado: 'cancelado' | 'a_bordo' = 'cancelado',
  ): Promise<boolean> {
    const resultado = await this.coleccion.updateOne(
      { pasajero_id: pasajeroId, terminado_en: null, expira_en: { $gt: ahora } },
      { $set: { terminado_en: ahora, estado } },
    );
    return resultado.matchedCount === 1;
  }

  // ---------- Flujo nuevo: solicitudes y grupos (EVA 4) ----------

  /** Personas de los grupos aceptados por un auto que aun no suben: sus asientos estan apartados. */
  async personasAceptadas(jornadaId: string): Promise<number> {
    const grupos = await this.listarAceptados(jornadaId);
    return grupos.reduce((total, g) => total + g.personas, 0);
  }

  /** Grupos que el conductor acepto y lo estan esperando («Te esperan»). */
  listarAceptados(jornadaId: string): Promise<AvisoEsperaDoc[]> {
    return this.coleccion
      .find(
        { jornada_id: jornadaId, estado: 'aceptado', terminado_en: null },
        { projection: { _id: 0 } },
      )
      .sort({ codigo: 1 })
      .limit(20)
      .toArray();
  }

  /**
   * Solicitudes que este auto puede responder: las dirigidas a el y las de
   * «el primero que venga» de su sentido que esten mas adelante y que no
   * haya rechazado ya. Las vencidas no aparecen.
   */
  listarSolicitudesPara(
    jornadaId: string,
    sentidoId: string,
    desdeM: number,
    ahora: Date,
  ): Promise<AvisoEsperaDoc[]> {
    return this.coleccion
      .find(
        {
          estado: 'pendiente',
          terminado_en: null,
          responder_antes: { $gt: ahora },
          $or: [
            { jornada_id: jornadaId },
            {
              jornada_id: null,
              sentido_id: sentidoId,
              rechazado_por: { $ne: jornadaId },
              distancia_ruta_m: { $gte: desdeM },
            },
          ],
        },
        { projection: { _id: 0 } },
      )
      .sort({ responder_antes: 1 })
      .limit(10)
      .toArray();
  }

  /**
   * Acepta la solicitud si sigue pendiente y dentro del plazo. Es una sola
   * operacion atomica: si dos autos aceptan «el primero que venga» al mismo
   * tiempo, gana uno y el otro recibe null. Un codigo repetido en el mismo
   * auto lo rechaza el indice unico (error 11000).
   */
  aceptar(
    solicitudId: string,
    jornadaId: string,
    codigo: number,
    ahora: Date,
  ): Promise<AvisoEsperaDoc | null> {
    return this.coleccion.findOneAndUpdate(
      {
        solicitud_id: solicitudId,
        estado: 'pendiente',
        terminado_en: null,
        responder_antes: { $gt: ahora },
        $or: [{ jornada_id: jornadaId }, { jornada_id: null, rechazado_por: { $ne: jornadaId } }],
      },
      { $set: { estado: 'aceptado', jornada_id: jornadaId, codigo, aceptado_en: ahora } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
  }

  /**
   * «No puedo». Si la solicitud era para este auto, queda rechazada y el
   * pasajero vuelve a la lista; si era para el primero que venga, solo deja
   * de mostrarsele a este auto. Devuelve false si ya no estaba pendiente.
   */
  async rechazar(solicitudId: string, jornadaId: string, ahora: Date): Promise<boolean> {
    const filtro = { solicitud_id: solicitudId, estado: 'pendiente' as const, terminado_en: null, responder_antes: { $gt: ahora } };
    const propia = await this.coleccion.updateOne(
      { ...filtro, jornada_id: jornadaId },
      { $set: { estado: 'rechazado' } },
    );
    if (propia.matchedCount === 1) return true;
    const abierta = await this.coleccion.updateOne(
      { ...filtro, jornada_id: null },
      { $addToSet: { rechazado_por: jornadaId } },
    );
    return abierta.matchedCount === 1;
  }

  buscarAceptado(jornadaId: string, codigo: number): Promise<AvisoEsperaDoc | null> {
    return this.coleccion.findOne(
      { jornada_id: jornadaId, codigo, estado: 'aceptado', terminado_en: null },
      { projection: { _id: 0 } },
    );
  }

  /** Cierra un grupo aceptado: subio (a_bordo) o no aparecio (no_estaba). */
  async cerrarGrupo(
    jornadaId: string,
    codigo: number,
    estado: 'a_bordo' | 'no_estaba',
    ahora: Date,
  ): Promise<boolean> {
    const resultado = await this.coleccion.updateOne(
      { jornada_id: jornadaId, codigo, estado: 'aceptado', terminado_en: null },
      { $set: { estado, terminado_en: ahora } },
    );
    return resultado.matchedCount === 1;
  }

  /**
   * Avisos activos mas adelante en el recorrido. Solo distancia y personas:
   * el conductor sabe DONDE hay gente, nunca QUIEN es.
   */
  listarAdelante(
    sentidoId: string,
    desdeM: number,
    ahora: Date,
  ): Promise<AvisoAdelante[]> {
    return this.coleccion
      .find(
        {
          sentido_id: sentidoId,
          terminado_en: null,
          expira_en: { $gt: ahora },
          distancia_ruta_m: { $gte: desdeM },
        },
        { projection: { _id: 0, distancia_ruta_m: 1, personas: 1 } },
      )
      .sort({ distancia_ruta_m: 1 })
      .limit(50)
      .toArray() as Promise<AvisoAdelante[]>;
  }

  /**
   * Avisos activos de varios sentidos, para el representante. Igual que el
   * conductor: donde y cuantos, nunca quien ni sus coordenadas.
   */
  listarActivosDeSentidos(
    sentidoIds: string[],
    ahora: Date,
  ): Promise<{ sentido_id: string; distancia_ruta_m: number; personas: number }[]> {
    return this.coleccion
      .find(
        { sentido_id: { $in: sentidoIds }, terminado_en: null, expira_en: { $gt: ahora } },
        { projection: { _id: 0, sentido_id: 1, distancia_ruta_m: 1, personas: 1 } },
      )
      .sort({ sentido_id: 1, distancia_ruta_m: 1 })
      .limit(200)
      .toArray() as Promise<{ sentido_id: string; distancia_ruta_m: number; personas: number }[]>;
  }
}
