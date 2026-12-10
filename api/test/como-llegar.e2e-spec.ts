import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurarAplicacion } from '../src/configurar-aplicacion';

/**
 * «Cómo llegar» (EVA 4) contra el catalogo oficial cargado en PostgreSQL.
 * En las pruebas no se consulta OpenStreetMap (NODE_ENV=test): los lugares
 * salen de los terminales del catalogo.
 */

const CLAVE = 'Clave.Prueba.2026';
const PLAZA_PUENTE_ALTO = { desde_latitud: -33.6105, desde_longitud: -70.5757 };
const VICUNA_MACKENNA_LA_FLORIDA = { hasta_latitud: -33.51976, hasta_longitud: -70.59618 };

interface Opcion {
  lineas: { numero: string; en_app: boolean }[];
  hacia: string;
  subida: { caminar_m: number; rumbo: string; enlace_a_pie: string };
  bajada: { caminar_m: number };
  viaje_m: number;
  minutos_total: number;
  tramo: [number, number][];
}

describe('Cómo llegar (un colectivo, sin trasbordos)', () => {
  let app: INestApplication;
  let servidor: Parameters<typeof request>[0];
  let token = '';
  const conToken = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication<NestExpressApplication>();
    configurarAplicacion(app as NestExpressApplication);
    await app.init();
    servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const sesion = await request(servidor)
      .post('/api/autenticacion/inicio-sesion')
      .send({ correo_electronico: 'pasajero1@colectivos.ejemplo.cl', contrasena: CLAVE });
    token = (sesion.body as { token_acceso: string }).token_acceso;
  });

  afterAll(async () => {
    await app.close();
  });

  it('sin sesión responde 401', async () => {
    await request(servidor).get('/api/como-llegar/opciones').query({ ...PLAZA_PUENTE_ALTO, ...VICUNA_MACKENNA_LA_FLORIDA }).expect(401);
  });

  it('de la Plaza de Puente Alto a Vicuña Mackenna: las 9 líneas que paran en el mismo lugar, juntas', async () => {
    const r = await request(servidor)
      .get('/api/como-llegar/opciones')
      .query({ ...PLAZA_PUENTE_ALTO, ...VICUNA_MACKENNA_LA_FLORIDA })
      .set(conToken())
      .expect(200);
    const opciones = (r.body as { opciones: Opcion[] }).opciones;
    expect(opciones.length).toBeGreaterThan(0);
    const mejor = opciones[0] as Opcion;
    expect(mejor.lineas.map((l) => l.numero)).toEqual(expect.arrayContaining(['4008', '4017', '4019', '4022']));
    expect(mejor.lineas.length).toBeGreaterThanOrEqual(5);
    expect(mejor.subida.caminar_m).toBeLessThanOrEqual(800);
    expect(mejor.bajada.caminar_m).toBeLessThanOrEqual(800);
    expect(mejor.viaje_m).toBeGreaterThan(8000);
    expect(mejor.minutos_total).toBeGreaterThan(20);
    expect(mejor.tramo.length).toBeGreaterThan(1);
    expect(mejor.tramo.length).toBeLessThanOrEqual(150);
    expect(mejor.subida.enlace_a_pie).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&/);
  });

  it('a menos de 400 m no propone colectivo: conviene caminar', async () => {
    const r = await request(servidor)
      .get('/api/como-llegar/opciones')
      .query({ ...PLAZA_PUENTE_ALTO, hasta_latitud: -33.6095, hasta_longitud: -70.5757 })
      .set(conToken())
      .expect(200);
    expect(r.body).toMatchObject({ opciones: [] });
    expect((r.body as { a_pie_m: number }).a_pie_m).toBeLessThan(400);
  });

  it('rechaza puntos fuera de Chile y destinos a más de 60 km (400)', async () => {
    await request(servidor).get('/api/como-llegar/opciones').query({ ...PLAZA_PUENTE_ALTO, hasta_latitud: 48.85, hasta_longitud: 2.35 }).set(conToken()).expect(400);
    await request(servidor).get('/api/como-llegar/opciones').query({ ...PLAZA_PUENTE_ALTO, hasta_latitud: -33.05, hasta_longitud: -71.6 }).set(conToken()).expect(400);
  });

  it('corrige las faltas de ortografía cuando no encuentra nada (Parte 20)', async () => {
    const r = await request(servidor).get('/api/como-llegar/lugares').query({ texto: 'Consha y Toro' }).set(conToken()).expect(200);
    const cuerpo = r.body as { lugares: { nombre: string; fuente: string }[]; corregido: string | null };
    expect(cuerpo.corregido).toBe('concha y toro');
    expect(cuerpo.lugares.length).toBeGreaterThan(0);
    expect(cuerpo.lugares.every((l) => l.fuente === 'catalogo')).toBe(true);
    // Bien escrito no se corrige, y lo que no se parece a nada sigue sin resultados.
    const bien = await request(servidor).get('/api/como-llegar/lugares').query({ texto: 'Concha y Toro' }).set(conToken()).expect(200);
    expect((bien.body as { corregido: string | null }).corregido).toBeNull();
    const nada = await request(servidor).get('/api/como-llegar/lugares').query({ texto: 'xqwzrt plmnb' }).set(conToken()).expect(200);
    expect(nada.body).toMatchObject({ lugares: [], corregido: null });
  });

  it('busca lugares en los terminales del catálogo, sin salir a internet en las pruebas', async () => {
    const r = await request(servidor).get('/api/como-llegar/lugares').query({ texto: 'Concha y Toro' }).set(conToken()).expect(200);
    const cuerpo = r.body as { lugares: { nombre: string; fuente: string; latitud: number }[]; atribucion: string | null };
    expect(cuerpo.lugares.length).toBeGreaterThan(0);
    expect(cuerpo.lugares.every((l) => l.fuente === 'catalogo' && l.latitud < -33)).toBe(true);
    expect(cuerpo.atribucion).toBeNull();
  });

  it('rechaza búsquedas muy cortas o con símbolos antes de llegar a la base (400)', async () => {
    await request(servidor).get('/api/como-llegar/lugares').query({ texto: 'ab' }).set(conToken()).expect(400);
    await request(servidor).get('/api/como-llegar/lugares').query({ texto: "x'; DROP TABLE" }).set(conToken()).expect(400);
  });
});
