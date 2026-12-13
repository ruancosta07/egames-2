import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type Stripe from 'stripe';
import { MailService } from '../common/services/mail.service.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { CouponsService } from '../coupons/coupons.service.js';
import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  ShippingService,
} from '../shipping/shipping.service.js';
import { UsersService } from '../users/users.service.js';
import { CreateCheckoutDto, RefundOrderDto } from './dto/payments.dto.js';
import { PaymentsRepository } from './payments.repository.js';
import { StripeService } from './stripe.service.js';

const STANDARD_SHIPPING_CENTS = 1_990; // R$ 19,90
const MIN_INSTALLMENT_CENTS = 1_000; // R$ 10,00
const MAX_ALLOWED_INSTALLMENTS = 12;
const STRIPE_MIN_CHECKOUT_EXPIRY_SECONDS = 30 * 60;
const PIX_DISCOUNT_PERCENTAGE = Number(process.env.PIX_DISCOUNT_PERCENTAGE ?? 5);

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly stripeService: StripeService,
    private readonly paymentsRepository: PaymentsRepository,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly couponsService: CouponsService,
    private readonly shippingService: ShippingService,
  ) {}

  calculateShippingCents(itemsSubtotalCents: number): number {
    if (itemsSubtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS) {
      return 0;
    }
    return STANDARD_SHIPPING_CENTS;
  }

  private resolveReturnUrl(
    provided: string | undefined,
    fallbackPath: string,
  ): string {
    const base = (process.env.FRONTEND_URL ?? 'http://localhost:3001').replace(
      /\/+$/,
      '',
    );
    if (!provided) {
      return `${base}${fallbackPath}`;
    }

    try {
      const url = new URL(provided);
      const allowedOrigins = (
        process.env.ALLOWED_ORIGINS ??
        process.env.FRONTEND_URL ??
        'http://localhost:3001'
      )
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);

      if (
        allowedOrigins.some((origin) => {
          try {
            return new URL(origin).origin === url.origin;
          } catch {
            return false;
          }
        })
      ) {
        return url.toString();
      }
    } catch {
      // Fallback to configured frontend URL
    }

    return `${base}${fallbackPath}`;
  }

  private async ensureStripeCustomerId(user: JwtUserPayload): Promise<string> {
    const dbUser = await this.paymentsRepository.findUserById(user.id);
    if (!dbUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (dbUser.stripeCustomerId) {
      return dbUser.stripeCustomerId;
    }

    const customer = await this.stripeService.createCustomer({
      email: dbUser.email,
      name: dbUser.name,
      userId: dbUser.id,
    });

    await this.paymentsRepository.setUserStripeCustomerId(
      dbUser.id,
      customer.id,
    );

    return customer.id;
  }

  async createCheckoutSession(
    user: JwtUserPayload,
    orderId: string,
    dto: CreateCheckoutDto,
  ) {
    const orderData = await this.paymentsRepository.getOrderWithItemsForUser(
      orderId,
      user.id,
    );

    if (!orderData) {
      throw new NotFoundException('Pedido não encontrado');
    }

    const { order, items } = orderData;

    if (order.status === 'finished') {
      throw new ConflictException('Este pedido já foi finalizado');
    }

    if (order.status === 'canceled') {
      throw new BadRequestException('Este pedido já foi cancelado');
    }

    const now = new Date();
    if (order.reservedUntil && order.reservedUntil.getTime() <= now.getTime()) {
      await this.paymentsRepository.markOrderPaymentFailedOrExpired({
        orderId: order.id,
        reason: 'Tempo limite de reserva (30 minutos) expirado',
      });
      throw new ConflictException(
        'O tempo limite de 30 minutos para finalizar o pagamento expirou.',
      );
    }

    if (items.length === 0) {
      throw new BadRequestException('Pedido sem itens');
    }

    const customerId = await this.ensureStripeCustomerId(user);
    const currency = this.stripeService.getCurrency();

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = items.map(
      (item) => ({
        price_data: {
          currency,
          product_data: {
            name: item.title,
            ...(item.images.length > 0 && { images: item.images.slice(0, 8) }),
            metadata: {
              productId: item.productId ?? '',
              slug: item.slug,
            },
          },
          unit_amount: Math.round(Number(item.price) * 100),
        },
        quantity: item.quantity,
      }),
    );

    const itemsSubtotalCents = items.reduce(
      (sum, item) => sum + Math.round(Number(item.price) * 100) * item.quantity,
      0,
    );

    let shippingCents = this.calculateShippingCents(itemsSubtotalCents);
    let shippingName = shippingCents === 0 ? 'Frete Grátis' : 'Frete Padrão';

    const cep = dto.shipAddress?.cep ?? order.shipAddress?.cep;
    if (dto.shippingOptionId && cep) {
      const option = await this.shippingService.validateShippingOption(
        cep,
        dto.shippingOptionId,
        items
          .filter((i) => i.productId !== null)
          .map((i) => ({ productId: i.productId!, quantity: i.quantity })),
      );
      shippingCents = option.priceCents;
      shippingName = option.service;
    }

    let couponDiscountCents = 0;
    let appliedCouponCode: string | undefined;
    if (dto.couponCode) {
      const validated = await this.couponsService.validateAndCalculateDiscount(
        dto.couponCode,
        itemsSubtotalCents,
        now,
        items
          .filter((i) => i.productId !== null)
          .map((i) => ({
            productId: i.productId!,
            categoryId:
              'categoryId' in i
                ? ((i as { categoryId?: string | null }).categoryId ?? null)
                : null,
            subtotalCents: Math.round(Number(i.price) * 100) * i.quantity,
          })),
      );
      couponDiscountCents = validated.discountCents;
      appliedCouponCode = validated.coupon.code;
    }

    const paymentMethod = dto.paymentMethod ?? 'card';
    if ((paymentMethod === 'pix' || paymentMethod === 'boleto') && currency !== 'brl') {
      throw new BadRequestException(
        'PIX e Boleto estão disponíveis apenas para pagamentos em BRL',
      );
    }

    const subtotalAfterCouponCents = Math.max(
      0,
      itemsSubtotalCents - couponDiscountCents,
    );
    const pixDiscountCents =
      paymentMethod === 'pix' && PIX_DISCOUNT_PERCENTAGE > 0
        ? Math.round((subtotalAfterCouponCents * PIX_DISCOUNT_PERCENTAGE) / 100)
        : 0;

    const totalDiscountCents = couponDiscountCents + pixDiscountCents;

    let stripeCouponId: string | undefined;
    if (totalDiscountCents > 0) {
      const discountLabel = [
        appliedCouponCode,
        pixDiscountCents > 0 ? `PIX ${PIX_DISCOUNT_PERCENTAGE}% OFF` : undefined,
      ]
        .filter(Boolean)
        .join(' + ');

      const stripeCoupon = await this.stripeService.createCoupon(
        {
          amount_off: totalDiscountCents,
          currency,
          duration: 'once',
          name: discountLabel || 'Desconto',
        },
        `coupon:${order.id}:${appliedCouponCode ?? 'none'}:${paymentMethod}:${totalDiscountCents}`,
      );
      stripeCouponId = stripeCoupon.id;
    }

    const totalCents = Math.max(
      0,
      itemsSubtotalCents - totalDiscountCents + shippingCents,
    );

    const enableInstallments =
      paymentMethod === 'card' && (dto.enableInstallments ?? true);
    const requestedMaxInstallments = Math.min(
      dto.maxInstallments ?? MAX_ALLOWED_INSTALLMENTS,
      MAX_ALLOWED_INSTALLMENTS,
    );
    const maxAffordableInstallments = Math.floor(
      totalCents / MIN_INSTALLMENT_CENTS,
    );
    const effectiveMaxInstallments = Math.min(
      requestedMaxInstallments,
      maxAffordableInstallments,
    );
    const shouldEnableInstallments =
      enableInstallments &&
      currency === 'brl' &&
      effectiveMaxInstallments >= 2;

    const configuredMethods = (process.env.STRIPE_ENABLED_PAYMENT_METHODS ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter(
        (m): m is 'card' | 'pix' | 'boleto' =>
          m === 'card' || m === 'pix' || m === 'boleto',
      );

    const paymentMethodTypes: Array<'card' | 'pix' | 'boleto'> | undefined =
      dto.paymentMethod
        ? [dto.paymentMethod]
        : configuredMethods.length > 0
          ? configuredMethods
          : undefined;

    const paymentMethodOptions: Stripe.Checkout.SessionCreateParams.PaymentMethodOptions =
      {};
    if (shouldEnableInstallments) {
      paymentMethodOptions.card = {
        installments: { enabled: true },
      };
    }
    if (
      paymentMethod === 'pix' ||
      paymentMethodTypes?.includes('pix')
    ) {
      paymentMethodOptions.pix = {
        expires_after_seconds: 1800,
      };
    }
    if (
      paymentMethod === 'boleto' ||
      paymentMethodTypes?.includes('boleto')
    ) {
      paymentMethodOptions.boleto = {
        expires_after_days: 3,
      };
    }
    const hasPaymentMethodOptions =
      Object.keys(paymentMethodOptions).length > 0;

    const nowSeconds = Math.floor(now.getTime() / 1000);
    const reservedSeconds = order.reservedUntil
      ? Math.floor(order.reservedUntil.getTime() / 1000)
      : nowSeconds + STRIPE_MIN_CHECKOUT_EXPIRY_SECONDS;
    // Stripe requires expires_at to be at least 30 minutes from creation
    const expiresAt = Math.max(
      reservedSeconds,
      nowSeconds + STRIPE_MIN_CHECKOUT_EXPIRY_SECONDS + 30,
    );

    const idempotencyKey = `checkout:${order.id}:${paymentMethod}:${totalCents}:${shippingCents}:${appliedCouponCode ?? 'none'}:${shouldEnableInstallments ? effectiveMaxInstallments : 1}`;

    const session = await this.stripeService.createCheckoutSession(
      {
        mode: 'payment',
        customer: customerId,
        ...(paymentMethodTypes && {
          payment_method_types: paymentMethodTypes,
        }),
        line_items: lineItems,
        ...(stripeCouponId && {
          discounts: [{ coupon: stripeCouponId }],
        }),
        shipping_options: [
          {
            shipping_rate_data: {
              type: 'fixed_amount',
              fixed_amount: {
                amount: shippingCents,
                currency,
              },
              display_name: shippingName,
            },
          },
        ],
        ...(hasPaymentMethodOptions && {
          payment_method_options: paymentMethodOptions,
        }),
        expires_at: expiresAt,
        success_url: this.resolveReturnUrl(
          dto.successUrl,
          '/checkout/success?session_id={CHECKOUT_SESSION_ID}',
        ),
        cancel_url: this.resolveReturnUrl(dto.cancelUrl, '/checkout/cancel'),
        metadata: {
          orderId: order.id,
          userId: user.id,
          paymentMethod,
          maxInstallments: String(
            shouldEnableInstallments ? effectiveMaxInstallments : 1,
          ),
          ...(appliedCouponCode && {
            couponCode: appliedCouponCode,
            discountCents: String(couponDiscountCents),
          }),
          ...(pixDiscountCents > 0 && {
            pixDiscountCents: String(pixDiscountCents),
          }),
        },
        payment_intent_data: {
          metadata: {
            orderId: order.id,
            userId: user.id,
            ...(appliedCouponCode && { couponCode: appliedCouponCode }),
          },
        },
      },
      idempotencyKey,
    );

    const payment = await this.paymentsRepository.createPendingPayment({
      orderId: order.id,
      userId: user.id,
      amount: (totalCents / 100).toFixed(2),
      currency,
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId:
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id ?? null,
      idempotencyKey,
      shipAddress: dto.shipAddress,
      shipTax: (shippingCents / 100).toFixed(2),
      installmentsCount: shouldEnableInstallments
        ? effectiveMaxInstallments
        : 1,
    });

    return {
      checkoutUrl: session.url,
      sessionId: session.id,
      paymentId: payment.id,
      orderId: order.id,
      expiresAt: new Date(expiresAt * 1000),
      shippingTax: (shippingCents / 100).toFixed(2),
      pixDiscount: (pixDiscountCents / 100).toFixed(2),
      paymentMethod,
      total: (totalCents / 100).toFixed(2),
      installmentsEnabled: shouldEnableInstallments,
      maxInstallments: shouldEnableInstallments ? effectiveMaxInstallments : 1,
    };
  }

  async handleStripeWebhook(rawBody: Buffer | undefined, signature?: string) {
    if (!rawBody || !signature) {
      throw new BadRequestException(
        'Assinatura Stripe ou payload bruto ausente',
      );
    }

    let event: Stripe.Event;
    try {
      event = this.stripeService.constructWebhookEvent(rawBody, signature);
    } catch (error) {
      this.logger.warn(
        `Falha ao validar webhook Stripe: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException('Assinatura do webhook inválida');
    }

    const isNew = await this.paymentsRepository.recordWebhookEventIfNew(
      event.id,
      event.type,
    );
    if (!isNew) {
      return { received: true, duplicate: true };
    }

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        await this.onCheckoutSessionCompleted(
          event.data.object as Stripe.Checkout.Session,
        );
        break;
      }
      case 'checkout.session.async_payment_failed': {
        await this.onCheckoutSessionPaymentFailed(
          event.data.object as Stripe.Checkout.Session,
        );
        break;
      }
      case 'checkout.session.expired': {
        await this.onCheckoutSessionExpired(
          event.data.object as Stripe.Checkout.Session,
        );
        break;
      }
      case 'payment_intent.succeeded': {
        await this.onPaymentIntentSucceeded(
          event.data.object as Stripe.PaymentIntent,
        );
        break;
      }
      case 'payment_intent.payment_failed': {
        await this.onPaymentIntentFailed(
          event.data.object as Stripe.PaymentIntent,
        );
        break;
      }
      case 'charge.refunded': {
        await this.onChargeRefunded(event.data.object as Stripe.Charge);
        break;
      }
      case 'charge.dispute.created': {
        await this.onChargeDisputeCreated(
          event.data.object as Stripe.Dispute,
        );
        break;
      }
      default:
        this.logger.debug(`Evento Stripe ignorado: ${event.type}`);
    }

    return { received: true };
  }

  private async onCheckoutSessionCompleted(session: Stripe.Checkout.Session) {
    const orderId = session.metadata?.orderId;
    if (!orderId) {
      return;
    }

    if (session.payment_status === 'unpaid') {
      this.logger.log(
        `Checkout session ${session.id} concluída aguardando pagamento assíncrono (order ${orderId})`,
      );
      return;
    }

    const paymentIntentId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;

    let stripeChargeId: string | undefined;
    let installmentsCount = 1;
    let installmentAmount: string | undefined;
    let paymentMethod = session.payment_method_types?.[0] ?? 'card';

    if (paymentIntentId) {
      const pi =
        await this.stripeService.retrievePaymentIntent(paymentIntentId);
      const charge =
        typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
      stripeChargeId = charge?.id;
      const cardDetails = charge?.payment_method_details?.card;
      if (cardDetails?.installments?.plan?.count) {
        installmentsCount = cardDetails.installments.plan.count;
        const totalPaidCents = session.amount_total ?? pi.amount;
        installmentAmount = (
          totalPaidCents /
          100 /
          installmentsCount
        ).toFixed(2);
      }
      if (charge?.payment_method_details?.type) {
        paymentMethod = charge.payment_method_details.type;
      }
    }

    const amountPaid =
      session.amount_total !== null && session.amount_total !== undefined
        ? (session.amount_total / 100).toFixed(2)
        : undefined;

    const result = await this.paymentsRepository.markOrderPaidFromStripe({
      orderId,
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId: paymentIntentId,
      stripeChargeId,
      paymentMethod,
      amountPaid,
      installmentsCount,
      installmentAmount,
    });

    if (result.confirmed && result.userId) {
      if (session.metadata?.couponCode) {
        await this.couponsService.incrementUsage(session.metadata.couponCode);
      }
      await this.sendConfirmationEmailIfPossible(result.userId, orderId);
    }
  }

  private async handleCheckoutSessionFailure(
    session: Stripe.Checkout.Session,
    reason: string,
  ) {
    const orderId = session.metadata?.orderId;
    if (!orderId) {
      return;
    }

    await this.paymentsRepository.markOrderPaymentFailedOrExpired({
      orderId,
      stripeCheckoutSessionId: session.id,
      reason,
    });

    if (session.metadata?.userId) {
      await this.sendOrderStatusEmailIfPossible(
        session.metadata.userId,
        orderId,
        'payment_failed',
        { reason },
      );
    }
  }

  private async onCheckoutSessionExpired(session: Stripe.Checkout.Session) {
    await this.handleCheckoutSessionFailure(
      session,
      'Sessão de checkout Stripe expirada',
    );
  }

  private async onCheckoutSessionPaymentFailed(
    session: Stripe.Checkout.Session,
  ) {
    await this.handleCheckoutSessionFailure(
      session,
      'Pagamento assíncrono (PIX/Boleto) falhou ou expirou',
    );
  }

  private async onPaymentIntentSucceeded(pi: Stripe.PaymentIntent) {
    const orderId = pi.metadata?.orderId;
    if (!orderId) {
      return;
    }

    const charge =
      typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
    const installmentsCount =
      charge?.payment_method_details?.card?.installments?.plan?.count ?? 1;
    const installmentAmount =
      installmentsCount > 1
        ? (pi.amount / 100 / installmentsCount).toFixed(2)
        : undefined;

    const result = await this.paymentsRepository.markOrderPaidFromStripe({
      orderId,
      stripePaymentIntentId: pi.id,
      stripeChargeId: charge?.id,
      paymentMethod: charge?.payment_method_details?.type ?? 'card',
      amountPaid: (pi.amount_received / 100).toFixed(2),
      installmentsCount,
      installmentAmount,
    });

    if (result.confirmed && result.userId) {
      if (pi.metadata?.couponCode) {
        await this.couponsService.incrementUsage(pi.metadata.couponCode);
      }
      await this.sendConfirmationEmailIfPossible(result.userId, orderId);
    }
  }

  private async onPaymentIntentFailed(pi: Stripe.PaymentIntent) {
    const orderId = pi.metadata?.orderId;
    if (!orderId) {
      return;
    }

    const reason =
      pi.last_payment_error?.message ?? 'Pagamento recusado pela Stripe';
    await this.paymentsRepository.markOrderPaymentFailedOrExpired({
      orderId,
      stripePaymentIntentId: pi.id,
      reason,
    });

    if (pi.metadata?.userId) {
      await this.sendOrderStatusEmailIfPossible(
        pi.metadata.userId,
        orderId,
        'payment_failed',
        { reason },
      );
    }
  }

  private async onChargeRefunded(charge: Stripe.Charge) {
    const paymentIntentId =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;
    if (!paymentIntentId) {
      return;
    }

    const payment =
      await this.paymentsRepository.findPaymentByStripePaymentIntentId(
        paymentIntentId,
      );
    if (!payment) {
      return;
    }

    const refundedCents = charge.amount_refunded ?? 0;
    const isPartial = refundedCents < charge.amount;
    const refundedAmount = (refundedCents / 100).toFixed(2);

    await this.paymentsRepository.markOrderRefunded({
      orderId: payment.orderId,
      paymentId: payment.id,
      refundedAmount,
      isPartial,
      restoreStock: false,
    });

    await this.sendOrderStatusEmailIfPossible(
      payment.userId,
      payment.orderId,
      'refunded',
      { refundedAmount },
    );
  }

  private async onChargeDisputeCreated(dispute: Stripe.Dispute) {
    const paymentIntentId =
      typeof dispute.payment_intent === 'string'
        ? dispute.payment_intent
        : dispute.payment_intent?.id;
    if (!paymentIntentId) {
      return;
    }

    const payment =
      await this.paymentsRepository.findPaymentByStripePaymentIntentId(
        paymentIntentId,
      );
    if (!payment) {
      return;
    }

    await this.paymentsRepository.markOrderDisputed(
      payment.orderId,
      payment.id,
    );
  }

  private async sendConfirmationEmailIfPossible(
    userId: string,
    orderId: string,
  ) {
    try {
      const [user, userOrders] = await Promise.all([
        this.paymentsRepository.findUserById(userId),
        this.usersService.getOrders(userId),
      ]);
      const order = userOrders.find((o) => o.id === orderId);
      if (!user || !order) {
        return;
      }

      await this.mailService.sendOrderConfirmationEmail(user.email, {
        customerName: user.name,
        orderId: order.id,
        paymentMethod: order.paymentMethod ?? 'card',
        orderDate: order.orderDate ?? undefined,
        items: order.items.map((item) => ({
          title: item.title,
          quantity: item.quantity,
          price: item.price,
        })),
        total: order.total,
        shipTax: order.shipTax ?? undefined,
        installmentsCount: order.installmentsCount,
        installmentAmount: order.installmentAmount ?? undefined,
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar e-mail de confirmação pós-webhook para pedido ${orderId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async sendOrderStatusEmailIfPossible(
    userId: string,
    orderId: string,
    kind: 'payment_failed' | 'refunded' | 'shipped',
    extra?: { reason?: string; refundedAmount?: string; trackingCode?: string },
  ) {
    try {
      const user = await this.paymentsRepository.findUserById(userId);
      if (!user) {
        return;
      }

      await this.mailService.sendOrderStatusEmail(user.email, {
        customerName: user.name,
        orderId,
        kind,
        ...extra,
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao enviar e-mail (${kind}) para pedido ${orderId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async refundOrder(orderId: string, dto: RefundOrderDto) {
    const payment =
      await this.paymentsRepository.findLatestPaymentByOrderId(orderId);
    if (!payment || !payment.stripePaymentIntentId) {
      throw new NotFoundException(
        'Pagamento Stripe não encontrado para este pedido',
      );
    }

    if (payment.status !== 'paid' && payment.status !== 'partially_refunded') {
      throw new ConflictException(
        `Pagamento no status "${payment.status}" não pode ser reembolsado`,
      );
    }

    let amountCents: number | undefined;
    if (dto.amount !== undefined) {
      const parsed = Number(dto.amount);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new BadRequestException('Valor de reembolso inválido');
      }
      amountCents = Math.round(parsed * 100);
    }

    const totalCents = Math.round(Number(payment.amount) * 100);
    const alreadyRefundedCents = Math.round(
      Number(payment.refundedAmount ?? 0) * 100,
    );
    const remainingCents = totalCents - alreadyRefundedCents;

    if (amountCents !== undefined && amountCents > remainingCents) {
      throw new BadRequestException(
        'Valor do reembolso excede o saldo disponível do pagamento',
      );
    }

    const refund = await this.stripeService.createRefund(
      {
        payment_intent: payment.stripePaymentIntentId,
        ...(amountCents !== undefined && { amount: amountCents }),
        reason: dto.reason ?? 'requested_by_customer',
      },
      `refund:${payment.id}:${amountCents ?? 'full'}`,
    );

    const newRefundedTotalCents =
      alreadyRefundedCents + (refund.amount ?? remainingCents);
    const isPartial = newRefundedTotalCents < totalCents;

    await this.paymentsRepository.markOrderRefunded({
      orderId,
      paymentId: payment.id,
      stripeRefundId: refund.id,
      refundedAmount: (newRefundedTotalCents / 100).toFixed(2),
      isPartial,
      restoreStock: dto.restoreStock ?? false,
    });

    await this.sendOrderStatusEmailIfPossible(
      payment.userId,
      orderId,
      'refunded',
      { refundedAmount: (newRefundedTotalCents / 100).toFixed(2) },
    );

    return {
      message: isPartial
        ? 'Reembolso parcial realizado com sucesso'
        : 'Reembolso total realizado com sucesso',
      refundId: refund.id,
      status: isPartial ? 'partially_refunded' : 'refunded',
      refundedAmount: (newRefundedTotalCents / 100).toFixed(2),
    };
  }
}
