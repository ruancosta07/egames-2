import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { CreateCheckoutDto, RefundOrderDto } from './dto/payments.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Payments')
@ApiBearerAuth()
@Controller('orders')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @ApiOperation({
    summary:
      'Cria uma Checkout Session da Stripe para um pedido pendente (com parcelamento)',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'orders:checkout' })
  @UseGuards(AuthGuard)
  @Post(':id/checkout')
  createCheckoutSession(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateCheckoutDto,
  ) {
    return this.paymentsService.createCheckoutSession(user, orderId, dto);
  }

  @ApiOperation({
    summary: 'Realiza reembolso total ou parcial via Stripe (admin)',
  })
  @UseGuards(AuthGuard, AdminGuard)
  @Post(':id/refund')
  refundOrder(
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body() dto: RefundOrderDto,
  ) {
    return this.paymentsService.refundOrder(orderId, dto);
  }
}
