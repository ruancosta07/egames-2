import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { AdminGuard } from './guards/admin.guard.js';
import { AuthGuard } from './guards/auth.guard.js';
import { RateLimitGuard } from './guards/rate-limit.guard.js';
import { EmailProcessor } from './queues/email.processor.js';
import {
  EMAIL_QUEUE,
  EMAIL_QUEUE_DEFAULT_JOB_OPTIONS,
} from './queues/email.queue.js';
import { StockExpirationProcessor } from './queues/stock-expiration.processor.js';
import {
  STOCK_EXPIRATION_DEFAULT_JOB_OPTIONS,
  STOCK_EXPIRATION_QUEUE,
} from './queues/stock-expiration.queue.js';
import { EmailSenderService } from './services/email-sender.service.js';
import { MailService } from './services/mail.service.js';
import { RedisService } from './services/redis.service.js';
import { StorageService } from './services/storage.service.js';

const isTestEnv =
  process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';

@Global()
@Module({
  imports: [
    ...(isTestEnv
      ? []
      : [
          BullModule.registerQueue(
            {
              name: EMAIL_QUEUE,
              defaultJobOptions: EMAIL_QUEUE_DEFAULT_JOB_OPTIONS,
            },
            {
              name: STOCK_EXPIRATION_QUEUE,
              defaultJobOptions: STOCK_EXPIRATION_DEFAULT_JOB_OPTIONS,
            },
          ),
        ]),
  ],
  providers: [
    AuthGuard,
    AdminGuard,
    RateLimitGuard,
    RedisService,
    StorageService,
    EmailSenderService,
    MailService,
    ...(isTestEnv ? [] : [EmailProcessor, StockExpirationProcessor]),
  ],
  exports: [
    AuthGuard,
    AdminGuard,
    RateLimitGuard,
    RedisService,
    StorageService,
    EmailSenderService,
    MailService,
  ],
})
export class CommonModule {}
