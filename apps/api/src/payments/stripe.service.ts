import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);
  private client: Stripe | null = null;

  private getClient(): Stripe {
    if (this.client) {
      return this.client;
    }

    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey) {
      throw new InternalServerErrorException(
        'STRIPE_SECRET_KEY não configurada no ambiente',
      );
    }

    this.client = new Stripe(secretKey);
    return this.client;
  }

  getCurrency(): string {
    return (process.env.STRIPE_CURRENCY ?? 'brl').toLowerCase();
  }

  async createCustomer(input: {
    email: string;
    name: string;
    userId: string;
  }): Promise<Stripe.Customer> {
    return this.getClient().customers.create({
      email: input.email,
      name: input.name,
      metadata: { userId: input.userId },
    });
  }

  async createCheckoutSession(
    params: Stripe.Checkout.SessionCreateParams,
    idempotencyKey?: string,
  ): Promise<Stripe.Checkout.Session> {
    return this.getClient().checkout.sessions.create(
      params,
      idempotencyKey ? { idempotencyKey } : undefined,
    );
  }

  async expireCheckoutSession(
    sessionId: string,
  ): Promise<Stripe.Checkout.Session> {
    return this.getClient().checkout.sessions.expire(sessionId);
  }

  async createCoupon(
    params: Stripe.CouponCreateParams,
    idempotencyKey?: string,
  ): Promise<Stripe.Coupon> {
    return this.getClient().coupons.create(
      params,
      idempotencyKey ? { idempotencyKey } : undefined,
    );
  }

  async retrievePaymentIntent(
    paymentIntentId: string,
  ): Promise<Stripe.PaymentIntent> {
    return this.getClient().paymentIntents.retrieve(paymentIntentId, {
      expand: ['latest_charge'],
    });
  }

  async createRefund(
    params: Stripe.RefundCreateParams,
    idempotencyKey?: string,
  ): Promise<Stripe.Refund> {
    return this.getClient().refunds.create(
      params,
      idempotencyKey ? { idempotencyKey } : undefined,
    );
  }

  constructWebhookEvent(
    rawBody: Buffer,
    signature: string,
  ): Stripe.Event {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      this.logger.error('STRIPE_WEBHOOK_SECRET não configurada');
      throw new InternalServerErrorException(
        'STRIPE_WEBHOOK_SECRET não configurada no ambiente',
      );
    }

    return this.getClient().webhooks.constructEvent(
      rawBody,
      signature,
      webhookSecret,
    );
  }
}
