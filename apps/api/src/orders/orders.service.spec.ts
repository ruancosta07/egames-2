import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import { MailService } from '../common/services/mail.service.js';
import { UsersService } from '../users/users.service.js';
import { OrdersService } from './orders.service.js';

describe('OrdersService', () => {
  let service: OrdersService;
  let dbMock: Record<string, any>;
  let usersServiceMock: {
    getCart: ReturnType<typeof vi.fn>;
    getOrders: ReturnType<typeof vi.fn>;
  };
  let mailServiceMock: {
    sendOrderConfirmationEmail: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    dbMock = {};
    usersServiceMock = {
      getCart: vi.fn().mockResolvedValue([]),
      getOrders: vi.fn().mockResolvedValue([]),
    };
    mailServiceMock = {
      sendOrderConfirmationEmail: vi.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getDrizzleToken(), useValue: dbMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: MailService, useValue: mailServiceMock },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates an order and links order_items to the user order', async () => {
    usersServiceMock.getCart.mockResolvedValue([
      {
        id: 'prod-1',
        title: 'Teclado Mecânico',
        price: '350.00',
        oldPrice: '400.00',
        images: ['https://example.com/kb.png'],
        slug: 'teclado-mecanico',
        quantity: 2,
      },
    ]);
    const ordersWithItems = [
      {
        id: 'order-1',
        userId: 'user-1',
        status: 'pending',
        total: '700.00',
        discount: '800.00',
        items: [{ id: 'oi-1', orderId: 'order-1', title: 'Teclado Mecânico' }],
      },
    ];
    usersServiceMock.getOrders.mockResolvedValue(ordersWithItems);

    const insertedOrderPayloads: unknown[] = [];
    const insertedItemsPayloads: unknown[] = [];
    let insertCall = 0;
    const txMock = {
      insert: vi.fn(() => ({
        values: vi.fn((payload: unknown) => {
          insertCall += 1;
          if (insertCall === 1) {
            insertedOrderPayloads.push(payload);
            return {
              returning: vi.fn().mockResolvedValue([{ id: 'order-1' }]),
            };
          }
          insertedItemsPayloads.push(payload);
          return Promise.resolve(undefined);
        }),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await service.createOrder('user-1', {});

    expect(insertedOrderPayloads[0]).toEqual({
      userId: 'user-1',
      status: 'pending',
      total: '700.00',
      discount: '800.00',
    });
    expect(insertedItemsPayloads[0]).toEqual([
      {
        orderId: 'order-1',
        productId: 'prod-1',
        title: 'Teclado Mecânico',
        price: '350.00',
        oldPrice: '400.00',
        images: ['https://example.com/kb.png'],
        slug: 'teclado-mecanico',
        quantity: 2,
      },
    ]);
    expect(result).toEqual({
      message: 'Pedido finalizado com sucesso',
      orderId: 'order-1',
      orders: ordersWithItems,
      cart: [
        {
          id: 'prod-1',
          title: 'Teclado Mecânico',
          price: '350.00',
          oldPrice: '400.00',
          images: ['https://example.com/kb.png'],
          slug: 'teclado-mecanico',
          quantity: 2,
        },
      ],
    });
  });

  it('confirms order, clears cart_items by user cart id, and sends confirmation email', async () => {
    dbMock.select = vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([{ id: 'order-1', userId: 'user-1' }]),
        })),
      })),
    }));

    const updateWhereMock = vi.fn().mockResolvedValue(undefined);
    const deleteWhereMock = vi.fn().mockResolvedValue(undefined);
    const txMock = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: updateWhereMock,
        })),
      })),
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn().mockResolvedValue([{ id: 'cart-1' }]),
          })),
        })),
      })),
      delete: vi.fn(() => ({
        where: deleteWhereMock,
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const confirmedOrders = [
      {
        id: 'order-1',
        userId: 'user-1',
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

    const result = await service.confirmOrder(
      {
        id: 'user-1',
        email: 'ruan@example.com',
        name: 'Ruan',
        role: 'client',
      },
      'order-1',
      { paymentMethod: 'pix', orderDate: '2026-12-02' },
    );

    expect(updateWhereMock).toHaveBeenCalledTimes(1);
    expect(deleteWhereMock).toHaveBeenCalledTimes(1);
    expect(mailServiceMock.sendOrderConfirmationEmail).toHaveBeenCalledWith(
      'ruan@example.com',
      {
        customerName: 'Ruan',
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
});
