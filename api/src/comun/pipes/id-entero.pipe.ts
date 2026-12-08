import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

/** Mayor valor de una columna integer de PostgreSQL. */
export const MAXIMO_INTEGER = 2_147_483_647;

/**
 * Identificador numerico de la URL. ParseIntPipe aceptaba numeros que no
 * caben en un integer de PostgreSQL y la consulta terminaba en 500
 * (hallazgo D-26). Aqui solo pasan enteros de 1 a 2.147.483.647.
 */
@Injectable()
export class IdEnteroPipe implements PipeTransform<string, number> {
  transform(valor: string): number {
    if (!/^\d{1,10}$/.test(valor)) throw new BadRequestException('El identificador no es válido');
    const numero = Number(valor);
    if (numero < 1 || numero > MAXIMO_INTEGER) {
      throw new BadRequestException('El identificador no es válido');
    }
    return numero;
  }
}
