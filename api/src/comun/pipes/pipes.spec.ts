import { BadRequestException } from '@nestjs/common';
import { CaracteresControlPipe, contieneControl } from './caracteres-control.pipe';
import { IdEnteroPipe, MAXIMO_INTEGER } from './id-entero.pipe';

describe('CaracteresControlPipe (D-26)', () => {
  const pipe = new CaracteresControlPipe();

  it('rechaza el caracter nulo en un campo de texto', () => {
    expect(() => pipe.transform({ marca: 'Toy\u0000ota' })).toThrow(BadRequestException);
  });

  it('revisa objetos anidados, listas y claves', () => {
    expect(contieneControl({ a: [{ b: 'x\u0007' }] })).toBe(true);
    expect(contieneControl({ ['clave\u0000']: 1 })).toBe(true);
  });

  it('deja pasar saltos de linea, tabuladores, tildes y emojis', () => {
    const cuerpo = { descripcion: 'Linea 1\nLinea 2\tok\r', nombre: 'Ñuñoa 🚕' };
    expect(pipe.transform(cuerpo)).toBe(cuerpo);
  });

  it('no toca numeros, booleanos ni nulos', () => {
    expect(pipe.transform({ n: 1, b: true, x: null })).toEqual({ n: 1, b: true, x: null });
  });
});

describe('IdEnteroPipe (D-26)', () => {
  const pipe = new IdEnteroPipe();

  it('acepta enteros de 1 al maximo de integer', () => {
    expect(pipe.transform('1')).toBe(1);
    expect(pipe.transform(String(MAXIMO_INTEGER))).toBe(MAXIMO_INTEGER);
  });

  it.each(['0', '2147483648', '6031424059462065883', '-1', '1.5', 'abc', ''])(
    'rechaza %p con 400',
    (valor) => {
      expect(() => pipe.transform(valor)).toThrow(BadRequestException);
    },
  );
});
