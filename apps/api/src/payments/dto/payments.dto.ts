import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { AddressDto } from '../../users/dto/users.dto.js';

export class CreateCheckoutDto {
  @ApiPropertyOptional({ type: AddressDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  shipAddress?: AddressDto;

  @ApiPropertyOptional({
    example: true,
    description: 'Habilita parcelamento no cartão de crédito (BRL)',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  enableInstallments?: boolean;

  @ApiPropertyOptional({
    example: 12,
    minimum: 1,
    maximum: 12,
    description: 'Limite máximo de parcelas desejado (limitado a 12)',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : undefined))
  @IsInt()
  @Min(1)
  @Max(12)
  maxInstallments?: number;

  @ApiPropertyOptional({
    example: 'http://localhost:3001/checkout/success',
  })
  @IsOptional()
  @IsUrl({ require_tld: false })
  successUrl?: string;

  @ApiPropertyOptional({
    example: 'http://localhost:3001/checkout/cancel',
  })
  @IsOptional()
  @IsUrl({ require_tld: false })
  cancelUrl?: string;

  @ApiPropertyOptional({
    example: 'EGAMES10',
    description: 'Código de cupom de desconto a ser validado no servidor',
  })
  @IsOptional()
  @IsString()
  couponCode?: string;

  @ApiPropertyOptional({
    example: 'sedex',
    description: 'ID da opção de frete retornada por POST /shipping/quote',
  })
  @IsOptional()
  @IsString()
  shippingOptionId?: string;

  @ApiPropertyOptional({
    enum: ['card', 'pix', 'boleto'],
    example: 'pix',
    description: 'Método de pagamento desejado (PIX concede desconto à vista)',
  })
  @IsOptional()
  @IsIn(['card', 'pix', 'boleto'])
  paymentMethod?: 'card' | 'pix' | 'boleto';
}

export class RefundOrderDto {
  @ApiPropertyOptional({
    example: '50.00',
    description:
      'Valor para reembolso parcial. Se omitido, realiza reembolso total.',
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? String(value) : undefined))
  @IsString()
  amount?: string;

  @ApiPropertyOptional({
    enum: ['duplicate', 'fraudulent', 'requested_by_customer'],
    default: 'requested_by_customer',
  })
  @IsOptional()
  @IsIn(['duplicate', 'fraudulent', 'requested_by_customer'])
  reason?: 'duplicate' | 'fraudulent' | 'requested_by_customer';

  @ApiPropertyOptional({
    example: false,
    description: 'Se true, devolve os itens do pedido ao estoque disponível',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  restoreStock?: boolean;
}
