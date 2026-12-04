import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import { OrdersRepository } from './orders.repository.js';

function createSelectChain(rows: unknown[]) {
  const forResult = vi.fn(() => Promise.resolve(rows));
  const limitResult = Object.assign(Promise.resolve(rows), {
    for: forResult,
  });
  const whereResult = Object.assign(Promise.resolve(rows), {
    limit: vi.fn(() => limitResult),
    for: forResult,
    orderBy: vi.fn(() =>
      Object.assign(Promise.resolve(rows), {
        limit: vi.fn(() => limitResult),
        for: forResult,
      }),
    ),
  });

  return {
    from: vi.fn(() => ({
      where: vi.fn(() => whereResult),
    })),
  };
}

describe('OrdersRepository', () => {
  let repository: OrdersRepository;
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersRepository,
        { provide: getDrizzleToken(), useValue: dbMock },
      ],
    }).compile();

    repository = module.get<OrdersRepository>(OrdersRepository);
  });

  it('reserves product stock, aggregates duplicate items, sets 30m expiration, and creates order inside a transaction', async () => {
    const now = new Date('2026-12-04T03:00:00.000Z');
    const lockedProducts = [
      {
        id: 'prod-1',
        title: 'Mouse Gamer',
        price: '250.00',
        oldPrice: '300.00',
        images: [],
        slug: 'mouse-gamer',
        stockQuantity: 10,
        reservedQuantity: 0,
      },
    ];
    const selectQueue: unknown[][] = [
      [], // expired reservation sweep
      lockedProducts, // products FOR UPDATE
    ];
    const updatedPayloads: unknown[] = [];
    const insertedPayloads: unknown[] = [];
    let insertCount = 0;

    const txMock = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      update: vi.fn(() => ({
        set: vi.fn((payload: unknown) => {
          updatedPayloads.push(payload);
          return {
            where: vi.fn(() => ({
              returning: vi.fn().mockResolvedValue([{ id: 'prod-1' }]),
            })),
          };
        }),
      })),
      insert: vi.fn(() => ({
        values: vi.fn((payload: unknown) => {
          insertCount += 1;
          insertedPayloads.push(payload);
          if (insertCount === 1) {
            return {
              returning: vi.fn().mockResolvedValue([
                {
                  id: 'order-1',
                  reservedUntil: new Date(now.getTime() + 30 * 60 * 1000),
                },
              ]),
            };
          }
          return Promise.resolve(undefined);
        }),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await repository.createOrderWithStockReservation({
      userId: 'user-1',
      // Duplicate productId split must be aggregated safely (1 + 2 = 3)
      requestedItems: [
        { productId: 'prod-1', quantity: 1 },
        { productId: 'prod-1', quantity: 2 },
      ],
      now,
    });

    expect(result).toEqual({
      status: 'created',
      order: {
        id: 'order-1',
        reservedUntil: new Date('2026-12-04T03:30:00.000Z'),
      },
    });
    expect(updatedPayloads).toHaveLength(1);
    expect(insertedPayloads[0]).toEqual({
      userId: 'user-1',
      status: 'pending',
      total: '750.00',
      discount: '900.00',
      reservedUntil: new Date('2026-12-04T03:30:00.000Z'),
    });
    expect(insertedPayloads[1]).toEqual([
      {
        orderId: 'order-1',
        productId: 'prod-1',
        title: 'Mouse Gamer',
        price: '250.00',
        oldPrice: '300.00',
        images: [],
        slug: 'mouse-gamer',
        quantity: 3,
      },
    ]);
  });

  it('rejects order creation when aggregated quantity exceeds available stock', async () => {
    const lockedProducts = [
      {
        id: 'prod-1',
        title: 'Mouse Gamer',
        price: '250.00',
        oldPrice: null,
        images: [],
        slug: 'mouse-gamer',
        stockQuantity: 2,
      },
    ];
    const selectQueue: unknown[][] = [[], lockedProducts];
    const insertFn = vi.fn();

    const txMock = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      insert: insertFn,
      update: vi.fn(),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await repository.createOrderWithStockReservation({
      userId: 'user-1',
      requestedItems: [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-1', quantity: 2 },
      ],
    });

    expect(result).toEqual({
      status: 'insufficient_stock',
      productId: 'prod-1',
      title: 'Mouse Gamer',
      availableStock: 2,
      requestedQuantity: 4,
    });
    expect(insertFn).not.toHaveBeenCalled();
  });

  it('commits reservation, recalculates server total, marks finished, and clears cart inside confirmOrderWithStockCommit', async () => {
    const now = new Date('2026-12-04T03:10:00.000Z');
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-1',
          status: 'pending',
          reservedUntil: new Date('2026-12-04T03:30:00.000Z'),
        },
      ],
      [
        {
          productId: 'prod-1',
          price: '250.00',
          oldPrice: '300.00',
          quantity: 2,
        },
      ],
      [{ id: 'prod-1' }], // products FOR UPDATE
      [{ id: 'cart-1' }], // user cart lookup
    ];
    const updatePayloads: unknown[] = [];
    const deleteWhere = vi.fn().mockResolvedValue(undefined);

    const txMock = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      update: vi.fn(() => ({
        set: vi.fn((payload: unknown) => {
          updatePayloads.push(payload);
          return {
            where: vi.fn().mockResolvedValue(undefined),
          };
        }),
      })),
      delete: vi.fn(() => ({ where: deleteWhere })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.confirmOrderWithStockCommit(
      'order-1',
      'user-1',
      { paymentMethod: 'pix', shipTax: '20.00' },
      now,
    );

    expect(outcome).toEqual({ status: 'confirmed' });
    expect(updatePayloads[1]).toMatchObject({
      status: 'finished',
      reservedUntil: null,
      paymentMethod: 'pix',
      total: '520.00',
      discount: '600.00',
      shipTax: '20.00',
    });
    expect(deleteWhere).toHaveBeenCalledTimes(1);
  });

  it('cancels expired pending order and returns reserved stock back to available stock on confirm past 30m', async () => {
    const now = new Date('2026-12-04T03:35:00.000Z');
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-1',
          status: 'pending',
          reservedUntil: new Date('2026-12-04T03:30:00.000Z'),
        },
      ],
      [{ productId: 'prod-1', quantity: 2 }], // orderItems
      [{ id: 'prod-1' }], // products FOR UPDATE
    ];
    const updatePayloads: unknown[] = [];

    const txMock = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      update: vi.fn(() => ({
        set: vi.fn((payload: unknown) => {
          updatePayloads.push(payload);
          return {
            where: vi.fn().mockResolvedValue(undefined),
          };
        }),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.confirmOrderWithStockCommit(
      'order-1',
      'user-1',
      { paymentMethod: 'pix' },
      now,
    );

    expect(outcome).toEqual({ status: 'expired' });
    expect(updatePayloads[0]).toMatchObject({
      status: 'canceled',
      reservedUntil: null,
      cancelReason: 'Tempo limite de pagamento (30 minutos) expirado',
    });
    expect(updatePayloads).toHaveLength(2); // order cancel + stock restoration
  });

  it('automatically cancels expired pending orders in batch and restores stock', async () => {
    const selectQueue: unknown[][] = [
      [{ id: 'order-exp-1' }, { id: 'order-exp-2' }], // expired orders FOR UPDATE SKIP LOCKED
      [
        { productId: 'prod-1', quantity: 2 },
        { productId: 'prod-2', quantity: 1 },
      ], // order items
      [{ id: 'prod-1' }, { id: 'prod-2' }], // products FOR UPDATE
    ];
    const updatePayloads: unknown[] = [];

    const txMock = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      update: vi.fn(() => ({
        set: vi.fn((payload: unknown) => {
          updatePayloads.push(payload);
          return {
            where: vi.fn().mockResolvedValue(undefined),
          };
        }),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const canceledCount = await repository.cancelExpiredPendingOrders();

    expect(canceledCount).toBe(2);
    expect(updatePayloads[0]).toMatchObject({
      status: 'canceled',
      reservedUntil: null,
      cancelReason: 'Tempo limite de pagamento (30 minutos) expirado',
    });
    // 1 batch order update + 2 product stock restoration updates
    expect(updatePayloads).toHaveLength(3);
  });
});
