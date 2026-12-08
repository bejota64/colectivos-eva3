import {
  type ArgumentsHost,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { crearAuditoriaFalsa } from '../../../test/datos/recorrido-9001';
import type { AuditoriaServicio } from '../../modulos/auditoria/auditoria.servicio';
import { ErroresFiltro, esBaseNoDisponible, MENSAJE_NO_DISPONIBLE } from './errores.filtro';

/** OWASP A10:2025: lo que ve el cliente cuando algo falla. */
describe('ErroresFiltro', () => {
  let auditoria: ReturnType<typeof crearAuditoriaFalsa>;
  let filtro: ErroresFiltro;
  let enviado: { estado: number; cuerpo: unknown };

  const host = () =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'GET',
          path: '/api/estadisticas/trazados/x/demanda',
          ip: '203.0.113.7',
          usuario: { id: 'usuario-1', rol: 'pasajero' },
        }),
        getResponse: () => ({
          status(estado: number) {
            enviado.estado = estado;
            return this;
          },
          json(cuerpo: unknown) {
            enviado.cuerpo = cuerpo;
          },
        }),
      }),
    }) as unknown as ArgumentsHost;

  beforeEach(() => {
    auditoria = crearAuditoriaFalsa();
    filtro = new ErroresFiltro(auditoria as unknown as AuditoriaServicio);
    enviado = { estado: 0, cuerpo: null };
  });

  it('un error inesperado responde 500 generico, sin SQL ni trazas', () => {
    filtro.catch(
      new Error('relation "usuarios" does not exist at /app/src/x.ts:42'),
      host(),
    );
    expect(enviado.estado).toBe(500);
    expect(JSON.stringify(enviado.cuerpo)).not.toContain('usuarios');
    expect(JSON.stringify(enviado.cuerpo)).not.toContain('.ts');
  });

  it('una base caida responde 503 con un mensaje claro, no 500 (prueba de fallas)', () => {
    const pgCaido = Object.assign(new Error('connect ECONNREFUSED 10.0.0.2:5432'), { code: 'ECONNREFUSED' });
    filtro.catch(pgCaido, host());
    expect(enviado.estado).toBe(503);
    expect(enviado.cuerpo).toEqual({ statusCode: 503, message: MENSAJE_NO_DISPONIBLE });
    expect(JSON.stringify(enviado.cuerpo)).not.toContain('5432');
  });

  it('reconoce PostgreSQL y MongoDB caidos, pero no un error de SQL', () => {
    const mongo = Object.assign(new Error('Server selection timed out after 3000 ms'), { name: 'MongoServerSelectionError' });
    expect(esBaseNoDisponible(mongo)).toBe(true);
    expect(esBaseNoDisponible(Object.assign(new Error('terminating connection'), { code: '57P01' }))).toBe(true);
    expect(esBaseNoDisponible(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(esBaseNoDisponible(Object.assign(new Error('syntax error'), { code: '42601' }))).toBe(false);
    expect(esBaseNoDisponible(null)).toBe(false);
  });

  it('un error previsto sale con su codigo y su mensaje', () => {
    filtro.catch(new NotFoundException('Trazado no encontrado'), host());
    expect(enviado.estado).toBe(404);
  });

  it('un 403 queda en la auditoria como acceso denegado, con la IP', () => {
    filtro.catch(new ForbiddenException('No tienes permiso'), host());
    expect(enviado.estado).toBe(403);
    expect(auditoria.eventos[0].tipo).toBe('acceso_denegado');
  });

  it('V-08: un cuerpo demasiado grande responde 413 y no 500', () => {
    // Asi llega el error del lector del cuerpo (body-parser).
    const demasiadoGrande = Object.assign(new Error('request entity too large'), {
      status: 413,
      expose: true,
      type: 'entity.too.large',
    });
    filtro.catch(demasiadoGrande, host());
    expect(enviado.estado).toBe(413);
    expect(JSON.stringify(enviado.cuerpo)).not.toContain('entity');
  });

  it('un error con status pero sin expose sigue siendo un 500 generico', () => {
    filtro.catch(Object.assign(new Error('interno'), { status: 404 }), host());
    expect(enviado.estado).toBe(500);
  });
});
