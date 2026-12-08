import { Type } from 'class-transformer';
import { IsNumber, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

/** ?texto=vicuña mackenna: lo que la persona escribio en «Hasta». */
export class BuscarLugarDto {
  @IsString()
  @MinLength(3)
  @MaxLength(80)
  @Matches(/^[\p{L}\p{N} .,'°#-]+$/u, { message: 'La búsqueda solo admite letras, números y espacios' })
  texto!: string;
}

/** Origen y destino, dentro de Chile. */
export class OpcionesViajeDto {
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-56.5)
  @Max(-17.0)
  desde_latitud!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-76.0)
  @Max(-66.0)
  desde_longitud!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-56.5)
  @Max(-17.0)
  hasta_latitud!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-76.0)
  @Max(-66.0)
  hasta_longitud!: number;
}
