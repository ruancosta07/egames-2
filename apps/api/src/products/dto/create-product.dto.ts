import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Min,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

export const DECIMAL_PRICE_REGEX = /^\d+(\.\d{1,2})?$/;

export function isPlainStringRecord(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as object | null;
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  return Object.values(value).every((v) => typeof v === 'string');
}

function IsPositiveDecimalString(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPositiveDecimalString',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return (
            typeof value === 'string' &&
            DECIMAL_PRICE_REGEX.test(value) &&
            Number(value) > 0
          );
        },
        defaultMessage() {
          return `${propertyName} deve ser uma string decimal válida maior que zero`;
        },
      },
    });
  };
}

function IsPlainStringRecord(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPlainStringRecord',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return isPlainStringRecord(value);
        },
        defaultMessage() {
          return `${propertyName} deve ser um objeto plano com valores do tipo string`;
        },
      },
    });
  };
}

export class CreateProductDto {
  @ApiProperty({ example: 'Headset Gamer Redragon' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ example: 'Headset gamer 7.1 com cancelamento de ruído' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiProperty({ example: '138.99' })
  @Transform(({ value }) =>
    value === undefined || value === null ? value : String(value).trim(),
  )
  @IsString()
  @IsNotEmpty()
  @IsPositiveDecimalString()
  price: string;

  @ApiPropertyOptional({ example: '158.99' })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : String(value).trim(),
  )
  @IsString()
  @Matches(DECIMAL_PRICE_REGEX, {
    message:
      'oldPrice deve ser uma string decimal válida com até 2 casas decimais',
  })
  oldPrice?: string;

  @ApiProperty({ example: 'perifericos' })
  @IsString()
  @IsNotEmpty()
  category: string;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'ID da categoria ou marca vinculada',
  })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiProperty({ example: 'ofertas' })
  @IsString()
  @IsNotEmpty()
  section: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : Number(value),
  )
  @IsInt()
  @Min(0)
  stockQuantity?: number;

  @ApiPropertyOptional({ example: 450, description: 'Peso em gramas' })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : Number(value),
  )
  @IsInt()
  @Min(1)
  weightGrams?: number;

  @ApiPropertyOptional({ example: 12, description: 'Altura em cm' })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : Number(value),
  )
  @IsInt()
  @Min(1)
  heightCm?: number;

  @ApiPropertyOptional({ example: 20, description: 'Largura em cm' })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : Number(value),
  )
  @IsInt()
  @Min(1)
  widthCm?: number;

  @ApiPropertyOptional({ example: 25, description: 'Comprimento em cm' })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === '' ? undefined : Number(value),
  )
  @IsInt()
  @Min(1)
  lengthCm?: number;

  @ApiPropertyOptional({
    example: { 'Taxa de atualização': '144Hz', Conexão: 'USB-C' },
    description: 'Especificações técnicas estruturadas para exibição na PDP',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }
    if (typeof value === 'string') {
      try {
        return JSON.parse(value) as Record<string, string>;
      } catch {
        return value;
      }
    }
    return value;
  })
  @IsPlainStringRecord()
  specifications?: Record<string, string>;
}
