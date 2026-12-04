import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import { ListsRepository } from './lists.repository.js';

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

describe('ListsRepository', () => {
  let repository: ListsRepository;
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListsRepository,
        { provide: getDrizzleToken(), useValue: dbMock },
      ],
    }).compile();

    repository = module.get<ListsRepository>(ListsRepository);
  });

  it('queries user lists with nested items and products via Drizzle relational query', async () => {
    const mockLists = [
      {
        id: 'list-1',
        userId: 'user-1',
        name: 'Lista de PC',
        description: 'Setup 2026',
        items: [
          {
            id: 'li-1',
            listId: 'list-1',
            productId: 'prod-1',
            quantity: 1,
            product: { id: 'prod-1', title: 'RTX 5070' },
          },
        ],
      },
    ];
    const findMany = vi.fn().mockResolvedValue(mockLists);
    dbMock.query = { userLists: { findMany } };

    const result = await repository.findAllByUserId('user-1');

    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      orderBy: { createdAt: 'desc' },
      with: {
        items: {
          with: {
            product: true,
          },
        },
      },
    });
    expect(result).toEqual(mockLists);
  });

  it('adds list items into user cart inside a transaction after verifying product stock', async () => {
    const itemsRows = [
      { productId: 'prod-1', quantity: 2 },
      { productId: 'prod-2', quantity: 1 },
    ];
    const lockedProducts = [
      { id: 'prod-1', title: 'SSD NVMe', stockQuantity: 5 },
      { id: 'prod-2', title: 'RTX 5070', stockQuantity: 2 },
    ];
    const txSelectQueue: unknown[][] = [
      [], // expired reservation sweep
      itemsRows, // userListItems
      lockedProducts, // products FOR UPDATE
      [{ id: 'cart-1' }], // userCart
    ];
    const insertedValues: unknown[] = [];
    const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);

    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      insert: vi.fn(() => ({
        values: vi.fn((payload: unknown) => {
          insertedValues.push(payload);
          return { onConflictDoNothing };
        }),
      })),
    };

    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.addListItemsToCart('user-1', 'list-1');

    expect(outcome).toEqual({ status: 'added', count: 2 });
    expect(insertedValues[0]).toEqual([
      { cartId: 'cart-1', productId: 'prod-1', quantity: 2 },
      { cartId: 'cart-1', productId: 'prod-2', quantity: 1 },
    ]);
    expect(onConflictDoNothing).toHaveBeenCalledTimes(1);
  });

  it('rejects addListItemsToCart when any product lacks sufficient stock', async () => {
    const itemsRows = [{ productId: 'prod-1', quantity: 3 }];
    const lockedProducts = [
      { id: 'prod-1', title: 'SSD NVMe', stockQuantity: 1 },
    ];
    const txSelectQueue: unknown[][] = [[], itemsRows, lockedProducts];
    const insertFn = vi.fn();

    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      insert: insertFn,
    };

    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const outcome = await repository.addListItemsToCart('user-1', 'list-1');

    expect(outcome).toEqual({
      status: 'insufficient_stock',
      title: 'SSD NVMe',
      availableStock: 1,
    });
    expect(insertFn).not.toHaveBeenCalled();
  });
});
