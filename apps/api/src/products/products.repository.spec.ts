import { getDrizzleToken } from '@nestjs/drizzle';
import { Test, TestingModule } from '@nestjs/testing';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { ProductsRepository } from './products.repository.js';

function createSelectChain(rows: unknown[]) {
  const forResult = vi.fn(() => Promise.resolve(rows));
  const limitResult = Object.assign(Promise.resolve(rows), {
    for: forResult,
  });
  const whereResult = Object.assign(Promise.resolve(rows), {
    limit: vi.fn(() => limitResult),
    for: forResult,
  });

  return {
    from: vi.fn(() => ({
      where: vi.fn(() => whereResult),
      innerJoin: vi.fn(() => ({
        where: vi.fn(() => whereResult),
      })),
    })),
  };
}

describe('ProductsRepository', () => {
  let repository: ProductsRepository;
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsRepository,
        { provide: getDrizzleToken(), useValue: dbMock },
      ],
    }).compile();

    repository = module.get<ProductsRepository>(ProductsRepository);
  });

  it('builds inStock=true and inStock=false using stockQuantity directly (without subtracting reservedQuantity)', () => {
    const buildWhereClause = (
      repository as unknown as {
        buildWhereClause: (q: { inStock?: boolean }) => SQL | undefined;
      }
    ).buildWhereClause.bind(repository);
    const dialect = new PgDialect();

    const inStockTrueSql = dialect.sqlToQuery(
      buildWhereClause({ inStock: true })!,
    ).sql;
    const inStockFalseSql = dialect.sqlToQuery(
      buildWhereClause({ inStock: false })!,
    ).sql;

    expect(inStockTrueSql).toContain('"products"."stock_quantity" >');
    expect(inStockTrueSql).not.toContain('reserved_quantity');
    expect(inStockFalseSql).toContain('"products"."stock_quantity" <=');
    expect(inStockFalseSql).not.toContain('reserved_quantity');
  });

  it('blocks deleteByIdSafely when product has reservedQuantity > 0', async () => {
    const txSelectQueue: unknown[][] = [
      [{ id: 'prod-1', reservedQuantity: 2 }],
    ];
    const deleteFn = vi.fn();
    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      delete: deleteFn,
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await repository.deleteByIdSafely('prod-1');

    expect(result).toBe('has_active_reservations');
    expect(deleteFn).not.toHaveBeenCalled();
  });

  it('blocks deleteByIdSafely when product is referenced by pending order_items', async () => {
    const txSelectQueue: unknown[][] = [
      [{ id: 'prod-1', reservedQuantity: 0 }],
      [{ id: 'oi-1' }],
    ];
    const deleteFn = vi.fn();
    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      delete: deleteFn,
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await repository.deleteByIdSafely('prod-1');

    expect(result).toBe('has_active_reservations');
    expect(deleteFn).not.toHaveBeenCalled();
  });

  it('deletes product in deleteByIdSafely when there are no reservations or pending order items', async () => {
    const txSelectQueue: unknown[][] = [
      [{ id: 'prod-1', reservedQuantity: 0 }],
      [],
    ];
    const deleteWhere = vi.fn().mockResolvedValue(undefined);
    const txMock = {
      select: vi.fn(() => createSelectChain(txSelectQueue.shift() ?? [])),
      delete: vi.fn(() => ({ where: deleteWhere })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await repository.deleteByIdSafely('prod-1');

    expect(result).toBe('deleted');
    expect(deleteWhere).toHaveBeenCalledTimes(1);
  });

  it('includes deterministic asc(products.id) tie-breaker in all buildOrderBy variants', () => {
    const buildOrderBy = (
      repository as unknown as {
        buildOrderBy: (sort?: string) => SQL[];
      }
    ).buildOrderBy.bind(repository);
    const dialect = new PgDialect();

    for (const sort of [
      'newest',
      'price_asc',
      'price_desc',
      'most_viewed',
      'best_rated',
    ]) {
      const clauses = buildOrderBy(sort);
      expect(clauses).toHaveLength(2);
      const tieBreakerSql = dialect.sqlToQuery(clauses[1]).sql;
      expect(tieBreakerSql).toContain('"products"."id" asc');
    }
  });

  it('searchWithComments searches description as well and applies default limit of 50', async () => {
    const limitMock = vi.fn().mockResolvedValue([]);
    const orderByMock = vi.fn(() => ({ limit: limitMock }));
    const whereMock = vi.fn(() => ({ orderBy: orderByMock }));
    let capturedWhereSql = '';
    const dialect = new PgDialect();

    dbMock.select = vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn((condition: SQL) => {
          capturedWhereSql = dialect.sqlToQuery(condition).sql;
          return whereMock();
        }),
      })),
    }));

    await repository.searchWithComments('rgb');

    expect(capturedWhereSql).toContain('"products"."description" ilike');
    expect(limitMock).toHaveBeenCalledWith(50);
  });

  it('locks product row with FOR UPDATE inside transaction when updating stockQuantity', async () => {
    const forMock = vi.fn().mockResolvedValue([{ id: 'prod-1' }]);
    const txSelectLimit = vi.fn(() => ({ for: forMock }));
    const txUpdateReturning = vi
      .fn()
      .mockResolvedValue([{ id: 'prod-1', stockQuantity: 15 }]);

    const txMock = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: txSelectLimit,
          })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: txUpdateReturning,
          })),
        })),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const updated = await repository.update('prod-1', { stockQuantity: 15 });

    expect(dbMock.transaction).toHaveBeenCalledTimes(1);
    expect(forMock).toHaveBeenCalledWith('update');
    expect(updated).toEqual({ id: 'prod-1', stockQuantity: 15 });
  });
});
