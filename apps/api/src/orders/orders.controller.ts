import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { ConfirmOrderDto, CreateOrderDto } from './dto/orders.dto.js';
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

  @ApiOperation({ summary: 'Cria um novo pedido a partir dos itens ou carrinho' })
  @Post()
  createOrder(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.createOrder(user.id, dto);
  }

  @ApiOperation({ summary: 'Confirma pagamento e entrega de um pedido' })
  @Patch(':id/confirm')
  confirmOrder(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body() dto: ConfirmOrderDto,
  ) {
    return this.ordersService.confirmOrder(user, orderId, dto);
  }
}
