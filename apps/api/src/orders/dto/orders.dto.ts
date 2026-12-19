import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { AddressDto } from '../../users/dto/users.dto.js';

export class CreateOrderItemDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  @IsUUID()
  productId: string;

  @ApiProperty({ example: 1, minimum: 1 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  quantity: number;
}

export class CreateOrderDto {
  @ApiPropertyOptional({ type: [CreateOrderItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items?: CreateOrderItemDto[];

  @ApiPropertyOptional({
    example: '138.99',
    description:
      'Ignorado no cálculo: o total é sempre calculado pelo servidor com base nos preços do catálogo',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? String(value) : undefined))
  @IsString()
  total?: string;

  @ApiPropertyOptional({
    example: '20.00',
    description:
      'Ignorado no cálculo: o desconto/valor cheio é calculado pelo servidor',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? String(value) : undefined))
  @IsString()
  discount?: string;
}

export class ConfirmOrderDto {
  @ApiProperty({ example: 'credit_card' })
  @IsString()
  @IsNotEmpty()
  paymentMethod: string;

  @ApiPropertyOptional({ type: AddressDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  shipAddress?: AddressDto;

  @ApiPropertyOptional({ example: '2026-12-15T12:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  orderDate?: string;

  @ApiPropertyOptional({ example: '15.00' })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? String(value) : undefined))
  @IsString()
  shipTax?: string;

  @ApiPropertyOptional({
    example: '138.99',
    description: 'Recalculado no servidor a partir dos itens reservados + frete',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? String(value) : undefined))
  @IsString()
  total?: string;

  @ApiPropertyOptional({
    example: '20.00',
    description: 'Recalculado no servidor',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? String(value) : undefined))
  @IsString()
  discount?: string;
}

export class AdminListOrdersQueryDto {
  @ApiPropertyOptional({ enum: ['pending', 'finished', 'canceled'] })
  @IsOptional()
  @IsIn(['pending', 'finished', 'canceled'])
  status?: 'pending' | 'finished' | 'canceled';

  @ApiPropertyOptional({
    enum: [
      'awaiting_payment',
      'paid',
      'failed',
      'refunded',
      'partially_refunded',
      'disputed',
    ],
  })
  @IsOptional()
  @IsIn([
    'awaiting_payment',
    'paid',
    'failed',
    'refunded',
    'partially_refunded',
    'disputed',
  ])
  paymentStatus?:
    | 'awaiting_payment'
    | 'paid'
    | 'failed'
    | 'refunded'
    | 'partially_refunded'
    | 'disputed';

  @ApiPropertyOptional({
    enum: ['pending', 'processing', 'shipped', 'delivered', 'canceled'],
  })
  @IsOptional()
  @IsIn(['pending', 'processing', 'shipped', 'delivered', 'canceled'])
  fulfillmentStatus?:
    | 'pending'
    | 'processing'
    | 'shipped'
    | 'delivered'
    | 'canceled';
}

export class UpdateOrderFulfillmentDto {
  @ApiPropertyOptional({
    enum: ['pending', 'processing', 'shipped', 'delivered', 'canceled'],
  })
  @IsOptional()
  @IsIn(['pending', 'processing', 'shipped', 'delivered', 'canceled'])
  fulfillmentStatus?:
    | 'pending'
    | 'processing'
    | 'shipped'
    | 'delivered'
    | 'canceled';

  @ApiPropertyOptional({ example: 'BR123456789SP' })
  @IsOptional()
  @IsString()
  trackingCode?: string;
}
