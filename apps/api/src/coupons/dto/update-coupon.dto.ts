import { OmitType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNumber, IsOptional, Min, ValidateIf } from 'class-validator';
import { CreateCouponDto } from './create-coupon.dto.js';

export class UpdateCouponDto extends PartialType(
  OmitType(CreateCouponDto, ['minOrderAmount'] as const),
) {
  @IsOptional()
  @Transform(({ value }) =>
    value === null ? null : value === undefined ? undefined : Number(value),
  )
  @ValidateIf((_, value) => value !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  minOrderAmount?: number | null;
}
