import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { EmailSenderService } from '../services/email-sender.service.js';
import {
  EMAIL_QUEUE,
  type EmailJobName,
  type EmailJobPayload,
  type MagicLinkEmailJobPayload,
  type OrderConfirmationEmailJobPayload,
  type OrderStatusEmailJobPayload,
  type PasswordResetEmailJobPayload,
  type WelcomeEmailJobPayload,
} from './email.queue.js';

@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailProcessor.name);

  constructor(private readonly emailSender: EmailSenderService) {
    super();
  }

  async process(
    job: Job<EmailJobPayload, void, EmailJobName>,
  ): Promise<void> {
    this.logger.debug(`Processando job de email ${job.name} (${job.id})`);

    switch (job.name) {
      case 'welcome': {
        const data = job.data as WelcomeEmailJobPayload;
        await this.emailSender.sendWelcomeEmail(data.email, data.name);
        return;
      }
      case 'password_reset': {
        const data = job.data as PasswordResetEmailJobPayload;
        await this.emailSender.sendPasswordResetCode(
          data.email,
          data.code,
          data.name,
        );
        return;
      }
      case 'magic_link': {
        const data = job.data as MagicLinkEmailJobPayload;
        await this.emailSender.sendMagicLinkEmail(data.email, {
          code: data.code,
          magicLinkUrl: data.magicLinkUrl,
          name: data.name,
          purpose: data.purpose,
          expiresInMinutes: data.expiresInMinutes,
        });
        return;
      }
      case 'order_confirmation': {
        const data = job.data as OrderConfirmationEmailJobPayload;
        await this.emailSender.sendOrderConfirmationEmail(
          data.email,
          data.props,
        );
        return;
      }
      case 'order_status': {
        const data = job.data as OrderStatusEmailJobPayload;
        await this.emailSender.sendOrderStatusEmail(data.email, data.props);
        return;
      }
      default: {
        const exhaustive: never = job.name;
        throw new Error(`Tipo de job de email desconhecido: ${String(exhaustive)}`);
      }
    }
  }
}
