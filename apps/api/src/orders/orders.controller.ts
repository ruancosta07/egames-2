import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import {
  AdminListOrdersQueryDto,
  ConfirmOrderDto,
  CreateOrderDto,
  UpdateOrderFulfillmentDto,
} from './dto/orders.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('Orders')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @ApiOperation({ summary: 'Lista os pedidos do usuário autenticado' })
  @Get()
  listUserOrders(@CurrentUser() user: JwtUserPayload) {
    return this.ordersService.listUserOrders(user.id);
  }

  @ApiOperation({ summary: 'Lista e filtra todos os pedidos (admin)' })
  @UseGuards(AdminGuard)
  @Get('admin')
  listAllOrdersAdmin(@Query() query: AdminListOrdersQueryDto) {
    return this.ordersService.listAllOrdersAdmin(query);
  }

  @ApiOperation({
    summary: 'Atualiza status de envio e código de rastreio do pedido (admin)',
  })
  @UseGuards(AdminGuard)
  @Patch('admin/:id/fulfillment')
  updateOrderFulfillmentAdmin(
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderFulfillmentDto,
  ) {
    return this.ordersService.updateOrderFulfillmentAdmin(orderId, dto);
  }

  @ApiOperation({
    summary:
      'Cria um pedido reservando os itens do estoque por 30 minutos (status pending)',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'orders:create' })
  @Post()
  createOrder(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.createOrder(user.id, dto);
  }

  @ApiOperation({
    deprecated: true,
    summary:
      '[Legado/Admin] Confirma pagamento manualmente sem checkout Stripe (restrito a admin)',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'orders:confirm' })
  @UseGuards(AdminGuard)
  @Patch(':id/confirm')
  confirmOrder(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body() dto: ConfirmOrderDto,
  ) {
    return this.ordersService.confirmOrder(user, orderId, dto);
  }

  @ApiOperation({
    summary:
      'Cancela um pedido pendente e devolve os itens reservados ao estoque imediatamente',
  })
  @Patch(':id/cancel')
  cancelOrder(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) orderId: string,
  ) {
    return this.ordersService.cancelOrder(user.id, orderId);
  }
}
