import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import { UsersRepository } from './users.repository.js';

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

describe('UsersRepository', () => {
  let repository: UsersRepository;
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersRepository,
        { provide: getDrizzleToken(), useValue: dbMock },
      ],
    }).compile();

    repository = module.get<UsersRepository>(UsersRepository);
  });

  it('creates cart when missing in getOrCreateCartId and returns id', async () => {
    const selectQueue: unknown[][] = [[], [{ id: 'cart-1' }]];
    dbMock.select = vi.fn(() => createSelectChain(selectQueue.shift() ?? []));

    const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoNothing }));
    dbMock.insert = vi.fn(() => ({ values }));

    const cartId = await repository.getOrCreateCartId('user-1');

    expect(cartId).toBe('cart-1');
    expect(values).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(onConflictDoNothing).toHaveBeenCalledTimes(1);
  });

  it('creates favorites container when missing in getOrCreateFavoriteId and returns id', async () => {
    const selectQueue: unknown[][] = [[], [{ id: 'fav-1' }]];
    dbMock.select = vi.fn(() => createSelectChain(selectQueue.shift() ?? []));

    const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoNothing }));
    dbMock.insert = vi.fn(() => ({ values }));

    const favoriteId = await repository.getOrCreateFavoriteId('user-1');

    expect(favoriteId).toBe('fav-1');
    expect(values).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(onConflictDoNothing).toHaveBeenCalledTimes(1);
  });

  it('queries user orders with nested items via Drizzle relational query', async () => {
    const mockOrders = [{ id: 'order-1', items: [{ id: 'oi-1' }] }];
    const findMany = vi.fn().mockResolvedValue(mockOrders);
    dbMock.query = { orders: { findMany } };

    const result = await repository.findOrdersWithItemsByUserId('user-1');

    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      orderBy: { createdAt: 'desc' },
      with: { items: true },
    });
    expect(result).toEqual(mockOrders);
  });

  it('locks product row and adds cart item safely when stock is sufficient', async () => {
    const txSelectQueue: unknown[][] = [
      [], // expired pending orders sweep
      [{ id: 'prod-1', title: 'Mouse Pro', stockQuantity: 5 }], // product FOR UPDATE
      [{ id: 'cart-1' }], // cart lookup
      [], // existing cart item check
    ];
    const insertedValues: unknown[] = [];

    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      insert: vi.fn(() => ({
        values: vi.fn((payload: unknown) => {
          insertedValues.push(payload);
          return Promise.resolve(undefined);
        }),
      })),
    };

    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.addCartItemSafely('user-1', 'prod-1', 3);

    expect(outcome).toEqual({ status: 'added' });
    expect(insertedValues).toEqual([
      { cartId: 'cart-1', productId: 'prod-1', quantity: 3 },
    ]);
  });

  it('rejects addCartItemSafely when requested quantity exceeds stockQuantity', async () => {
    const txSelectQueue: unknown[][] = [
      [], // expired pending orders sweep
      [{ id: 'prod-1', title: 'Mouse Pro', stockQuantity: 1 }], // product FOR UPDATE
      [{ id: 'cart-1' }], // cart lookup
      [], // existing cart item check
    ];
    const insertFn = vi.fn();

    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      insert: insertFn,
    };

    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.addCartItemSafely('user-1', 'prod-1', 2);

    expect(outcome).toEqual({
      status: 'insufficient_stock',
      title: 'Mouse Pro',
      availableStock: 1,
    });
    expect(insertFn).not.toHaveBeenCalled();
  });

  it('moves favorite product from favorites into cart inside transaction with stock check', async () => {
    const txSelectQueue: unknown[][] = [
      [], // expired pending orders sweep
      [{ id: 'prod-1', title: 'Monitor OLED', stockQuantity: 4 }], // product FOR UPDATE
      [{ id: 'cart-1' }], // cart lookup
      [], // alreadyInCart
      [{ id: 'fav-1' }], // favorites lookup
    ];
    const insertedValues: unknown[] = [];
    const deleteWhere = vi.fn().mockResolvedValue(undefined);

    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      insert: vi.fn(() => ({
        values: vi.fn((payload: unknown) => {
          insertedValues.push(payload);
          return Promise.resolve(undefined);
        }),
      })),
      delete: vi.fn(() => ({ where: deleteWhere })),
    };

    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.moveFavoriteToCart('user-1', 'prod-1');

    expect(outcome).toEqual({ status: 'added' });
    expect(insertedValues).toEqual([
      { cartId: 'cart-1', productId: 'prod-1', quantity: 1 },
    ]);
    expect(deleteWhere).toHaveBeenCalledTimes(1);
  });
});
