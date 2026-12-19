import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { MailService } from '../common/services/mail.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { UsersService } from '../users/users.service.js';
import {
  AdminListOrdersQueryDto,
  ConfirmOrderDto,
  CreateOrderDto,
  UpdateOrderFulfillmentDto,
} from './dto/orders.dto.js';
import { OrdersRepository } from './orders.repository.js';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  private isSweeping = false;

  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    @Optional() private readonly paymentsService?: PaymentsService,
  ) {}

  async sweepExpiredReservations(): Promise<number> {
    if (this.isSweeping) {
      return 0;
    }

    this.isSweeping = true;
    try {
      const canceledCount =
        await this.ordersRepository.cancelExpiredPendingOrders();
      if (canceledCount > 0) {
        this.logger.log(
          `${canceledCount} pedido(s) pendente(s) expirado(s) após 30 minutos cancelado(s) e devolvido(s) ao estoque.`,
        );
      }
      return canceledCount;
    } catch (error) {
      this.logger.error(
        'Falha ao cancelar pedidos expirados',
        error instanceof Error ? error.stack : String(error),
      );
      return 0;
    } finally {
      this.isSweeping = false;
    }
  }

  async listUserOrders(userId: string) {
    await this.ordersRepository.cancelExpiredPendingOrders().catch(() => 0);
    return this.usersService.getOrders(userId);
  }

  async createOrder(userId: string, dto: CreateOrderDto) {
    const outcome =
      await this.ordersRepository.createOrderWithStockReservation({
        userId,
        requestedItems:
          dto.items && dto.items.length > 0 ? dto.items : undefined,
      });

    if (outcome.status === 'empty_cart') {
      throw new BadRequestException('Carrinho vazio');
    }

    if (outcome.status === 'product_not_found') {
      throw new NotFoundException(`Produto ${outcome.productId} não encontrado`);
    }

    if (outcome.status === 'insufficient_stock') {
      throw new BadRequestException(
        outcome.availableStock === 0
          ? `O produto "${outcome.title}" está sem estoque disponível`
          : `Estoque insuficiente para "${outcome.title}". Disponível: ${outcome.availableStock}, solicitado: ${outcome.requestedQuantity}`,
      );
    }

    const [userOrders, cart] = await Promise.all([
      this.usersService.getOrders(userId),
      this.usersService.getCart(userId),
    ]);

    return {
      message:
        'Pedido criado com sucesso. Os itens ficarão reservados por 30 minutos aguardando pagamento.',
      orderId: outcome.order.id,
      reservedUntil: outcome.order.reservedUntil,
      orders: userOrders,
      cart,
    };
  }

  async confirmOrder(orderId: string, dto: ConfirmOrderDto) {
    if (dto.shipTax !== undefined) {
      const parsedShipTax = Number(dto.shipTax);
      if (!Number.isFinite(parsedShipTax) || parsedShipTax < 0) {
        throw new BadRequestException('Valor do frete inválido');
      }
    }

    const outcome = await this.ordersRepository.confirmOrderWithStockCommit(
      orderId,
      {
        paymentMethod: dto.paymentMethod,
        shipAddress: dto.shipAddress,
        orderDate: dto.orderDate,
        shipTax: dto.shipTax,
      },
    );

    if (outcome.status === 'not_found') {
      throw new NotFoundException('Pedido não encontrado');
    }

    if (outcome.status === 'already_finished') {
      throw new ConflictException('Este pedido já foi finalizado');
    }

    if (outcome.status === 'already_canceled') {
      throw new BadRequestException('Este pedido já foi cancelado');
    }

    if (outcome.status === 'expired') {
      throw new ConflictException(
        'O tempo limite de 30 minutos para finalizar o pagamento expirou. O pedido foi cancelado e os itens retornaram ao estoque.',
      );
    }

    const [userOrders, cart, customerAccount] = await Promise.all([
      this.usersService.getOrders(outcome.userId),
      this.usersService.getCart(outcome.userId),
      this.usersService.getAccount(outcome.userId).catch(() => null),
    ]);

    const confirmedOrder = userOrders.find((o) => o.id === orderId);
    if (confirmedOrder && customerAccount?.email) {
      await this.mailService.sendOrderConfirmationEmail(
        customerAccount.email,
        {
          customerName: customerAccount.name,
          orderId: confirmedOrder.id,
          paymentMethod: confirmedOrder.paymentMethod ?? dto.paymentMethod,
          orderDate: confirmedOrder.orderDate ?? undefined,
          items: confirmedOrder.items.map((item) => ({
            title: item.title,
            quantity: item.quantity,
            price: item.price,
          })),
          total: confirmedOrder.total,
          shipTax: confirmedOrder.shipTax ?? undefined,
        },
      );
    }

    return {
      message: 'Pedido atualizado com sucesso',
      orders: userOrders,
      cart,
    };
  }

  async cancelOrder(userId: string, orderId: string) {
    const outcome = await this.ordersRepository.cancelOrderAndReleaseStock(
      orderId,
      userId,
    );

    if (outcome.status === 'not_found') {
      throw new NotFoundException('Pedido não encontrado');
    }

    if (outcome.status === 'already_finished') {
      throw new ConflictException(
        'Pedidos já finalizados não podem ser cancelados por esta rota',
      );
    }

    if (outcome.status === 'already_canceled') {
      throw new BadRequestException('Este pedido já está cancelado');
    }

    await this.paymentsService?.expireOpenSessionsForOrder(orderId);

    const [userOrders, cart] = await Promise.all([
      this.usersService.getOrders(userId),
      this.usersService.getCart(userId),
    ]);

    return {
      message: 'Pedido cancelado e itens devolvidos ao estoque com sucesso',
      orders: userOrders,
      cart,
    };
  }

  async listAllOrdersAdmin(query: AdminListOrdersQueryDto) {
    await this.ordersRepository.cancelExpiredPendingOrders().catch(() => 0);
    return this.ordersRepository.listAllOrders(query);
  }

  async updateOrderFulfillmentAdmin(
    orderId: string,
    dto: UpdateOrderFulfillmentDto,
  ) {
    if (
      dto.fulfillmentStatus === undefined &&
      dto.trackingCode === undefined
    ) {
      throw new BadRequestException(
        'Informe ao menos fulfillmentStatus ou trackingCode',
      );
    }

    const outcome = await this.ordersRepository.updateOrderFulfillment(
      orderId,
      dto,
    );
    if (outcome.status === 'not_found') {
      throw new NotFoundException('Pedido não encontrado');
    }

    if (outcome.status === 'canceled_order') {
      throw new ConflictException(
        'Não é possível marcar um pedido cancelado como enviado ou entregue',
      );
    }

    if (outcome.status === 'unpaid_order') {
      throw new ConflictException(
        'Não é possível marcar um pedido não pago como enviado ou entregue',
      );
    }

    const updated = outcome.order;
    const transitionedToShipped =
      dto.fulfillmentStatus === 'shipped' &&
      updated.fulfillmentStatus === 'shipped' &&
      outcome.previousFulfillmentStatus !== 'shipped';

    if (transitionedToShipped) {
      try {
        const account = await this.usersService.getAccount(updated.userId);
        if (account?.email) {
          await this.mailService.sendOrderStatusEmail(account.email, {
            customerName: account.name,
            orderId: updated.id,
            kind: 'shipped',
            trackingCode: updated.trackingCode ?? undefined,
          });
        }
      } catch (error) {
        this.logger.warn(
          `Falha ao enviar e-mail de rastreio para pedido ${updated.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return updated;
  }
}
