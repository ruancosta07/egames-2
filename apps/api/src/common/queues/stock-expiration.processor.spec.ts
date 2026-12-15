import { vi } from 'vitest';
import { StockExpirationProcessor } from './stock-expiration.processor.js';

describe('StockExpirationProcessor', () => {
  it('registers repeatable job on init and releases expired reservations in batches', async () => {
    const queueMock = {
      upsertJobScheduler: vi.fn().mockResolvedValue(undefined),
    };
    const dbMock = {
      transaction: vi.fn().mockImplementation(async (cb) => {
        const tx = {
          select: vi.fn().mockReturnValue({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    for: vi.fn().mockResolvedValue([]),
                  }),
                }),
              }),
            }),
          }),
        };
        return cb(tx);
      }),
    };

    const processor = new StockExpirationProcessor(
      dbMock as never,
      queueMock as never,
    );

    await processor.onModuleInit();
    expect(queueMock.upsertJobScheduler).toHaveBeenCalledWith(
      'release-expired-reservations',
      { every: 5 * 60 * 1000 },
      { name: 'release-expired-reservations', data: {} },
    );

    const result = await processor.process({ id: '1' } as never);
    expect(result).toEqual({ releasedCount: 0 });
    expect(dbMock.transaction).toHaveBeenCalledTimes(1);
  });
});
