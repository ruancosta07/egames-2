import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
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
export class MailService {
  private readonly logger = new Logger(MailService.name);

  private createTransporter() {
    const user = process.env.EMAIL_USER ?? 'ruancosta.ti0805@gmail.com';
    const pass = process.env.EMAIL_KEY;

    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    });
  }

  private getFromAddress() {
    return {
      name: 'Egames',
      address: process.env.EMAIL_USER ?? 'ruancosta.ti0805@gmail.com',
    };
  }

  async sendPasswordResetCode(
    email: string,
    code: string,
    name?: string,
  ): Promise<void> {
    if (!process.env.EMAIL_KEY) {
      this.logger.warn(
        'EMAIL_KEY não configurada; envio do email de redefinição de senha ignorado.',
      );
      return;
    }

    const element = createElement(PasswordResetEmail, {
      code,
      name,
      expiresInMinutes: 15,
    });
    const [html, text] = await Promise.all([
      render(element),
      render(element, { plainText: true }),
    ]);

    const transporter = this.createTransporter();
    await transporter.sendMail({
      from: this.getFromAddress(),
      to: email,
      subject: 'Código de verificação única - Egames',
      html,
      text,
    });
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
    if (!process.env.EMAIL_KEY) {
      this.logger.warn(
        'EMAIL_KEY não configurada; envio do email de magic link ignorado.',
      );
      return;
    }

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
    const [html, text] = await Promise.all([
      render(element),
      render(element, { plainText: true }),
    ]);

    const transporter = this.createTransporter();
    await transporter.sendMail({
      from: this.getFromAddress(),
      to: email,
      subject,
      html,
      text,
    });
  }

  async sendWelcomeEmail(email: string, name: string): Promise<void> {
    if (!process.env.EMAIL_KEY) {
      this.logger.warn(
        'EMAIL_KEY não configurada; envio do email de boas-vindas ignorado.',
      );
      return;
    }

    try {
      const element = createElement(WelcomeEmail, { name });
      const [html, text] = await Promise.all([
        render(element),
        render(element, { plainText: true }),
      ]);

      const transporter = this.createTransporter();
      await transporter.sendMail({
        from: this.getFromAddress(),
        to: email,
        subject: 'Bem-vindo à Egames!',
        html,
        text,
      });
    } catch (error) {
      this.logger.error(
        `Falha ao enviar email de boas-vindas para ${email}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async sendOrderConfirmationEmail(
    email: string,
    props: OrderConfirmationEmailProps,
  ): Promise<void> {
    if (!process.env.EMAIL_KEY) {
      this.logger.warn(
        'EMAIL_KEY não configurada; envio de confirmação de pedido ignorado.',
      );
      return;
    }

    try {
      const element = createElement(OrderConfirmationEmail, props);
      const [html, text] = await Promise.all([
        render(element),
        render(element, { plainText: true }),
      ]);

      const transporter = this.createTransporter();
      await transporter.sendMail({
        from: this.getFromAddress(),
        to: email,
        subject: `Pedido #${props.orderId.slice(0, 8)} confirmado - Egames`,
        html,
        text,
      });
    } catch (error) {
      this.logger.error(
        `Falha ao enviar email de confirmação do pedido ${props.orderId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async sendOrderStatusEmail(
    email: string,
    props: OrderStatusEmailProps,
  ): Promise<void> {
    if (!process.env.EMAIL_KEY) {
      this.logger.warn(
        `EMAIL_KEY não configurada; envio do email (${props.kind}) ignorado.`,
      );
      return;
    }

    const subjectByKind: Record<OrderStatusEmailKind, string> = {
      payment_failed: `Pagamento não concluído - Pedido #${props.orderId.slice(0, 8)}`,
      refunded: `Reembolso processado - Pedido #${props.orderId.slice(0, 8)}`,
      shipped: `Pedido #${props.orderId.slice(0, 8)} enviado - Egames`,
    };

    try {
      const element = createElement(OrderStatusEmail, props);
      const [html, text] = await Promise.all([
        render(element),
        render(element, { plainText: true }),
      ]);

      const transporter = this.createTransporter();
      await transporter.sendMail({
        from: this.getFromAddress(),
        to: email,
        subject: subjectByKind[props.kind],
        html,
        text,
      });
    } catch (error) {
      this.logger.error(
        `Falha ao enviar email (${props.kind}) do pedido ${props.orderId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
