import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Autenticado } from '../../comun/decoradores/autenticado.decorador';
import { ComoLlegarServicio } from './como-llegar.servicio';
import { BuscarLugarDto, OpcionesViajeDto } from './dto/como-llegar.dto';

/**
 * «Cómo llegar» (EVA 4). Con sesion, igual que el catalogo. La ubicacion de
 * la persona se usa para calcular y no se guarda.
 */
@Controller('como-llegar')
export class ComoLlegarControlador {
  constructor(private readonly comoLlegar: ComoLlegarServicio) {}

  /**
   * Se llama al tocar «Buscar», no letra por letra. Limite propio de 20 por
   * minuto: cada busqueda nueva puede consultar el buscador de OpenStreetMap.
   */
  @Autenticado()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('lugares')
  lugares(@Query() consulta: BuscarLugarDto) {
    return this.comoLlegar.lugares(consulta.texto);
  }

  /** Cada consulta recorre el catalogo completo: 30 por minuto alcanzan de sobra a una persona. */
  @Autenticado()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('opciones')
  opciones(@Query() consulta: OpcionesViajeDto) {
    return this.comoLlegar.opciones(
      { latitud: consulta.desde_latitud, longitud: consulta.desde_longitud },
      { latitud: consulta.hasta_latitud, longitud: consulta.hasta_longitud },
    );
  }
}
