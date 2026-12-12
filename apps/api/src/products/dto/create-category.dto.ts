import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MinLength,
} from 'class-validator';
import type { CategoryType } from '../products.schema.js';

export class CreateCategoryDto {
  @ApiProperty({ example: 'Periféricos' })
  @IsString()
  @MinLength(2)
  name: string;

  @ApiPropertyOptional({ example: 'perifericos' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  slug?: string;

  @ApiPropertyOptional({ example: 'Teclados, mouses, headsets e webcams gamer' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ['department', 'brand'], default: 'department' })
  @IsOptional()
  @IsIn(['department', 'brand'])
  type?: CategoryType;

  @ApiPropertyOptional({ example: 'https://cdn.egames.dev/categories/perifericos.webp' })
  @IsOptional()
  @IsUrl()
  imageUrl?: string;

  @ApiPropertyOptional({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
