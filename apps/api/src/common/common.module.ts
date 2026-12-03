import { Global, Module } from '@nestjs/common';
import { AdminGuard } from './guards/admin.guard.js';
import { AuthGuard } from './guards/auth.guard.js';
import { RateLimitGuard } from './guards/rate-limit.guard.js';
import { MailService } from './services/mail.service.js';
import { RedisService } from './services/redis.service.js';
import { StorageService } from './services/storage.service.js';

@Global()
@Module({
  providers: [
    AuthGuard,
    AdminGuard,
    RateLimitGuard,
    RedisService,
    StorageService,
    MailService,
  ],
  exports: [
    AuthGuard,
    AdminGuard,
    RateLimitGuard,
    RedisService,
    StorageService,
    MailService,
  ],
})
export class CommonModule {}
