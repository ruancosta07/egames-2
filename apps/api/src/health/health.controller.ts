import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import { RedisService } from '../common/services/redis.service.js';
import type { Database } from '../database/schema.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly redisService: RedisService,
  ) {}

  @ApiOperation({
    summary: 'Verifica saúde da API, PostgreSQL e Redis',
  })
  @Get()
  async check() {
    let dbHealthy = false;
    let dbError: string | undefined;

    try {
      await this.db.execute(sql`SELECT 1`);
      dbHealthy = true;
    } catch (error) {
      dbError = error instanceof Error ? error.message : String(error);
    }

    const redisStatus = await this.redisService.ping();
    const isHealthy = dbHealthy && redisStatus.ok;

    const payload = {
      status: isHealthy ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      checks: {
        database: {
          status: dbHealthy ? 'up' : 'down',
          ...(dbError && { error: dbError }),
        },
        redis: {
          status: redisStatus.ok ? 'up' : 'down',
          mode: redisStatus.mode,
          ...(redisStatus.error && { error: redisStatus.error }),
        },
      },
    };

    if (!isHealthy) {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }
}
