import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentsRepository } from './payments.repository.js';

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

describe('PaymentsRepository', () => {
  let repository: PaymentsRepository;
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsRepository,
        { provide: getDrizzleToken(), useValue: dbMock },
      ],
    }).compile();

    repository = module.get<PaymentsRepository>(PaymentsRepository);
  });

  it('computes real discount in integer cents and selectively decrements/removes only ordered cart items', async () => {
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-1',
          userId: 'user-1',
          status: 'pending',
          paymentStatus: 'awaiting_payment',
          paymentMethod: 'pix',
          orderDate: null,
        },
      ],
      [
        {
          productId: 'prod-1',
          price: '19.90',
          oldPrice: '29.99',
          quantity: 2,
        },
      ],
      [{ id: 'prod-1' }], // lockAndCommitReservedStockInTx
      [{ id: 'cart-1' }], // user cart lookup
      [
        {
          id: 'pay-1',
          status: 'awaiting_payment',
          paidAt: null,
          stripePaymentIntentId: null,
          stripeChargeId: null,
          installmentsCount: 1,
        },
      ], // findTargetPaymentForOrderInTx
    ];
    const updatePayloads: unknown[] = [];
    // Simulate cart has MORE quantity than ordered (e.g., user added extra item after order creation)
    const deleteWhere = vi.fn(() => ({
      returning: vi.fn().mockResolvedValue([]),
    }));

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

    const result = await repository.markOrderPaidFromStripe({
      orderId: 'order-1',
      stripeCheckoutSessionId: 'cs_123',
      paymentMethod: 'pix',
      amountPaid: '34.80',
      extraDiscountCents: 500, // e.g., R$ 5.00 coupon/PIX discount
    });

    expect(result).toEqual({ confirmed: true, userId: 'user-1' });
    // (29.99 - 19.90) * 2 = 20.18 + 5.00 = 25.18
    expect(updatePayloads[1]).toMatchObject({
      status: 'finished',
      paymentStatus: 'paid',
      fulfillmentStatus: 'processing',
      discount: '25.18',
      total: '34.80',
    });
    // 1 stock commit + 1 order update + 1 selective cart_items quantity decrement + 1 payment update
    expect(updatePayloads).toHaveLength(4);
    expect(deleteWhere).toHaveBeenCalledTimes(1);
  });

  it('reactivates a canceled order on late payment when stock is sufficient', async () => {
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-canceled',
          userId: 'user-1',
          status: 'canceled',
          paymentStatus: 'failed',
          paymentMethod: 'boleto',
          orderDate: null,
        },
      ],
      [
        {
          productId: 'prod-1',
          price: '100.00',
          oldPrice: null,
          quantity: 2,
        },
      ],
      [{ id: 'prod-1', stockQuantity: 5 }], // locked products
      [], // no cart
      [
        {
          id: 'pay-1',
          status: 'awaiting_payment',
          paidAt: null,
          stripePaymentIntentId: null,
          stripeChargeId: null,
          installmentsCount: 1,
        },
      ],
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

    const result = await repository.markOrderPaidFromStripe({
      orderId: 'order-canceled',
      stripePaymentIntentId: 'pi_late',
      stripeChargeId: 'ch_late',
      paymentMethod: 'boleto',
    });

    expect(result).toEqual({ confirmed: true, userId: 'user-1' });
    expect(updatePayloads[1]).toMatchObject({
      status: 'finished',
      paymentStatus: 'paid',
      canceledAt: null,
      cancelReason: null,
    });
    expect(updatePayloads[2]).toMatchObject({
      status: 'paid',
      stripePaymentIntentId: 'pi_late',
      stripeChargeId: 'ch_late',
    });
  });

  it('returns stockUnavailable without confirming when late payment arrives on canceled order lacking stock', async () => {
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-canceled',
          userId: 'user-1',
          status: 'canceled',
          paymentStatus: 'failed',
        },
      ],
      [{ productId: 'prod-1', price: '100.00', oldPrice: null, quantity: 3 }],
      [{ id: 'prod-1', stockQuantity: 1 }], // insufficient stock
      [
        {
          id: 'pay-1',
          status: 'failed',
          paidAt: null,
          stripePaymentIntentId: null,
          stripeChargeId: null,
          installmentsCount: 1,
        },
      ],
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

    const result = await repository.markOrderPaidFromStripe({
      orderId: 'order-canceled',
      stripePaymentIntentId: 'pi_late_no_stock',
    });

    expect(result).toEqual({
      confirmed: false,
      stockUnavailable: true,
      userId: 'user-1',
    });
    expect(
      updatePayloads.some(
        (p) => (p as { status?: string }).status === 'finished',
      ),
    ).toBe(false);
  });

  it('backfills stripePaymentIntentId and stripeChargeId when order is already finished and paid', async () => {
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-paid',
          userId: 'user-1',
          status: 'finished',
          paymentStatus: 'paid',
        },
      ],
      [], // by intent
      [], // awaiting_payment
      [
        {
          id: 'pay-1',
          status: 'paid',
          paidAt: new Date('2026-01-01T00:00:00Z'),
          stripePaymentIntentId: null,
          stripeChargeId: null,
          installmentsCount: 1,
        },
      ],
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

    const result = await repository.markOrderPaidFromStripe({
      orderId: 'order-paid',
      stripePaymentIntentId: 'pi_backfill',
      stripeChargeId: 'ch_backfill',
    });

    expect(result).toEqual({ confirmed: false, userId: 'user-1' });
    expect(updatePayloads[0]).toMatchObject({
      stripePaymentIntentId: 'pi_backfill',
      stripeChargeId: 'ch_backfill',
    });
  });

  it('persists normalized couponCode on orders and increments coupons.usedCount inside the transaction', async () => {
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-coupon',
          userId: 'user-1',
          status: 'pending',
          paymentStatus: 'awaiting_payment',
          paymentMethod: 'card',
          orderDate: null,
        },
      ],
      [{ productId: 'prod-1', price: '100.00', oldPrice: null, quantity: 1 }],
      [{ id: 'prod-1' }], // lockAndCommitReservedStockInTx
      [], // no cart
      [
        {
          id: 'pay-1',
          status: 'awaiting_payment',
          paidAt: null,
          stripePaymentIntentId: null,
          stripeChargeId: null,
          installmentsCount: 1,
        },
      ],
    ];
    const updateCalls: Array<{ table: unknown; payload: unknown }> = [];

    const txMock = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      update: vi.fn((table: unknown) => ({
        set: vi.fn((payload: unknown) => {
          updateCalls.push({ table, payload });
          return {
            where: vi.fn().mockResolvedValue(undefined),
          };
        }),
      })),
    };

    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await repository.markOrderPaidFromStripe({
      orderId: 'order-coupon',
      stripeCheckoutSessionId: 'cs_coupon',
      couponCode: '  egames10  ',
      extraDiscountCents: 1000,
    });

    expect(result).toEqual({ confirmed: true, userId: 'user-1' });
    // Order update includes normalized couponCode
    expect(updateCalls[1].payload).toMatchObject({
      status: 'finished',
      paymentStatus: 'paid',
      couponCode: 'EGAMES10',
      discount: '10.00',
    });
    // 1 stock commit + 1 order update + 1 payment update + 1 coupons.usedCount increment
    expect(updateCalls).toHaveLength(4);
    expect(updateCalls[3].payload).toMatchObject({
      usedCount: expect.anything(),
      updatedAt: expect.any(Date),
    });
  });

  it('does not increment coupon usage when late payment fails with stockUnavailable', async () => {
    const selectQueue: unknown[][] = [
      [
        {
          id: 'order-canceled',
          userId: 'user-1',
          status: 'canceled',
          paymentStatus: 'failed',
        },
      ],
      [{ productId: 'prod-1', price: '100.00', oldPrice: null, quantity: 3 }],
      [{ id: 'prod-1', stockQuantity: 1 }], // insufficient stock
      [
        {
          id: 'pay-1',
          status: 'failed',
          paidAt: null,
          stripePaymentIntentId: null,
          stripeChargeId: null,
          installmentsCount: 1,
        },
      ],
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

    const result = await repository.markOrderPaidFromStripe({
      orderId: 'order-canceled',
      stripePaymentIntentId: 'pi_late_no_stock',
      couponCode: 'EGAMES10',
    });

    expect(result).toEqual({
      confirmed: false,
      stockUnavailable: true,
      userId: 'user-1',
    });
    // Only the payment backfill/metadata update runs; no order finish and no coupon increment
    expect(updatePayloads).toHaveLength(1);
    expect(
      updatePayloads.some((p) => 'usedCount' in (p as Record<string, unknown>)),
    ).toBe(false);
  });
});
