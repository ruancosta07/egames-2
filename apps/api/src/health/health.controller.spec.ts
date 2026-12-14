import { ServiceUnavailableException } from '@nestjs/common';
import { vi } from 'vitest';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('returns 200 payload when PostgreSQL and Redis are healthy', async () => {
    const dbMock = { execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const redisMock = {
      ping: vi.fn().mockResolvedValue({ ok: true, mode: 'redis' }),
    };

    const controller = new HealthController(dbMock as never, redisMock as never);
    const result = await controller.check();

    expect(result.status).toBe('ok');
    expect(result.checks.database.status).toBe('up');
    expect(result.checks.redis).toEqual({ status: 'up', mode: 'redis' });
  });

  it('throws ServiceUnavailableException (503) when database is down', async () => {
    const dbMock = {
      execute: vi.fn().mockRejectedValue(new Error('connection refused')),
    };
    const redisMock = {
      ping: vi.fn().mockResolvedValue({ ok: true, mode: 'redis' }),
    };

    const controller = new HealthController(dbMock as never, redisMock as never);

    await expect(controller.check()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('throws ServiceUnavailableException (503) when Redis is down', async () => {
    const dbMock = { execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const redisMock = {
      ping: vi
        .fn()
        .mockResolvedValue({ ok: false, mode: 'redis', error: 'timeout' }),
    };

    const controller = new HealthController(dbMock as never, redisMock as never);

    await expect(controller.check()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
