import { Global, Module } from '@nestjs/common';
import { AdminGuard } from './guards/admin.guard.js';
import { AuthGuard } from './guards/auth.guard.js';
import { MailService } from './services/mail.service.js';
import { StorageService } from './services/storage.service.js';

@Global()
@Module({
  providers: [AuthGuard, AdminGuard, StorageService, MailService],
  exports: [AuthGuard, AdminGuard, StorageService, MailService],
})
export class CommonModule {}
