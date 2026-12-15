import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, type OnModuleInit } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Job, Queue } from 'bullmq';
import type { Database } from '../../database/schema.js';
import { releaseExpiredOrderReservationsInTx } from '../../database/stock-reservation.helper.js';
import {
  STOCK_EXPIRATION_INTERVAL_MS,
  STOCK_EXPIRATION_JOB,
  STOCK_EXPIRATION_QUEUE,
} from './stock-expiration.queue.js';

@Processor(STOCK_EXPIRATION_QUEUE)
export class StockExpirationProcessor
  extends WorkerHost
  implements OnModuleInit
{
  private readonly logger = new Logger(StockExpirationProcessor.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectQueue(STOCK_EXPIRATION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      STOCK_EXPIRATION_JOB,
      { every: STOCK_EXPIRATION_INTERVAL_MS },
      { name: STOCK_EXPIRATION_JOB, data: {} },
    );
  }

  async process(_job: Job): Promise<{ releasedCount: number }> {
    let totalReleased = 0;

    while (true) {
      const releasedIds = await this.db.transaction((tx) =>
        releaseExpiredOrderReservationsInTx(tx),
      );
      totalReleased += releasedIds.length;
      if (releasedIds.length < 50) {
        break;
      }
    }

    if (totalReleased > 0) {
      this.logger.log(
        `Reservas expiradas liberadas automaticamente: ${totalReleased} pedido(s).`,
      );
    }

    return { releasedCount: totalReleased };
  }
}
