import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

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
  @Transform(({ value }) => String(value))
  @IsString()
  @IsNotEmpty()
  price: string;

  @ApiPropertyOptional({ example: '158.99' })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined || value === null || value === ''
      ? undefined
      : String(value),
  )
  @IsString()
  oldPrice?: string;

  @ApiProperty({ example: 'perifericos' })
  @IsString()
  @IsNotEmpty()
  category: string;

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
}
