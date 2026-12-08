import { Module } from '@nestjs/common';
import { ComoLlegarControlador } from './como-llegar.controlador';
import { ComoLlegarRepositorio } from './como-llegar.repositorio';
import { ComoLlegarServicio } from './como-llegar.servicio';
import { GeocodificadorServicio } from './geocodificador.servicio';

/** «Cómo llegar» sobre el catalogo oficial de recorridos (EVA 4). */
@Module({
  controllers: [ComoLlegarControlador],
  providers: [ComoLlegarRepositorio, ComoLlegarServicio, GeocodificadorServicio],
})
export class ComoLlegarModulo {}
