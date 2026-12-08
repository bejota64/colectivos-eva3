import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurarAplicacion } from '../src/configurar-aplicacion';
import { type ConexionesAdmin, conectarComoAdmin } from './datos/admin';

/**
 * Flujo nuevo (EVA 4): el pasajero pide un colectivo, el conductor acepta y
 * marca la subida, la bajada o «No estaba» con el codigo del grupo.
 * Usa la jornada abierta 302 (conductor1, ZZZZ01, sentido ida). Los «it»
 * van en orden y dependen del anterior; al final la base queda como estaba.
 */

const CLAVE = 'Clave.Prueba.2026';
const SENTIDO_IDA = '00000000-0000-4000-8000-000000000101';
const JORNADA = '00000000-0000-4000-8000-000000000302';
const PASAJEROS = [
  '00000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000022',
  '00000000-0000-4000-8000-000000000023',
];

// El auto queda en el punto 2 del recorrido de ida (483 m). Los pasajeros
// esperan unos 100 m mas adelante, en el mismo recorrido.
const AUTO = { latitud: -33.6062, longitud: -70.5764 };
const AUTO_MOVIDO = { latitud: -33.60584, longitud: -70.57647 };
const ESPERA = { latitud: -33.60532, longitud: -70.57656 };
const ESPERA_LEJOS = { latitud: -33.6018, longitud: -70.5772 };

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Panel {
  asientos_disponibles: number;
  asientos_libres: number;
  solicitudes: { solicitud_id: string; nombre: string; personas: number; para_este_auto: boolean; metros: number }[];
  te_esperan: { codigo: number; nombre: string; personas: number; metros: number; puede_marcar: boolean }[];
  a_bordo: { codigo: number; personas: number; nombre: string }[];
}

describe('Flujo nuevo: pedir colectivo, aceptar, subir, bajar y «No estaba»', () => {
  let app: INestApplication;
  let servidor: Parameters<typeof request>[0];
  let admin: ConexionesAdmin;
  const tokens: Record<string, string> = {};
  let asientosOriginales = 0;
  let solicitudCamila = '';
  let solicitudDiego = '';

  const conToken = (quien: string) => ({ Authorization: `Bearer ${tokens[quien]}` });
  const panel = async () =>
    (await request(servidor).get('/api/jornadas/actual/pasajeros').set(conToken('conductor')).expect(200)).body as Panel;
  const actual = async (quien: string) =>
    (await request(servidor).get('/api/avisos-espera/actual').set(conToken(quien)).expect(200)).body as Record<string, unknown>;
  const posicion = (punto: { latitud: number; longitud: number }) =>
    request(servidor).post('/api/tiempo-real/posiciones').set(conToken('conductor')).send(punto);
  /** Dos posiciones iguales con mas de 1 s entre ellas: la API calcula 0 km/h. */
  const detener = async () => {
    await posicion(AUTO).expect(201);
    await esperar(1100);
    await posicion(AUTO).expect(201);
  };
  const pedir = (quien: string, personas: number, jornada?: string) =>
    request(servidor)
      .post('/api/avisos-espera')
      .set(conToken(quien))
      .send({ sentido_id: SENTIDO_IDA, ...ESPERA, personas, ...(jornada ? { jornada_id: jornada } : {}) });

  const limpiar = async () => {
    await admin.mongo.collection('avisos_espera').deleteMany({ pasajero_id: { $in: PASAJEROS } });
    await admin.mongo.collection('ubicaciones_vehiculos').deleteMany({ jornada_id: JORNADA });
    await admin.pg.query(`DELETE FROM abordajes WHERE jornada_id = $1 AND codigo IS NOT NULL`, [JORNADA]);
  };

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication<NestExpressApplication>();
    configurarAplicacion(app as NestExpressApplication);
    await app.init();
    servidor = app.getHttpServer() as Parameters<typeof request>[0];
    admin = await conectarComoAdmin(app);
    for (const [quien, correo] of [
      ['conductor', 'conductor1@colectivos.ejemplo.cl'],
      ['camila', 'pasajero1@colectivos.ejemplo.cl'],
      ['diego', 'pasajero2@colectivos.ejemplo.cl'],
      ['ana', 'pasajero3@colectivos.ejemplo.cl'],
    ]) {
      const r = await request(servidor)
        .post('/api/autenticacion/inicio-sesion')
        .send({ correo_electronico: correo, contrasena: CLAVE });
      tokens[quien] = (r.body as { token_acceso: string }).token_acceso;
    }
    await limpiar();
    const { rows } = await admin.pg.query<{ asientos_disponibles: number }>(
      `SELECT asientos_disponibles FROM jornadas WHERE id = $1`,
      [JORNADA],
    );
    asientosOriginales = rows[0]?.asientos_disponibles ?? 4;
    await admin.pg.query(`UPDATE jornadas SET asientos_disponibles = 3 WHERE id = $1`, [JORNADA]);
    await detener();
  });

  afterAll(async () => {
    await limpiar();
    await admin.pg.query(`UPDATE jornadas SET asientos_disponibles = $2 WHERE id = $1`, [JORNADA, asientosOriginales]);
    await admin.cerrar();
    await app.close();
  });

  it('sin pedir nada, la app del pasajero no muestra viaje', async () => {
    expect(await actual('camila')).toEqual({ estado: 'ninguno' });
  });

  it('el pasajero pide un colectivo en particular: queda pendiente 30 s', async () => {
    const r = await pedir('camila', 2, JORNADA).expect(201);
    const cuerpo = r.body as { estado: string; jornada_id: string; solicitud_id: string; responder_antes: string };
    expect(cuerpo).toMatchObject({ estado: 'pendiente', jornada_id: JORNADA, responder_en_s: 30 });
    const plazo = Date.parse(cuerpo.responder_antes) - Date.now();
    expect(plazo).toBeGreaterThan(25_000);
    expect(plazo).toBeLessThanOrEqual(30_000);
    solicitudCamila = cuerpo.solicitud_id;
    expect(await actual('camila')).toMatchObject({ estado: 'pendiente', personas: 2 });
  });

  it('otro pasajero pide «el primero que venga»', async () => {
    const r = await pedir('diego', 1).expect(201);
    solicitudDiego = (r.body as { solicitud_id: string }).solicitud_id;
    expect(r.body).toMatchObject({ estado: 'pendiente', jornada_id: null });
  });

  it('el conductor ve las dos solicitudes con el primer nombre, sin apellido ni correo', async () => {
    const p = await panel();
    expect(p.solicitudes).toHaveLength(2);
    const camila = p.solicitudes.find((s) => s.solicitud_id === solicitudCamila);
    expect(camila).toMatchObject({ nombre: 'Camila', personas: 2, para_este_auto: true });
    expect(camila?.metros).toBeLessThan(150);
    expect((camila as unknown as { responder_en_s: number }).responder_en_s).toBeGreaterThan(20);
    expect(JSON.stringify(p)).not.toMatch(/Orellana|@colectivos/);
  });

  it('«No puedo» a un pedido para el primero que venga: deja de vérsele, pero sigue pendiente para otros', async () => {
    await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/solicitudes/${solicitudDiego}/rechazar`)
      .set(conToken('conductor'))
      .expect(204);
    expect((await panel()).solicitudes.map((s) => s.solicitud_id)).toEqual([solicitudCamila]);
    expect(await actual('diego')).toMatchObject({ estado: 'pendiente' });
  });

  it('un pasajero no puede usar las rutas del conductor (403)', async () => {
    await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/solicitudes/${solicitudCamila}/aceptar`)
      .set(conToken('camila'))
      .expect(403);
  });

  it('el conductor acepta: el grupo recibe el código 100 y el pasajero lo ve', async () => {
    const r = await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/solicitudes/${solicitudCamila}/aceptar`)
      .set(conToken('conductor'))
      .expect(200);
    expect(r.body).toEqual({ codigo: 100, personas: 2 });
    expect(await actual('camila')).toMatchObject({ estado: 'aceptado', codigo: 100 });
    const p = await panel();
    expect(p.te_esperan).toEqual([expect.objectContaining({ codigo: 100, nombre: 'Camila', personas: 2, puede_marcar: true })]);
    expect(p.asientos_libres).toBe(1);
  });

  it('aceptar la misma solicitud otra vez responde 409', async () => {
    await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/solicitudes/${solicitudCamila}/aceptar`)
      .set(conToken('conductor'))
      .expect(409);
  });

  it('una solicitud que no está en su panel (id inventado) no se puede aceptar (409)', async () => {
    await request(servidor)
      .post('/api/jornadas/actual/pasajeros/solicitudes/0b7f6c2e-3d4a-4f1b-9c8d-2e5a6b7c8d9e/aceptar')
      .set(conToken('conductor'))
      .expect(409);
  });

  it('con un colectivo en camino, el pasajero no puede pedir otro (409)', async () => {
    await pedir('camila', 1, JORNADA).expect(409);
  });

  it('no se puede pedir para más personas que asientos libres: los aceptados apartan los suyos', async () => {
    const r = await pedir('ana', 2, JORNADA).expect(422);
    expect(JSON.stringify(r.body)).toContain('1 asiento libre');
  });

  it('con el auto en movimiento no se marca la subida (Ley 21.377)', async () => {
    await esperar(1100);
    await posicion(AUTO_MOVIDO).expect(201);
    const r = await request(servidor)
      .post('/api/jornadas/actual/pasajeros/grupos/100/subio')
      .set(conToken('conductor'))
      .expect(422);
    expect(JSON.stringify(r.body)).toMatch(/detenido|movimiento/i);
  });

  it('detenido junto al grupo, marca «Subió el 100»: queda el viaje y se descuentan 2 asientos, aunque toque 12 veces a la vez', async () => {
    await esperar(1100);
    await detener();
    // Doble toque (o 12): solo una marca registra el viaje; las demas ven
    // que el grupo ya va a bordo (409) o que ya no esta esperando (404).
    const respuestas = await Promise.all(
      Array.from({ length: 12 }, () =>
        request(servidor).post('/api/jornadas/actual/pasajeros/grupos/100/subio').set(conToken('conductor')),
      ),
    );
    const exitosas = respuestas.filter((x) => x.status === 200);
    expect(exitosas).toHaveLength(1);
    expect(respuestas.every((x) => [200, 404, 409].includes(x.status))).toBe(true);
    const r = exitosas[0] as (typeof respuestas)[number];
    expect(r.body).toEqual({ codigo: 100, personas: 2, asientos_disponibles: 1 });
    const { rows } = await admin.pg.query<{ codigo: number; personas: number; distancia_al_vehiculo_m: number }>(
      `SELECT codigo, personas, distancia_al_vehiculo_m FROM abordajes WHERE jornada_id = $1 AND codigo = 100 AND bajado_en IS NULL`,
      [JORNADA],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.distancia_al_vehiculo_m).toBeLessThanOrEqual(200);
    expect(await actual('camila')).toMatchObject({ estado: 'a_bordo', patente: 'ZZZZ01', codigo: 100 });
    expect((await panel()).a_bordo).toEqual([{ codigo: 100, personas: 2, nombre: 'Camila' }]);
  });

  it('un código que no es de grupo se rechaza antes de llegar a la base (400)', async () => {
    await request(servidor).post('/api/jornadas/actual/pasajeros/grupos/150/subio').set(conToken('conductor')).expect(400);
    await request(servidor).post('/api/jornadas/actual/pasajeros/grupos/abc/bajo').set(conToken('conductor')).expect(400);
  });

  it('«Se bajó el 100» devuelve los asientos y el pasajero ve que llegó', async () => {
    const r = await request(servidor)
      .post('/api/jornadas/actual/pasajeros/grupos/100/bajo')
      .set(conToken('conductor'))
      .expect(200);
    expect(r.body).toEqual({ codigo: 100, asientos_disponibles: 3 });
    expect(await actual('camila')).toMatchObject({ estado: 'bajado', patente: 'ZZZZ01' });
    await request(servidor).post('/api/jornadas/actual/pasajeros/grupos/100/bajo').set(conToken('conductor')).expect(404);
  });

  it('«No estaba»: el código 100 se reutiliza y el pasajero ve que el conductor no lo encontró', async () => {
    const r = await pedir('ana', 1, JORNADA).expect(201);
    const solicitud = (r.body as { solicitud_id: string }).solicitud_id;
    const aceptado = await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/solicitudes/${solicitud}/aceptar`)
      .set(conToken('conductor'))
      .expect(200);
    expect(aceptado.body).toEqual({ codigo: 100, personas: 1 });
    await request(servidor).post('/api/jornadas/actual/pasajeros/grupos/100/no-estaba').set(conToken('conductor')).expect(204);
    expect(await actual('ana')).toMatchObject({ estado: 'no_estaba' });
    expect((await panel()).te_esperan).toEqual([]);
  });

  it('lejos del grupo (a más de 200 m) no se marca la subida, y el pasajero puede cancelar', async () => {
    // Ana espera unos 490 m mas adelante, en el punto 3 de la ida.
    const r = await request(servidor)
      .post('/api/avisos-espera')
      .set(conToken('ana'))
      .send({ sentido_id: SENTIDO_IDA, ...ESPERA_LEJOS, personas: 1, jornada_id: JORNADA })
      .expect(201);
    const solicitud = (r.body as { solicitud_id: string }).solicitud_id;
    const aceptado = await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/solicitudes/${solicitud}/aceptar`)
      .set(conToken('conductor'))
      .expect(200);
    const codigo = (aceptado.body as { codigo: number }).codigo;
    const lejos = await request(servidor)
      .post(`/api/jornadas/actual/pasajeros/grupos/${codigo}/subio`)
      .set(conToken('conductor'))
      .expect(422);
    expect(JSON.stringify(lejos.body)).toMatch(/Todavía estás a \d+ m/);
    await request(servidor).delete('/api/avisos-espera/actual').set(conToken('ana')).expect(204);
    expect(await actual('ana')).toEqual({ estado: 'ninguno' });
  });

  it('el pasajero ve en la lista si el auto viene hacia él, con 0 minutos si está llegando', async () => {
    const r = await request(servidor)
      .get('/api/tiempo-real/colectivos')
      .query({ sentido_id: SENTIDO_IDA, ...ESPERA })
      .set(conToken('diego'))
      .expect(200);
    const auto = (r.body as { patente: string; viene_hacia_ti: boolean; minutos_estimados: number }[]).find(
      (c) => c.patente === 'ZZZZ01',
    );
    expect(auto).toMatchObject({ viene_hacia_ti: true, minutos_estimados: 0 });
  });

  it('cancelar deja la app sin viaje', async () => {
    await request(servidor).delete('/api/avisos-espera/actual').set(conToken('diego')).expect(204);
    expect(await actual('diego')).toEqual({ estado: 'ninguno' });
  });
});
