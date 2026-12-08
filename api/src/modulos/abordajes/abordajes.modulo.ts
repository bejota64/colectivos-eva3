import { Module } from '@nestjs/common';
import { JornadasModulo } from '../jornadas/jornadas.modulo';
import { TrazadosModulo } from '../trazados/trazados.modulo';
import { UsuariosModulo } from '../usuarios/usuarios.modulo';
import {
  AbordajesControlador,
  AvisosControlador,
  AvisosRepresentanteControlador,
  PasajerosConductorControlador,
} from './abordajes.controlador';
import { SolicitudesServicio } from './solicitudes.servicio';
import { AbordajesRepositorio } from './abordajes.repositorio';
import { AbordajesServicio } from './abordajes.servicio';
import { AvisosRepresentanteServicio } from './avisos-representante.servicio';
import { AvisosRepositorio } from './avisos.repositorio';
import { AvisosServicio } from './avisos.servicio';
import { DemandaRepositorio } from './demanda.repositorio';

/** Capa de operacion: avisos de espera y "me subi". */
@Module({
  imports: [JornadasModulo, TrazadosModulo, UsuariosModulo],
  controllers: [
    AvisosControlador,
    AbordajesControlador,
    AvisosRepresentanteControlador,
    PasajerosConductorControlador,
  ],
  providers: [
    AbordajesRepositorio,
    AbordajesServicio,
    AvisosRepositorio,
    AvisosServicio,
    AvisosRepresentanteServicio,
    DemandaRepositorio,
    SolicitudesServicio,
  ],
})
export class AbordajesModulo {}
