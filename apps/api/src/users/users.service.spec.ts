import { ConflictException } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from './users.service.js';

function createSelectChain(rows: unknown[]) {
  return {
    from: vi.fn(() => ({
      where: vi.fn(() => ({
        limit: vi.fn().mockResolvedValue(rows),
      })),
      innerJoin: vi.fn(() => ({
        innerJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn().mockResolvedValue(rows),
          })),
        })),
      })),
    })),
  };
}

describe('UsersService', () => {
  let service: UsersService;
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersService, { provide: getDrizzleToken(), useValue: dbMock }],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates cart when missing and inserts cart_item linked to cartId in addToCart', async () => {
    const cartRow = [
      {
        id: 'prod-1',
        title: 'DualSense Edge',
        price: '1299.90',
        oldPrice: null,
        images: ['https://example.com/ctrl.png'],
        slug: 'dualsense-edge',
        quantity: 1,
      },
    ];
    const selectQueue: unknown[][] = [
      [{ id: 'prod-1' }],
      [],
      [{ id: 'cart-1' }],
      [],
      cartRow,
    ];

    dbMock.select = vi.fn(() => createSelectChain(selectQueue.shift() ?? []));

    const insertedPayloads: unknown[] = [];
    dbMock.insert = vi.fn(() => ({
      values: vi.fn((payload: unknown) => {
        insertedPayloads.push(payload);
        return {
          onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
        };
      }),
    }));

    const result = await service.addToCart('user-1', 'prod-1');

    expect(dbMock.insert).toHaveBeenCalledTimes(2);
    expect(insertedPayloads[0]).toEqual({ userId: 'user-1' });
    expect(insertedPayloads[1]).toEqual({
      cartId: 'cart-1',
      productId: 'prod-1',
      quantity: 1,
    });
    expect(result).toEqual({
      message: 'Produto adicionado ao carrinho com sucesso',
      cart: cartRow,
    });
  });

  it('throws ConflictException when product is already in the cart', async () => {
    const selectQueue: unknown[][] = [
      [{ id: 'prod-1' }],
      [{ id: 'cart-1' }],
      [{ id: 'item-1' }],
    ];
    dbMock.select = vi.fn(() => createSelectChain(selectQueue.shift() ?? []));

    await expect(service.addToCart('user-1', 'prod-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('queries user orders with nested items via Drizzle relational query', async () => {
    const mockOrders = [
      {
        id: 'order-1',
        userId: 'user-1',
        status: 'finished',
        total: '499.90',
        items: [
          {
            id: 'oi-1',
            orderId: 'order-1',
            productId: 'prod-1',
            title: 'Headset Pro',
            price: '499.90',
            quantity: 1,
          },
        ],
      },
    ];
    const findManyMock = vi.fn().mockResolvedValue(mockOrders);
    dbMock.query = {
      orders: {
        findMany: findManyMock,
      },
    };

    const result = await service.getOrders('user-1');

    expect(findManyMock).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      orderBy: { createdAt: 'desc' },
      with: { items: true },
    });
    expect(result).toEqual(mockOrders);
  });

  it('moves favorite product into user cart inside a transaction', async () => {
    const cartRow = [
      {
        id: 'prod-1',
        title: 'Monitor OLED',
        price: '3999.00',
        oldPrice: null,
        images: [],
        slug: 'monitor-oled',
        quantity: 1,
      },
    ];
    const favoritesRow: unknown[] = [];

    const topSelectQueue: unknown[][] = [
      [{ id: 'prod-1' }],
      cartRow,
      favoritesRow,
    ];
    dbMock.select = vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue(topSelectQueue.shift() ?? []),
        })),
        innerJoin: vi.fn(() => ({
          where: vi.fn(() => ({
            orderBy: vi.fn().mockResolvedValue(topSelectQueue.shift() ?? []),
          })),
          innerJoin: vi.fn(() => ({
            where: vi.fn(() => ({
              orderBy: vi.fn().mockResolvedValue(topSelectQueue.shift() ?? []),
            })),
          })),
        })),
      })),
    }));

    const txSelectQueue: unknown[][] = [[{ id: 'cart-1' }], []];
    const txInserted: unknown[] = [];
    const txDeleteMock = vi.fn(() => ({
      where: vi.fn().mockResolvedValue(undefined),
    }));
    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      insert: vi.fn(() => ({
        values: vi.fn((payload: unknown) => {
          txInserted.push(payload);
          return Promise.resolve(undefined);
        }),
      })),
      delete: txDeleteMock,
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await service.moveFavoriteToCart('user-1', 'prod-1');

    expect(txInserted).toEqual([
      { cartId: 'cart-1', productId: 'prod-1', quantity: 1 },
    ]);
    expect(txDeleteMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      message: 'Produto movido para o carrinho com sucesso',
      cart: cartRow,
      favorites: favoritesRow,
    });
  });
});
