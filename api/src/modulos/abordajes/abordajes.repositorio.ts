import { Injectable } from '@nestjs/common';
import { BaseDatosServicio } from '../../comun/base-datos/base-datos.servicio';

/** Inicio del dia de hoy en hora de Chile, como timestamptz. */
const INICIO_DE_HOY = `(date_trunc('day', now() AT TIME ZONE 'America/Santiago') AT TIME ZONE 'America/Santiago')`;

export interface AbordajePropioFila {
  id: string;
  abordado_en: Date;
  patente: string;
  sentido: string;
  estrellas: number | null;
  /** El pasajero ve los reportes que escribio, con su estado y la respuesta. */
  reporte_tipo: string | null;
  reporte_estado: string | null;
  reporte_respuesta: string | null;
}

@Injectable()
export class AbordajesRepositorio {
  constructor(private readonly baseDatos: BaseDatosServicio) {}

  async contarDeHoy(pasajeroId: string): Promise<number> {
    const filas = await this.baseDatos.consultar<{ total: number }>(
      `SELECT count(*)::int AS total FROM abordajes
       WHERE pasajero_id = $1 AND abordado_en >= ${INICIO_DE_HOY}`,
      [pasajeroId],
    );
    return filas[0]?.total ?? 0;
  }

  // ---------- Flujo nuevo: el conductor marca subida y bajada (EVA 4) ----------

  /**
   * Sube un grupo: registra el abordaje con su codigo y descuenta sus
   * asientos, en la misma transaccion. Vuelve a comprobar que la jornada
   * siga abierta y que no se pase el tope diario; si no se cumple, no hace
   * nada y devuelve null. El sentido sale de la jornada, no del cliente. Un
   * codigo repetido dentro del auto lo rechaza el indice unico
   * abordajes_codigo_unico_a_bordo (doble toque del conductor).
   *
   * Hallazgo V-04 (EVA 3): con varias subidas simultaneas del mismo
   * pasajero, cada INSERT contaba los viajes antes de que los otros se
   * guardaran y el tope se superaba. Cada pasajero toma un candado
   * (advisory lock) dentro de la transaccion: sus subidas se procesan de a
   * una y el conteo ve siempre las anteriores. Pasajeros distintos no se
   * bloquean entre si.
   */
  async registrarGrupo(datos: {
    pasajeroId: string;
    jornadaId: string;
    distanciaM: number;
    codigo: number;
    personas: number;
    maximoPorDia: number;
  }): Promise<{ id: string; asientos_disponibles: number } | null> {
    return this.baseDatos.enTransaccion(async (consultar) => {
      await consultar(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        datos.pasajeroId,
      ]);
      const filas = await consultar<{ id: string }>(
        `INSERT INTO abordajes (pasajero_id, jornada_id, sentido_id, distancia_al_vehiculo_m, codigo, personas)
         SELECT $1, j.id, j.sentido_actual_id, $3, $4, $5
         FROM jornadas j
         WHERE j.id = $2
           AND j.finalizada_en IS NULL
           AND j.sentido_actual_id IS NOT NULL
           AND (SELECT count(*) FROM abordajes a
                WHERE a.pasajero_id = $1 AND a.abordado_en >= ${INICIO_DE_HOY}) < $6
         RETURNING id`,
        [datos.pasajeroId, datos.jornadaId, datos.distanciaM, datos.codigo, datos.personas, datos.maximoPorDia],
      );
      const creado = filas[0];
      if (!creado) return null;
      const jornada = await consultar<{ asientos_disponibles: number }>(
        `UPDATE jornadas SET asientos_disponibles = GREATEST(asientos_disponibles - $2, 0)
         WHERE id = $1 RETURNING asientos_disponibles`,
        [datos.jornadaId, datos.personas],
      );
      return { id: creado.id, asientos_disponibles: jornada[0]?.asientos_disponibles ?? 0 };
    });
  }

  /** Grupos que van en el auto, con el primer nombre de quien pidio (lo que ve el conductor). */
  listarABordo(jornadaId: string): Promise<{ codigo: number; personas: number; nombre: string }[]> {
    return this.baseDatos.consultar(
      `SELECT a.codigo, a.personas, split_part(u.nombre_completo, ' ', 1) AS nombre
       FROM abordajes a
       JOIN usuarios u ON u.id = a.pasajero_id
       WHERE a.jornada_id = $1 AND a.codigo IS NOT NULL AND a.bajado_en IS NULL
       ORDER BY a.codigo`,
      [jornadaId],
    );
  }

  /**
   * Baja un grupo: marca la hora y devuelve sus asientos, sin pasar la
   * capacidad del auto. Devuelve null si ese codigo no va a bordo.
   */
  async bajarGrupo(
    jornadaId: string,
    codigo: number,
  ): Promise<{ asientos_disponibles: number } | null> {
    return this.baseDatos.enTransaccion(async (consultar) => {
      const bajados = await consultar<{ personas: number }>(
        `UPDATE abordajes SET bajado_en = now()
         WHERE jornada_id = $1 AND codigo = $2 AND bajado_en IS NULL
         RETURNING personas`,
        [jornadaId, codigo],
      );
      const grupo = bajados[0];
      if (!grupo) return null;
      const jornada = await consultar<{ asientos_disponibles: number }>(
        `UPDATE jornadas j SET asientos_disponibles = LEAST(j.asientos_disponibles + $2, v.capacidad)
         FROM vehiculos v
         WHERE j.id = $1 AND v.id = j.vehiculo_id AND j.finalizada_en IS NULL
         RETURNING j.asientos_disponibles`,
        [jornadaId, grupo.personas],
      );
      return { asientos_disponibles: jornada[0]?.asientos_disponibles ?? 0 };
    });
  }

  /** Primeros nombres de varios pasajeros: el conductor ve «Camila», nunca el apellido ni el correo. */
  async primerosNombres(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const filas = await this.baseDatos.consultar<{ id: string; nombre: string }>(
      `SELECT id, split_part(nombre_completo, ' ', 1) AS nombre FROM usuarios WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    return new Map(filas.map((f) => [f.id, f.nombre]));
  }

  /**
   * El viaje activo del pasajero: un grupo a bordo de un auto en servicio, o
   * uno que bajo hace menos de 15 minutos y aun no califica.
   */
  async viajeActivo(pasajeroId: string): Promise<{
    abordaje_id: string;
    patente: string;
    sentido_id: string;
    codigo: number;
    personas: number;
    abordado_en: Date;
    bajado_en: Date | null;
  } | null> {
    const filas = await this.baseDatos.consultar<{
      abordaje_id: string;
      patente: string;
      sentido_id: string;
      codigo: number;
      personas: number;
      abordado_en: Date;
      bajado_en: Date | null;
    }>(
      `SELECT a.id AS abordaje_id, v.patente, a.sentido_id, a.codigo, a.personas, a.abordado_en, a.bajado_en
       FROM abordajes a
       JOIN jornadas j  ON j.id = a.jornada_id
       JOIN vehiculos v ON v.id = j.vehiculo_id
       LEFT JOIN calificaciones c ON c.abordaje_id = a.id
       WHERE a.pasajero_id = $1
         AND a.codigo IS NOT NULL
         AND a.abordado_en > now() - interval '4 hours'
         AND ((a.bajado_en IS NULL AND j.finalizada_en IS NULL)
              OR (a.bajado_en > now() - interval '15 minutes' AND c.abordaje_id IS NULL))
       ORDER BY a.abordado_en DESC
       LIMIT 1`,
      [pasajeroId],
    );
    return filas[0] ?? null;
  }

  /** Viajes propios, para calificar. La consulta filtra por el pasajero de la sesion. */
  listarDePasajero(pasajeroId: string): Promise<AbordajePropioFila[]> {
    return this.baseDatos.consultar<AbordajePropioFila>(
      `SELECT a.id, a.abordado_en, v.patente, s.sentido, c.estrellas,
              r.tipo AS reporte_tipo, r.estado AS reporte_estado, r.respuesta AS reporte_respuesta
       FROM abordajes a
       JOIN jornadas j  ON j.id = a.jornada_id
       JOIN vehiculos v ON v.id = j.vehiculo_id
       JOIN sentidos s  ON s.id = a.sentido_id
       LEFT JOIN calificaciones c ON c.abordaje_id = a.id
       LEFT JOIN reportes r       ON r.abordaje_id = a.id
       WHERE a.pasajero_id = $1
       ORDER BY a.abordado_en DESC
       LIMIT 20`,
      [pasajeroId],
    );
  }
}
