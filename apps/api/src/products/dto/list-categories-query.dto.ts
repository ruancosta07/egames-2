import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import type { CategoryType } from '../products.schema.js';

export const CATEGORY_TYPES = ['department', 'brand'] as const;

export class ListCategoriesQueryDto {
  @ApiPropertyOptional({ enum: CATEGORY_TYPES })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsIn(CATEGORY_TYPES)
  type?: CategoryType;
}
