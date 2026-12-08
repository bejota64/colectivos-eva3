import { Injectable } from '@nestjs/common';
import { AbordajesRepositorio } from './abordajes.repositorio';

/**
 * Viajes del pasajero («Mis viajes»). La subida y la bajada las registra el
 * conductor con el codigo del grupo (SolicitudesServicio, CU-05): asi nadie
 * puede inventarse un viaje para calificar o reportar a un conductor
 * (OWASP A06:2025, diseno inseguro).
 */
@Injectable()
export class AbordajesServicio {
  constructor(private readonly abordajes: AbordajesRepositorio) {}

  listarPropios(pasajeroId: string) {
    return this.abordajes.listarDePasajero(pasajeroId);
  }
}
