import { Injectable } from '@nestjs/common';
import { BaseDatosServicio } from '../../comun/base-datos/base-datos.servicio';
import type { Coordenada } from '../../comun/geo';
import { COLUMNAS, type LineaFila } from '../catalogo/catalogo.repositorio';

/** Una linea y sentido que sirve: donde subir, donde bajar y cuanto se camina. */
export interface CandidataFila extends LineaFila {
  sentido: 'ida' | 'vuelta';
  subida_latitud: number;
  subida_longitud: number;
  subida_distancia_m: number;
  caminar_subida_m: number;
  bajada_latitud: number;
  bajada_longitud: number;
  bajada_distancia_m: number;
  caminar_bajada_m: number;
}

export interface TrazadoEnAppFila {
  linea_catalogo_id: number;
  trazado_id: string;
  codigo: string;
  sentido: 'ida' | 'vuelta';
  sentido_id: string;
}

/** Distancia en metros entre un punto del catalogo y ($a, $b), aproximacion plana precisa a esta escala. */
const distanciaA = (lat: string, lon: string) =>
  `sqrt(power((p.latitud::float8 - ${lat}) * 111320, 2) + power((p.longitud::float8 - ${lon}) * 111320 * cos(radians(${lat})), 2))`;

/**
 * «Cómo llegar» sobre el catalogo oficial (110.897 puntos con distancia
 * acumulada). Solo lee: la cuenta de la API no puede escribir el catalogo.
 */
@Injectable()
export class ComoLlegarRepositorio {
  constructor(private readonly baseDatos: BaseDatosServicio) {}

  /**
   * Para cada linea y sentido, el punto mas cercano al origen y el mas
   * cercano al destino, los dos a menos de radioM, con la bajada DESPUES de
   * la subida en el mismo sentido. Primero filtra por un cuadrado (usa el
   * indice catalogo_puntos_ubicacion) y solo con esos puntos mide.
   */
  candidatas(origen: Coordenada, destino: Coordenada, radioM: number): Promise<CandidataFila[]> {
    const dLat = radioM / 111_320;
    const dLonOrigen = radioM / (111_320 * Math.cos((origen.latitud * Math.PI) / 180));
    const dLonDestino = radioM / (111_320 * Math.cos((destino.latitud * Math.PI) / 180));
    return this.baseDatos.consultar<CandidataFila>(
      `WITH subida AS (
         SELECT DISTINCT ON (p.linea_id, p.sentido) p.linea_id, p.sentido,
                p.latitud::float8 AS latitud, p.longitud::float8 AS longitud,
                p.distancia_acumulada_m AS distancia, ${distanciaA('$1', '$2')} AS caminar
         FROM catalogo_puntos p
         WHERE p.latitud BETWEEN $1 - $6 AND $1 + $6 AND p.longitud BETWEEN $2 - $7 AND $2 + $7
         ORDER BY p.linea_id, p.sentido, caminar
       ), bajada AS (
         SELECT DISTINCT ON (p.linea_id, p.sentido) p.linea_id, p.sentido,
                p.latitud::float8 AS latitud, p.longitud::float8 AS longitud,
                p.distancia_acumulada_m AS distancia, ${distanciaA('$3', '$4')} AS caminar
         FROM catalogo_puntos p
         WHERE p.latitud BETWEEN $3 - $6 AND $3 + $6 AND p.longitud BETWEEN $4 - $8 AND $4 + $8
         ORDER BY p.linea_id, p.sentido, caminar
       )
       SELECT ${COLUMNAS}, s.sentido,
              s.latitud AS subida_latitud, s.longitud AS subida_longitud, s.distancia AS subida_distancia_m,
              round(s.caminar)::int AS caminar_subida_m,
              b.latitud AS bajada_latitud, b.longitud AS bajada_longitud, b.distancia AS bajada_distancia_m,
              round(b.caminar)::int AS caminar_bajada_m
       FROM subida s
       JOIN bajada b ON b.linea_id = s.linea_id AND b.sentido = s.sentido
       JOIN catalogo_lineas l ON l.id = s.linea_id
       WHERE s.caminar <= $5 AND b.caminar <= $5 AND b.distancia > s.distancia
       ORDER BY (s.caminar + b.caminar) / 75.0 + (b.distancia - s.distancia) / 416.0
       LIMIT 60`,
      [origen.latitud, origen.longitud, destino.latitud, destino.longitud, radioM, dLat, dLonOrigen, dLonDestino],
    );
  }

  /** El tramo que se recorre en colectivo, para dibujarlo: puntos entre la subida y la bajada. */
  tramo(lineaId: number, sentido: string, desdeM: number, hastaM: number): Promise<Coordenada[]> {
    return this.baseDatos.consultar<Coordenada>(
      `SELECT latitud::float8 AS latitud, longitud::float8 AS longitud
       FROM catalogo_puntos
       WHERE linea_id = $1 AND sentido = $2 AND distancia_acumulada_m BETWEEN $3 AND $4
       ORDER BY orden`,
      [lineaId, sentido, desdeM, hastaM],
    );
  }

  /** Trazados de la app que salieron de estas lineas del catalogo: esas lineas tienen autos en vivo. */
  enApp(lineaIds: number[]): Promise<TrazadoEnAppFila[]> {
    if (lineaIds.length === 0) return Promise.resolve([]);
    return this.baseDatos.consultar<TrazadoEnAppFila>(
      `SELECT t.linea_catalogo_id, t.id AS trazado_id, t.codigo, s.sentido, s.id AS sentido_id
       FROM trazados t JOIN sentidos s ON s.trazado_id = t.id
       WHERE t.activo AND t.linea_catalogo_id = ANY($1::int[])`,
      [lineaIds],
    );
  }

  /**
   * Terminales de las lineas del catalogo que calzan con el texto, con su
   * punto real: el primer punto de la ida es el origen y el ultimo, el destino.
   * Sirve aunque el buscador de OpenStreetMap no responda.
   */
  /**
   * Textos para el vocabulario del corrector (Parte 20): las calles por donde
   * pasan los recorridos, las comunas y los terminales del catalogo del MTT.
   * Son unas decenas de miles de filas cortas; se leen una vez y se guardan.
   */
  async textosVocabulario(): Promise<string[]> {
    const filas = await this.baseDatos.consultar<{ texto: string }>(
      `SELECT DISTINCT calle || ' ' || comuna AS texto FROM catalogo_calles
       UNION
       SELECT DISTINCT coalesce(lugar_origen, '') || ' ' || origen || ' ' || comuna_origen FROM catalogo_lineas
       UNION
       SELECT DISTINCT coalesce(lugar_destino, '') || ' ' || destino || ' ' || comuna_destino FROM catalogo_lineas`,
    );
    return filas.map((f) => f.texto);
  }

  terminales(patrones: string[]): Promise<{ nombre: string; comuna: string; latitud: number; longitud: number }[]> {
    if (patrones.length === 0) return Promise.resolve([]);
    const condicion = (columna: string) =>
      patrones.map((_, i) => `texto_busqueda(${columna}) LIKE $${i + 1}`).join(' AND ');
    return this.baseDatos.consultar(
      `WITH extremos AS (
         SELECT linea_id, min(orden) AS primero, max(orden) AS ultimo
         FROM catalogo_puntos WHERE sentido = 'ida' GROUP BY linea_id
       ), lugares AS (
         SELECT coalesce(l.lugar_origen, l.origen) AS nombre, l.comuna_origen AS comuna,
                p.latitud::float8 AS latitud, p.longitud::float8 AS longitud
         FROM catalogo_lineas l
         JOIN extremos e ON e.linea_id = l.id
         JOIN catalogo_puntos p ON p.linea_id = l.id AND p.sentido = 'ida' AND p.orden = e.primero
         WHERE ${condicion("coalesce(l.lugar_origen, '') || ' ' || l.origen || ' ' || l.comuna_origen")}
         UNION ALL
         SELECT coalesce(l.lugar_destino, l.destino), l.comuna_destino,
                p.latitud::float8, p.longitud::float8
         FROM catalogo_lineas l
         JOIN extremos e ON e.linea_id = l.id
         JOIN catalogo_puntos p ON p.linea_id = l.id AND p.sentido = 'ida' AND p.orden = e.ultimo
         WHERE ${condicion("coalesce(l.lugar_destino, '') || ' ' || l.destino || ' ' || l.comuna_destino")}
       )
       SELECT DISTINCT ON (nombre, comuna) nombre, comuna, latitud, longitud
       FROM lugares ORDER BY nombre, comuna
       LIMIT 5`,
      patrones,
    );
  }
}
