import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { MagicLinkPurpose } from '../../emails/magic-link-email.js';
import type { OrderConfirmationEmailProps } from '../../emails/order-confirmation-email.js';
import type { OrderStatusEmailProps } from '../../emails/order-status-email.js';
import {
  EMAIL_QUEUE,
  EMAIL_QUEUE_DEFAULT_JOB_OPTIONS,
  type EmailJobName,
  type EmailJobPayload,
} from '../queues/email.queue.js';
import { EmailSenderService } from './email-sender.service.js';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly emailSender: EmailSenderService,
    @Optional()
    @InjectQueue(EMAIL_QUEUE)
    private readonly emailQueue?: Queue<EmailJobPayload, void, EmailJobName>,
  ) {}

  private async enqueueOrSend(
    jobName: EmailJobName,
    payload: EmailJobPayload,
    fallback: () => Promise<void>,
  ): Promise<void> {
    if (this.emailQueue) {
      await this.emailQueue.add(
        jobName,
        payload,
        EMAIL_QUEUE_DEFAULT_JOB_OPTIONS,
      );
      return;
    }

    await fallback();
  }

  async sendPasswordResetCode(
    email: string,
    code: string,
    name?: string,
  ): Promise<void> {
    await this.enqueueOrSend(
      'password_reset',
      { email, code, name },
      () => this.emailSender.sendPasswordResetCode(email, code, name),
    );
  }

  async sendMagicLinkEmail(
    email: string,
    options: {
      code: string;
      magicLinkUrl: string;
      name?: string;
      purpose: MagicLinkPurpose;
      expiresInMinutes?: number;
    },
  ): Promise<void> {
    await this.enqueueOrSend(
      'magic_link',
      { email, ...options },
      () => this.emailSender.sendMagicLinkEmail(email, options),
    );
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    try {
      await this.enqueueOrSend(
        'welcome',
        { email, name },
        () => this.emailSender.sendWelcomeEmail(email, name),
      );
    } catch (error) {
      this.logger.error(
        `Falha ao enfileirar email de boas-vindas para ${email}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async sendOrderConfirmationEmail(
    email: string,
    props: OrderConfirmationEmailProps,
  ): Promise<void> {
    try {
      await this.enqueueOrSend(
        'order_confirmation',
        { email, props },
        () => this.emailSender.sendOrderConfirmationEmail(email, props),
      );
    } catch (error) {
      this.logger.error(
        `Falha ao enfileirar email de confirmação do pedido ${props.orderId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async sendOrderStatusEmail(
    email: string,
    props: OrderStatusEmailProps,
  ): Promise<void> {
    try {
      await this.enqueueOrSend(
        'order_status',
        { email, props },
        () => this.emailSender.sendOrderStatusEmail(email, props),
      );
    } catch (error) {
      this.logger.error(
        `Falha ao enfileirar email (${props.kind}) do pedido ${props.orderId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
