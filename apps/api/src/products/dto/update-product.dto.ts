import { ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import {
  CreateProductDto,
  DECIMAL_PRICE_REGEX,
} from './create-product.dto.js';

export class UpdateProductDto extends PartialType(
  OmitType(CreateProductDto, ['oldPrice'] as const),
) {
  @ApiPropertyOptional({ example: 'headset-gamer-redragon' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  slug?: string;

  @ApiPropertyOptional({ example: '158.99', nullable: true })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null || value === '') {
      return null;
    }
    return String(value).trim();
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @Matches(DECIMAL_PRICE_REGEX, {
    message:
      'oldPrice deve ser uma string decimal válida com até 2 casas decimais',
  })
  oldPrice?: string | null;
}
