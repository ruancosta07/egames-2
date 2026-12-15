import { type INestApplication } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RedisService } from '../src/common/services/redis.service.js';
import { HealthController } from '../src/health/health.controller.js';

describe('Health & App (E2E)', () => {
  let app: INestApplication;

  const dbMock = {
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  };

  const redisServiceMock = {
    ping: vi.fn().mockResolvedValue({ ok: true, mode: 'redis' }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: getDrizzleToken(), useValue: dbMock },
        { provide: RedisService, useValue: redisServiceMock },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /health returns 200 when database and redis are healthy', async () => {
    const res = await request(app.getHttpServer())
      .get('/health')
      .expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.checks.database.status).toBe('up');
    expect(res.body.checks.redis.status).toBe('up');
  });

  it('GET /health returns 503 when database check fails', async () => {
    dbMock.execute.mockRejectedValueOnce(new Error('DB unavailable'));

    const res = await request(app.getHttpServer())
      .get('/health')
      .expect(503);

    expect(res.body.status).toBe('error');
    expect(res.body.checks.database.status).toBe('down');
  });
});
