import { SendEmailCommand, SESClient } from '@aws-sdk/client-ses';
import { Injectable, Logger } from '@nestjs/common';
import { createElement } from 'react';
import { render } from 'react-email';
import {
  MagicLinkEmail,
  type MagicLinkPurpose,
} from '../../emails/magic-link-email.js';
import {
  OrderConfirmationEmail,
  type OrderConfirmationEmailProps,
} from '../../emails/order-confirmation-email.js';
import {
  OrderStatusEmail,
  type OrderStatusEmailKind,
  type OrderStatusEmailProps,
} from '../../emails/order-status-email.js';
import { PasswordResetEmail } from '../../emails/password-reset-email.js';
import { WelcomeEmail } from '../../emails/welcome-email.js';

@Injectable()
export class EmailSenderService {
  private readonly logger = new Logger(EmailSenderService.name);
  private sesClient: SESClient | null = null;

  private isConfigured(): boolean {
    return Boolean(
      process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY,
    );
  }

  private getSesClient(): SESClient {
    if (!this.sesClient) {
      this.sesClient = new SESClient({
        region: process.env.AWS_REGION ?? 'us-east-1',
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
        },
      });
    }
    return this.sesClient;
  }

  private getFromAddress(): string {
    const address =
      process.env.EMAIL_FROM ??
      process.env.EMAIL_USER ??
      'no-reply@egames.example.com';
    return `Egames <${address}>`;
  }

  private async sendRenderedEmail(
    to: string,
    subject: string,
    element: React.ReactElement,
  ): Promise<void> {
    if (!this.isConfigured()) {
      this.logger.warn(
        `Credenciais AWS SES não configuradas; envio do email (${subject}) ignorado.`,
      );
      return;
    }

    const [html, text] = await Promise.all([
      render(element),
      render(element, { plainText: true }),
    ]);

    await this.getSesClient().send(
      new SendEmailCommand({
        Source: this.getFromAddress(),
        Destination: { ToAddresses: [to] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: {
            Html: { Data: html, Charset: 'UTF-8' },
            Text: { Data: text, Charset: 'UTF-8' },
          },
        },
      }),
    );
  }

  async sendPasswordResetCode(
    email: string,
    code: string,
    name?: string,
  ): Promise<void> {
    const element = createElement(PasswordResetEmail, {
      code,
      name,
      expiresInMinutes: 15,
    });
    await this.sendRenderedEmail(
      email,
      'Código de verificação única - Egames',
      element,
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
    const expiresInMinutes = options.expiresInMinutes ?? 15;
    const subject =
      options.purpose === 'verify-account'
        ? 'Confirme sua conta na Egames (Magic Link + Código)'
        : 'Seu link mágico de acesso - Egames';

    const element = createElement(MagicLinkEmail, {
      code: options.code,
      magicLinkUrl: options.magicLinkUrl,
      name: options.name,
      purpose: options.purpose,
      expiresInMinutes,
    });
    await this.sendRenderedEmail(email, subject, element);
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    const element = createElement(WelcomeEmail, { name });
    await this.sendRenderedEmail(email, 'Bem-vindo à Egames!', element);
  }

  async sendOrderConfirmationEmail(
    email: string,
    props: OrderConfirmationEmailProps,
  ): Promise<void> {
    const element = createElement(OrderConfirmationEmail, props);
    await this.sendRenderedEmail(
      email,
      `Pedido #${props.orderId.slice(0, 8)} confirmado - Egames`,
      element,
    );
  }

  async sendOrderStatusEmail(
    email: string,
    props: OrderStatusEmailProps,
  ): Promise<void> {
    const subjectByKind: Record<OrderStatusEmailKind, string> = {
      payment_failed: `Pagamento não concluído - Pedido #${props.orderId.slice(0, 8)}`,
      refunded: `Reembolso processado - Pedido #${props.orderId.slice(0, 8)}`,
      shipped: `Pedido #${props.orderId.slice(0, 8)} enviado - Egames`,
    };

    const element = createElement(OrderStatusEmail, props);
    await this.sendRenderedEmail(email, subjectByKind[props.kind], element);
  }
}
