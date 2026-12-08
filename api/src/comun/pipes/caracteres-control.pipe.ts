import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

/**
 * Caracteres de control que ningun texto de la app necesita. Se permiten el
 * tabulador, el salto de linea y el retorno de carro (un reporte puede tener
 * varias lineas). El caracter nulo (U+0000) es el importante: PostgreSQL lo
 * rechaza y la API respondia 500 (hallazgo D-26, escaneo OWASP ZAP del
 * 01-12-2026).
 */
// oxlint-disable-next-line no-control-regex -- es justo lo que se busca
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
export const MENSAJE_CONTROL = 'El texto tiene caracteres no permitidos';

export function contieneControl(valor: unknown, profundidad = 0): boolean {
  if (profundidad > 8) return false;
  if (typeof valor === 'string') return CONTROL.test(valor);
  if (Array.isArray(valor)) return valor.some((v) => contieneControl(v, profundidad + 1));
  if (valor && typeof valor === 'object') {
    return Object.entries(valor as Record<string, unknown>).some(
      ([clave, v]) => CONTROL.test(clave) || contieneControl(v, profundidad + 1),
    );
  }
  return false;
}

/**
 * Pipe global: revisa el cuerpo, la consulta y los parametros de ruta antes
 * de la validacion de los DTO, y responde 400 si algun texto trae un
 * caracter de control.
 */
@Injectable()
export class CaracteresControlPipe implements PipeTransform {
  transform(valor: unknown): unknown {
    if (contieneControl(valor)) throw new BadRequestException(MENSAJE_CONTROL);
    return valor;
  }
}
