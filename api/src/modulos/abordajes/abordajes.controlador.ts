import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  type PipeTransform,
  Post,
  BadRequestException,
} from '@nestjs/common';
import { Roles } from '../../comun/decoradores/roles.decorador';
import { UsuarioActual } from '../../comun/decoradores/usuario-actual.decorador';
import type { UsuarioSesion } from '../../comun/tipos';
import { AbordajesServicio } from './abordajes.servicio';
import { AvisosRepresentanteServicio } from './avisos-representante.servicio';
import { AvisosServicio } from './avisos.servicio';
import { AvisoEsperaDto } from './dto/abordajes.dto';
import { SolicitudesServicio } from './solicitudes.servicio';

/** Codigo de grupo en la ruta: 100, 200... 900. Cualquier otra cosa es 400. */
class CodigoGrupoPipe implements PipeTransform<string, number> {
  transform(valor: string): number {
    if (!/^[1-9]00$/.test(valor)) {
      throw new BadRequestException('El código del grupo no es válido');
    }
    return Number(valor);
  }
}

@Controller('avisos-espera')
export class AvisosControlador {
  constructor(
    private readonly avisos: AvisosServicio,
    private readonly solicitudes: SolicitudesServicio,
  ) {}

  /** Lo que la app muestra al abrirse: solicitud, viaje a bordo o nada (D-15). */
  @Roles('pasajero')
  @Get('actual')
  verActual(@UsuarioActual() sesion: UsuarioSesion) {
    return this.solicitudes.actual(sesion.id);
  }

  @Roles('pasajero')
  @Post()
  avisar(
    @UsuarioActual() sesion: UsuarioSesion,
    @Body() datos: AvisoEsperaDto,
  ) {
    return this.avisos.avisar(sesion.id, {
      sentidoId: datos.sentido_id,
      coordenada: { latitud: datos.latitud, longitud: datos.longitud },
      personas: datos.personas,
      jornadaId: datos.jornada_id ?? null,
    });
  }

  /** "actual": el pasajero solo tiene un aviso y solo puede cancelar el suyo. */
  @Roles('pasajero')
  @Delete('actual')
  @HttpCode(204)
  async cancelar(@UsuarioActual() sesion: UsuarioSesion): Promise<void> {
    await this.avisos.cancelar(sesion.id);
  }

  @Roles('conductor')
  @Get('adelante')
  listarAdelante(@UsuarioActual() sesion: UsuarioSesion) {
    return this.avisos.listarAdelante(sesion.id);
  }
}

/**
 * Viajes del pasajero. Desde la EVA 4 el pasajero ya no registra su subida
 * («me subi»): la marca el conductor con el codigo del grupo (CU-05).
 */
@Roles('pasajero')
@Controller('abordajes')
export class AbordajesControlador {
  constructor(private readonly abordajes: AbordajesServicio) {}

  @Get('mios')
  listarPropios(@UsuarioActual() sesion: UsuarioSesion) {
    return this.abordajes.listarPropios(sesion.id);
  }
}

/** Avisos de espera del trazado, vistos por su representante (sin identidad). */
@Roles('representante')
@Controller('trazados/:trazadoId/avisos')
export class AvisosRepresentanteControlador {
  constructor(private readonly avisos: AvisosRepresentanteServicio) {}

  @Get()
  listar(
    @UsuarioActual() sesion: UsuarioSesion,
    @Param('trazadoId', new ParseUUIDPipe()) trazadoId: string,
    @Ip() ip: string,
  ) {
    return this.avisos.listar(trazadoId, sesion.id, ip);
  }
}

/**
 * Flujo nuevo (EVA 4): lo que hace el conductor con los pasajeros que lo
 * piden. Todo es sobre SU jornada abierta: no hay id de jornada en la ruta,
 * asi que nadie puede aceptar ni marcar por otro auto.
 */
@Roles('conductor')
@Controller('jornadas/actual/pasajeros')
export class PasajerosConductorControlador {
  constructor(private readonly solicitudes: SolicitudesServicio) {}

  @Get()
  panel(@UsuarioActual() sesion: UsuarioSesion) {
    return this.solicitudes.panel(sesion.id);
  }

  @Post('solicitudes/:solicitudId/aceptar')
  @HttpCode(200)
  aceptar(
    @UsuarioActual() sesion: UsuarioSesion,
    @Param('solicitudId', new ParseUUIDPipe({ version: '4' })) solicitudId: string,
  ) {
    return this.solicitudes.aceptar(sesion.id, solicitudId);
  }

  @Post('solicitudes/:solicitudId/rechazar')
  @HttpCode(204)
  async rechazar(
    @UsuarioActual() sesion: UsuarioSesion,
    @Param('solicitudId', new ParseUUIDPipe({ version: '4' })) solicitudId: string,
  ): Promise<void> {
    await this.solicitudes.rechazar(sesion.id, solicitudId);
  }

  @Post('grupos/:codigo/subio')
  @HttpCode(200)
  subio(
    @UsuarioActual() sesion: UsuarioSesion,
    @Param('codigo', new CodigoGrupoPipe()) codigo: number,
  ) {
    return this.solicitudes.subio(sesion.id, codigo);
  }

  @Post('grupos/:codigo/no-estaba')
  @HttpCode(204)
  async noEstaba(
    @UsuarioActual() sesion: UsuarioSesion,
    @Param('codigo', new CodigoGrupoPipe()) codigo: number,
  ): Promise<void> {
    await this.solicitudes.noEstaba(sesion.id, codigo);
  }

  @Post('grupos/:codigo/bajo')
  @HttpCode(200)
  bajo(
    @UsuarioActual() sesion: UsuarioSesion,
    @Param('codigo', new CodigoGrupoPipe()) codigo: number,
  ) {
    return this.solicitudes.bajo(sesion.id, codigo);
  }
}
