import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MailService } from '../common/services/mail.service.js';
import { UsersService } from '../users/users.service.js';
import { OrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService', () => {
  let service: OrdersService;
  let ordersRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;
  let usersServiceMock: {
    getCart: ReturnType<typeof vi.fn>;
    getOrders: ReturnType<typeof vi.fn>;
    getAccount: ReturnType<typeof vi.fn>;
  };
  let mailServiceMock: {
    sendOrderConfirmationEmail: ReturnType<typeof vi.fn>;
    sendOrderStatusEmail: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    ordersRepositoryMock = {
      cancelExpiredPendingOrders: vi.fn().mockResolvedValue(0),
      createOrderWithStockReservation: vi.fn(),
      confirmOrderWithStockCommit: vi.fn(),
      cancelOrderAndReleaseStock: vi.fn(),
      updateOrderFulfillment: vi.fn(),
    };
    usersServiceMock = {
      getCart: vi.fn().mockResolvedValue([]),
      getOrders: vi.fn().mockResolvedValue([]),
      getAccount: vi.fn().mockResolvedValue({
        id: 'customer-1',
        email: 'customer@example.com',
        name: 'Cliente',
      }),
    };
    mailServiceMock = {
      sendOrderConfirmationEmail: vi.fn().mockResolvedValue(undefined),
      sendOrderStatusEmail: vi.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: OrdersRepository, useValue: ordersRepositoryMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: MailService, useValue: mailServiceMock },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates an order with 30-minute stock reservation from cart', async () => {
    const reservedUntil = new Date(Date.now() + 30 * 60 * 1000);
    const ordersWithItems = [
      {
        id: 'order-1',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
        total: '700.00',
        discount: '800.00',
        items: [{ id: 'oi-1', orderId: 'order-1', title: 'Teclado Mecânico' }],
      },
    ];
    ordersRepositoryMock.createOrderWithStockReservation.mockResolvedValue({
      status: 'created',
      order: { id: 'order-1', reservedUntil },
    });
    usersServiceMock.getOrders.mockResolvedValue(ordersWithItems);
    usersServiceMock.getCart.mockResolvedValue([]);

    const result = await service.createOrder('user-1', {});

    expect(
      ordersRepositoryMock.createOrderWithStockReservation,
    ).toHaveBeenCalledWith({
      userId: 'user-1',
      requestedItems: undefined,
    });
    expect(result).toEqual({
      message:
        'Pedido criado com sucesso. Os itens ficarão reservados por 30 minutos aguardando pagamento.',
      orderId: 'order-1',
      reservedUntil,
      orders: ordersWithItems,
      cart: [],
    });
  });

  it('throws BadRequestException when stock is insufficient on createOrder', async () => {
    ordersRepositoryMock.createOrderWithStockReservation.mockResolvedValue({
      status: 'insufficient_stock',
      productId: 'prod-1',
      title: 'Teclado Mecânico',
      availableStock: 1,
      requestedQuantity: 3,
    });

    await expect(service.createOrder('user-1', {})).rejects.toThrow(
      BadRequestException,
    );
  });

  it('confirms order inside 30-minute window, commits reserved stock, and sends email to order owner', async () => {
    ordersRepositoryMock.confirmOrderWithStockCommit.mockResolvedValue({
      status: 'confirmed',
      userId: 'customer-1',
    });

    const confirmedOrders = [
      {
        id: 'order-1',
        userId: 'customer-1',
        status: 'finished',
        paymentMethod: 'pix',
        orderDate: '2026-12-02',
        total: '700.00',
        shipTax: '0.00',
        items: [{ title: 'Teclado Mecânico', quantity: 2, price: '350.00' }],
      },
    ];
    usersServiceMock.getOrders.mockResolvedValue(confirmedOrders);
    usersServiceMock.getCart.mockResolvedValue([]);
    usersServiceMock.getAccount.mockResolvedValue({
      id: 'customer-1',
      email: 'cliente@example.com',
      name: 'Maria',
    });

    const result = await service.confirmOrder('order-1', {
      paymentMethod: 'pix',
      orderDate: '2026-12-02',
    });

    expect(
      ordersRepositoryMock.confirmOrderWithStockCommit,
    ).toHaveBeenCalledWith('order-1', {
      paymentMethod: 'pix',
      shipAddress: undefined,
      orderDate: '2026-12-02',
      shipTax: undefined,
    });
    expect(usersServiceMock.getAccount).toHaveBeenCalledWith('customer-1');
    expect(mailServiceMock.sendOrderConfirmationEmail).toHaveBeenCalledWith(
      'cliente@example.com',
      {
        customerName: 'Maria',
        orderId: 'order-1',
        paymentMethod: 'pix',
        orderDate: '2026-12-02',
        items: [{ title: 'Teclado Mecânico', quantity: 2, price: '350.00' }],
        total: '700.00',
        shipTax: '0.00',
      },
    );
    expect(result).toEqual({
      message: 'Pedido atualizado com sucesso',
      orders: confirmedOrders,
      cart: [],
    });
  });

  it('throws ConflictException when confirmOrder hits an expired 30-minute reservation', async () => {
    ordersRepositoryMock.confirmOrderWithStockCommit.mockResolvedValue({
      status: 'expired',
    });

    await expect(
      service.confirmOrder('order-1', { paymentMethod: 'pix' }),
    ).rejects.toThrow(ConflictException);
  });

  it('allows canceling a pending order and returning reserved stock', async () => {
    ordersRepositoryMock.cancelOrderAndReleaseStock.mockResolvedValue({
      status: 'canceled',
    });
    usersServiceMock.getOrders.mockResolvedValue([
      { id: 'order-1', status: 'canceled' },
    ]);

    const result = await service.cancelOrder('user-1', 'order-1');
    expect(result.message).toBe(
      'Pedido cancelado e itens devolvidos ao estoque com sucesso',
    );

    ordersRepositoryMock.cancelOrderAndReleaseStock.mockResolvedValue({
      status: 'not_found',
    });
    await expect(service.cancelOrder('user-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('sweeps expired reservations on demand via sweepExpiredReservations without setInterval lifecycle hooks', async () => {
    ordersRepositoryMock.cancelExpiredPendingOrders.mockResolvedValue(2);

    expect('onModuleInit' in service).toBe(false);
    expect('onModuleDestroy' in service).toBe(false);

    const count = await service.sweepExpiredReservations();
    expect(count).toBe(2);
    expect(ordersRepositoryMock.cancelExpiredPendingOrders).toHaveBeenCalledTimes(
      1,
    );
  });

  it('rejects marking canceled or unpaid orders as shipped or delivered', async () => {
    ordersRepositoryMock.updateOrderFulfillment.mockResolvedValueOnce({
      status: 'canceled_order',
    });

    await expect(
      service.updateOrderFulfillmentAdmin('order-1', {
        fulfillmentStatus: 'shipped',
      }),
    ).rejects.toThrow(ConflictException);

    ordersRepositoryMock.updateOrderFulfillment.mockResolvedValueOnce({
      status: 'unpaid_order',
    });

    await expect(
      service.updateOrderFulfillmentAdmin('order-1', {
        fulfillmentStatus: 'delivered',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('sends shipped email only when fulfillmentStatus transitions to shipped', async () => {
    ordersRepositoryMock.updateOrderFulfillment.mockResolvedValueOnce({
      status: 'updated',
      previousFulfillmentStatus: 'processing',
      order: {
        id: 'order-1',
        userId: 'customer-1',
        fulfillmentStatus: 'shipped',
        trackingCode: 'BR123',
      },
    });

    await service.updateOrderFulfillmentAdmin('order-1', {
      fulfillmentStatus: 'shipped',
      trackingCode: 'BR123',
    });
    expect(mailServiceMock.sendOrderStatusEmail).toHaveBeenCalledTimes(1);

    mailServiceMock.sendOrderStatusEmail.mockClear();
    ordersRepositoryMock.updateOrderFulfillment.mockResolvedValueOnce({
      status: 'updated',
      previousFulfillmentStatus: 'shipped',
      order: {
        id: 'order-1',
        userId: 'customer-1',
        fulfillmentStatus: 'shipped',
        trackingCode: 'BR999',
      },
    });

    await service.updateOrderFulfillmentAdmin('order-1', {
      fulfillmentStatus: 'shipped',
      trackingCode: 'BR999',
    });
    expect(mailServiceMock.sendOrderStatusEmail).not.toHaveBeenCalled();

    ordersRepositoryMock.updateOrderFulfillment.mockResolvedValueOnce({
      status: 'updated',
      previousFulfillmentStatus: 'shipped',
      order: {
        id: 'order-1',
        userId: 'customer-1',
        fulfillmentStatus: 'delivered',
        trackingCode: 'BR999',
      },
    });

    await service.updateOrderFulfillmentAdmin('order-1', {
      fulfillmentStatus: 'delivered',
      trackingCode: 'BR999',
    });
    expect(mailServiceMock.sendOrderStatusEmail).not.toHaveBeenCalled();
  });
});
