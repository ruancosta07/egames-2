import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MailService } from '../common/services/mail.service.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { ShippingService } from '../shipping/shipping.service.js';
import { UsersService } from '../users/users.service.js';
import { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';
import { StripeService } from './stripe.service.js';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let stripeServiceMock: Record<string, ReturnType<typeof vi.fn>>;
  let paymentsRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;
  let usersServiceMock: Record<string, ReturnType<typeof vi.fn>>;
  let mailServiceMock: Record<string, ReturnType<typeof vi.fn>>;
  let couponsServiceMock: Record<string, ReturnType<typeof vi.fn>>;
  let shippingServiceMock: Record<string, ReturnType<typeof vi.fn>>;

  const mockUser: JwtUserPayload = {
    id: 'user-1',
    email: 'buyer@example.com',
    name: 'Buyer',
    role: 'client',
  };

  beforeEach(async () => {
    stripeServiceMock = {
      getCurrency: vi.fn().mockReturnValue('brl'),
      createCustomer: vi.fn().mockResolvedValue({ id: 'cus_123' }),
      createCheckoutSession: vi.fn(),
      createCoupon: vi.fn().mockResolvedValue({ id: 'stripe_coupon_1' }),
      retrievePaymentIntent: vi.fn(),
      createRefund: vi.fn(),
      expireCheckoutSession: vi.fn().mockResolvedValue({ id: 'cs_old' }),
      constructWebhookEvent: vi.fn(),
    };

    paymentsRepositoryMock = {
      findUserById: vi.fn().mockResolvedValue({
        id: 'user-1',
        email: 'buyer@example.com',
        name: 'Buyer',
        stripeCustomerId: null,
      }),
      setUserStripeCustomerId: vi.fn().mockResolvedValue(undefined),
      getOrderWithItemsForUser: vi.fn(),
      findOpenCheckoutSessionsByOrderId: vi.fn().mockResolvedValue([]),
      createPendingPayment: vi.fn(),
      recordWebhookEventIfNew: vi.fn().mockResolvedValue(true),
      deleteWebhookEvent: vi.fn().mockResolvedValue(undefined),
      extendOrderReservationForAsyncPayment: vi.fn().mockResolvedValue(undefined),
      markOrderPaidFromStripe: vi.fn(),
      markLatePaymentRefundedOrDisputed: vi.fn().mockResolvedValue(undefined),
      markOrderPaymentFailedOrExpired: vi.fn().mockResolvedValue({ canceledOrder: true }),
      findPaymentByStripePaymentIntentId: vi.fn(),
      findLatestPaymentByOrderId: vi.fn(),
      getRefundContextForOrder: vi.fn(),
      markOrderRefunded: vi.fn().mockResolvedValue({ updated: true }),
      markOrderDisputed: vi.fn(),
    };

    usersServiceMock = {
      getOrders: vi.fn().mockResolvedValue([]),
    };

    mailServiceMock = {
      sendOrderConfirmationEmail: vi.fn().mockResolvedValue(undefined),
      sendOrderStatusEmail: vi.fn().mockResolvedValue(undefined),
    };

    couponsServiceMock = {
      validateAndCalculateDiscount: vi.fn(),
      incrementUsage: vi.fn().mockResolvedValue(undefined),
    };

    shippingServiceMock = {
      validateShippingOption: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        { provide: StripeService, useValue: stripeServiceMock },
        { provide: PaymentsRepository, useValue: paymentsRepositoryMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: MailService, useValue: mailServiceMock },
        { provide: CouponsService, useValue: couponsServiceMock },
        { provide: ShippingService, useValue: shippingServiceMock },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
  });

  it('creates a Stripe Checkout Session with customer, server shipping, installments and promo codes', async () => {
    const reservedUntil = new Date(Date.now() + 25 * 60 * 1000);
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: {
        id: 'order-1',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
      },
      items: [
        {
          productId: 'prod-1',
          title: 'Mouse Gamer',
          price: '150.00',
          quantity: 1,
          images: [],
          slug: 'mouse-gamer',
        },
      ],
    });
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/pay/cs_test_123',
      payment_intent: 'pi_123',
    });
    paymentsRepositoryMock.createPendingPayment.mockResolvedValue({
      id: 'pay-1',
    });

    const result = await service.createCheckoutSession(
      mockUser,
      'order-1',
      {},
    );

    expect(stripeServiceMock.createCustomer).toHaveBeenCalledWith({
      email: 'buyer@example.com',
      name: 'Buyer',
      userId: 'user-1',
    });
    expect(paymentsRepositoryMock.setUserStripeCustomerId).toHaveBeenCalledWith(
      'user-1',
      'cus_123',
    );
    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'payment',
        customer: 'cus_123',
        payment_method_options: {
          card: { installments: { enabled: true } },
        },
      }),
      expect.stringContaining('checkout:order-1:card:16990:1990:none:12'),
    );
    expect(result).toMatchObject({
      checkoutUrl: 'https://checkout.stripe.com/pay/cs_test_123',
      sessionId: 'cs_test_123',
      paymentId: 'pay-1',
      shippingTax: '19.90',
      total: '169.90',
      installmentsEnabled: true,
      maxInstallments: 12,
    });
  });

  it('applies free shipping when subtotal is >= R$ 299.00', () => {
    expect(service.calculateShippingCents(29_900)).toBe(0);
    expect(service.calculateShippingCents(29_899)).toBe(1_990);
  });

  it('throws ConflictException when order is already finished', async () => {
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: { id: 'order-1', status: 'finished', reservedUntil: null },
      items: [],
    });

    await expect(
      service.createCheckoutSession(mockUser, 'order-1', {}),
    ).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when order does not exist', async () => {
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue(null);

    await expect(
      service.createCheckoutSession(mockUser, 'order-1', {}),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects webhook when rawBody or signature is missing', async () => {
    await expect(
      service.handleStripeWebhook(undefined, 'sig'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.handleStripeWebhook(Buffer.from('{}'), undefined),
    ).rejects.toThrow(BadRequestException);
  });

  it('ignores duplicate webhook events idempotently', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_dup',
      type: 'checkout.session.completed',
      data: { object: {} },
    });
    paymentsRepositoryMock.recordWebhookEventIfNew.mockResolvedValue(false);

    const res = await service.handleStripeWebhook(
      Buffer.from('{}'),
      'sig_valid',
    );

    expect(res).toEqual({ received: true, duplicate: true });
    expect(
      paymentsRepositoryMock.markOrderPaidFromStripe,
    ).not.toHaveBeenCalled();
  });

  it('confirms order and sends email on checkout.session.completed webhook', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          payment_intent: 'pi_1',
          amount_total: 30000,
          payment_method_types: ['card'],
          metadata: { orderId: 'order-1' },
        },
      },
    });
    stripeServiceMock.retrievePaymentIntent.mockResolvedValue({
      id: 'pi_1',
      amount: 30000,
      latest_charge: {
        id: 'ch_1',
        payment_method_details: {
          type: 'card',
          card: { installments: { plan: { count: 3 } } },
        },
      },
    });
    paymentsRepositoryMock.markOrderPaidFromStripe.mockResolvedValue({
      confirmed: true,
      userId: 'user-1',
    });
    usersServiceMock.getOrders.mockResolvedValue([
      {
        id: 'order-1',
        paymentMethod: 'card',
        orderDate: '2026-12-04',
        total: '300.00',
        shipTax: '0.00',
        items: [{ title: 'Teclado', quantity: 1, price: '300.00' }],
      },
    ]);

    const res = await service.handleStripeWebhook(
      Buffer.from('{}'),
      'sig_valid',
    );

    expect(res).toEqual({ received: true });
    expect(
      paymentsRepositoryMock.markOrderPaidFromStripe,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        stripeCheckoutSessionId: 'cs_1',
        stripePaymentIntentId: 'pi_1',
        stripeChargeId: 'ch_1',
        installmentsCount: 3,
        installmentAmount: '100.00',
        amountPaid: '300.00',
      }),
    );
    expect(mailServiceMock.sendOrderConfirmationEmail).toHaveBeenCalledTimes(
      1,
    );
  });

  it('releases stock when checkout.session.expired webhook arrives', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_exp',
      type: 'checkout.session.expired',
      data: {
        object: {
          id: 'cs_exp',
          metadata: { orderId: 'order-1', userId: 'user-1' },
        },
      },
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_valid');

    expect(
      paymentsRepositoryMock.markOrderPaymentFailedOrExpired,
    ).toHaveBeenCalledWith({
      orderId: 'order-1',
      stripeCheckoutSessionId: 'cs_exp',
      reason: 'Sessão de checkout Stripe expirada',
      onlyCancelIfActiveSession: true,
    });
    expect(mailServiceMock.sendOrderStatusEmail).toHaveBeenCalledWith(
      'buyer@example.com',
      expect.objectContaining({
        orderId: 'order-1',
        kind: 'payment_failed',
      }),
    );
  });

  it('performs partial refund and updates payment status', async () => {
    paymentsRepositoryMock.getRefundContextForOrder.mockResolvedValue({
      order: { id: 'order-1', status: 'finished', paymentStatus: 'paid' },
      payment: {
        id: 'pay-1',
        orderId: 'order-1',
        userId: 'user-1',
        status: 'paid',
        amount: '200.00',
        refundedAmount: '0.00',
        stripePaymentIntentId: 'pi_1',
      },
    });
    stripeServiceMock.createRefund.mockResolvedValue({
      id: 're_1',
      amount: 5000,
    });

    const res = await service.refundOrder('order-1', {
      amount: '50.00',
      reason: 'requested_by_customer',
    });

    expect(stripeServiceMock.createRefund).toHaveBeenCalledWith(
      {
        payment_intent: 'pi_1',
        amount: 5000,
        reason: 'requested_by_customer',
      },
      'refund:pay-1:0:5000',
    );
    expect(paymentsRepositoryMock.markOrderRefunded).toHaveBeenCalledWith({
      orderId: 'order-1',
      paymentId: 'pay-1',
      stripeRefundId: 're_1',
      refundedAmount: '50.00',
      isPartial: true,
      restoreStock: false,
    });
    expect(res).toEqual({
      message: 'Reembolso parcial realizado com sucesso',
      refundId: 're_1',
      status: 'partially_refunded',
      refundedAmount: '50.00',
    });
  });

  it('validates couponCode and shippingOptionId server-side when creating Checkout Session', async () => {
    const reservedUntil = new Date(Date.now() + 25 * 60 * 1000);
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: {
        id: 'order-1',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
        shipAddress: { cep: '01310-100' },
      },
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          categoryId: 'cat-1',
          title: 'Teclado',
          price: '200.00',
          quantity: 1,
          images: [],
          slug: 'teclado',
        },
      ],
    });
    shippingServiceMock.validateShippingOption.mockResolvedValue({
      id: 'sedex',
      carrier: 'Correios',
      service: 'SEDEX Expresso',
      priceCents: 2990,
      deliveryDays: 2,
    });
    couponsServiceMock.validateAndCalculateDiscount.mockResolvedValue({
      coupon: { code: 'EGAMES10' },
      discountCents: 2000,
    });
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_test_coupon',
      url: 'https://checkout.stripe.com/pay/cs_test_coupon',
      payment_intent: 'pi_coupon',
    });
    paymentsRepositoryMock.createPendingPayment.mockResolvedValue({ id: 'pay-2' });

    const result = await service.createCheckoutSession(mockUser, 'order-1', {
      couponCode: 'EGAMES10',
      shippingOptionId: 'sedex',
    });

    expect(shippingServiceMock.validateShippingOption).toHaveBeenCalledWith(
      '01310-100',
      'sedex',
      [{ productId: 'prod-1', quantity: 1 }],
      20000,
    );
    expect(couponsServiceMock.validateAndCalculateDiscount).toHaveBeenCalledWith(
      'EGAMES10',
      20000,
      expect.any(Date),
      [{ productId: 'prod-1', categoryId: 'cat-1', subtotalCents: 20000 }],
    );
    expect(stripeServiceMock.createCoupon).toHaveBeenCalledWith(
      {
        amount_off: 2000,
        currency: 'brl',
        duration: 'once',
        name: 'EGAMES10',
      },
      'coupon:order-1:EGAMES10:card:2000',
    );
    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        discounts: [{ coupon: 'stripe_coupon_1' }],
      }),
      expect.any(String),
    );
    expect(result.shippingTax).toBe('29.90');
    expect(result.total).toBe('209.90');
  });

  it('passes couponCode from checkout.session.completed metadata to markOrderPaidFromStripe without calling couponsService.incrementUsage separately', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_coupon_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_coupon',
          payment_intent: 'pi_coupon',
          amount_total: 20990,
          metadata: { orderId: 'order-1', couponCode: 'EGAMES10' },
        },
      },
    });
    stripeServiceMock.retrievePaymentIntent.mockResolvedValue({
      id: 'pi_coupon',
      amount: 20990,
      latest_charge: { id: 'ch_1', payment_method_details: { type: 'card' } },
    });
    paymentsRepositoryMock.markOrderPaidFromStripe.mockResolvedValue({
      confirmed: true,
      userId: 'user-1',
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_ok');

    expect(
      paymentsRepositoryMock.markOrderPaidFromStripe,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        couponCode: 'EGAMES10',
      }),
    );
    expect(couponsServiceMock.incrementUsage).not.toHaveBeenCalled();
  });

  it('applies 5% PIX discount, disables installments and configures pix options', async () => {
    const reservedUntil = new Date(Date.now() + 25 * 60 * 1000);
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: {
        id: 'order-pix',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
      },
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          categoryId: null,
          title: 'Mouse',
          price: '100.00',
          quantity: 1,
          images: [],
          slug: 'mouse',
        },
      ],
    });
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_pix',
      url: 'https://checkout.stripe.com/pay/cs_pix',
      payment_intent: 'pi_pix',
    });
    paymentsRepositoryMock.createPendingPayment.mockResolvedValue({ id: 'pay-pix' });

    const result = await service.createCheckoutSession(mockUser, 'order-pix', {
      paymentMethod: 'pix',
    });

    expect(stripeServiceMock.createCoupon).toHaveBeenCalledWith(
      expect.objectContaining({ amount_off: 500, currency: 'brl' }),
      expect.any(String),
    );
    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_method_types: ['pix'],
        payment_method_options: { pix: { expires_after_seconds: 1800 } },
        discounts: [{ coupon: 'stripe_coupon_1' }],
      }),
      expect.any(String),
    );
    expect(result.pixDiscount).toBe('5.00');
    expect(result.installmentsEnabled).toBe(false);
    // 100.00 - 5.00 (PIX) + 19.90 (shipping) = 114.90
    expect(result.total).toBe('114.90');
  });

  it('configures boleto payment method options when paymentMethod is boleto', async () => {
    const reservedUntil = new Date(Date.now() + 25 * 60 * 1000);
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: {
        id: 'order-boleto',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
      },
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          categoryId: null,
          title: 'Monitor',
          price: '500.00',
          quantity: 1,
          images: [],
          slug: 'monitor',
        },
      ],
    });
    stripeServiceMock.createCheckoutSession.mockResolvedValue({
      id: 'cs_boleto',
      url: 'https://checkout.stripe.com/pay/cs_boleto',
      payment_intent: 'pi_boleto',
    });
    paymentsRepositoryMock.createPendingPayment.mockResolvedValue({
      id: 'pay-boleto',
    });

    const result = await service.createCheckoutSession(
      mockUser,
      'order-boleto',
      { paymentMethod: 'boleto' },
    );

    expect(stripeServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_method_types: ['boleto'],
        payment_method_options: { boleto: { expires_after_days: 3 } },
      }),
      expect.any(String),
    );
    expect(result.paymentMethod).toBe('boleto');
    expect(result.installmentsEnabled).toBe(false);
  });

  it('handles async payment webhooks (waits when unpaid, confirms on async_payment_succeeded, fails on async_payment_failed)', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValueOnce({
      id: 'evt_unpaid',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_boleto',
          payment_status: 'unpaid',
          metadata: { orderId: 'order-boleto', userId: 'user-1' },
        },
      },
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_ok');
    expect(paymentsRepositoryMock.markOrderPaidFromStripe).not.toHaveBeenCalled();

    stripeServiceMock.constructWebhookEvent.mockReturnValueOnce({
      id: 'evt_async_ok',
      type: 'checkout.session.async_payment_succeeded',
      data: {
        object: {
          id: 'cs_boleto',
          payment_status: 'paid',
          payment_intent: 'pi_boleto',
          amount_total: 50000,
          metadata: { orderId: 'order-boleto', userId: 'user-1' },
        },
      },
    });
    stripeServiceMock.retrievePaymentIntent.mockResolvedValueOnce({
      id: 'pi_boleto',
      amount: 50000,
      latest_charge: { id: 'ch_b', payment_method_details: { type: 'boleto' } },
    });
    paymentsRepositoryMock.markOrderPaidFromStripe.mockResolvedValueOnce({
      confirmed: true,
      userId: 'user-1',
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_ok');
    expect(paymentsRepositoryMock.markOrderPaidFromStripe).toHaveBeenCalledTimes(1);

    stripeServiceMock.constructWebhookEvent.mockReturnValueOnce({
      id: 'evt_async_fail',
      type: 'checkout.session.async_payment_failed',
      data: {
        object: {
          id: 'cs_boleto_fail',
          metadata: { orderId: 'order-boleto-2', userId: 'user-1' },
        },
      },
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_ok');
    expect(
      paymentsRepositoryMock.markOrderPaymentFailedOrExpired,
    ).toHaveBeenCalledWith({
      orderId: 'order-boleto-2',
      stripeCheckoutSessionId: 'cs_boleto_fail',
      reason: 'Pagamento assíncrono (PIX/Boleto) falhou ou expirou',
      onlyCancelIfActiveSession: false,
    });
  });

  it('deletes webhook event on transient failure so Stripe can retry', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_transient',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_err',
          payment_status: 'paid',
          payment_intent: 'pi_err',
          metadata: { orderId: 'order-1' },
        },
      },
    });
    stripeServiceMock.retrievePaymentIntent.mockRejectedValue(
      new Error('Stripe timeout'),
    );

    await expect(
      service.handleStripeWebhook(Buffer.from('{}'), 'sig_valid'),
    ).rejects.toThrow('Stripe timeout');

    expect(paymentsRepositoryMock.deleteWebhookEvent).toHaveBeenCalledWith(
      'evt_transient',
    );
  });

  it('extends order reservation on unpaid checkout.session.completed for async payment', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_boleto_unpaid',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_boleto_unpaid',
          payment_status: 'unpaid',
          metadata: { orderId: 'order-boleto-unpaid' },
        },
      },
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_valid');

    expect(
      paymentsRepositoryMock.extendOrderReservationForAsyncPayment,
    ).toHaveBeenCalledWith('order-boleto-unpaid', expect.any(Date));
  });

  it('expands latest_charge on payment_intent.succeeded when latest_charge is a string', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_pi_str',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_str',
          amount: 20000,
          amount_received: 20000,
          latest_charge: 'ch_str',
          metadata: { orderId: 'order-1' },
        },
      },
    });
    stripeServiceMock.retrievePaymentIntent.mockResolvedValue({
      id: 'pi_str',
      amount: 20000,
      amount_received: 20000,
      latest_charge: {
        id: 'ch_str',
        payment_method_details: {
          type: 'card',
          card: { installments: { plan: { count: 2 } } },
        },
      },
      metadata: { orderId: 'order-1' },
    });
    paymentsRepositoryMock.markOrderPaidFromStripe.mockResolvedValue({
      confirmed: true,
      userId: 'user-1',
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_valid');

    expect(stripeServiceMock.retrievePaymentIntent).toHaveBeenCalledWith('pi_str');
    expect(
      paymentsRepositoryMock.markOrderPaidFromStripe,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        stripePaymentIntentId: 'pi_str',
        stripeChargeId: 'ch_str',
        installmentsCount: 2,
        installmentAmount: '100.00',
      }),
    );
  });

  it('passes couponCode from payment_intent.succeeded metadata to markOrderPaidFromStripe without calling couponsService.incrementUsage separately', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_pi_coupon',
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: 'pi_coupon',
          amount: 18000,
          amount_received: 18000,
          latest_charge: {
            id: 'ch_coupon',
            payment_method_details: { type: 'card' },
          },
          metadata: { orderId: 'order-1', couponCode: 'EGAMES10' },
        },
      },
    });
    paymentsRepositoryMock.markOrderPaidFromStripe.mockResolvedValue({
      confirmed: true,
      userId: 'user-1',
    });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_valid');

    expect(
      paymentsRepositoryMock.markOrderPaidFromStripe,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        stripePaymentIntentId: 'pi_coupon',
        couponCode: 'EGAMES10',
      }),
    );
    expect(couponsServiceMock.incrementUsage).not.toHaveBeenCalled();
  });

  it('automatically refunds late payment when canceled order lacks stock', async () => {
    stripeServiceMock.constructWebhookEvent.mockReturnValue({
      id: 'evt_late_no_stock',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_late',
          payment_status: 'paid',
          payment_intent: 'pi_late',
          amount_total: 15000,
          metadata: { orderId: 'order-canceled' },
        },
      },
    });
    stripeServiceMock.retrievePaymentIntent.mockResolvedValue({
      id: 'pi_late',
      amount: 15000,
      latest_charge: { id: 'ch_late', payment_method_details: { type: 'pix' } },
    });
    paymentsRepositoryMock.markOrderPaidFromStripe.mockResolvedValue({
      confirmed: false,
      stockUnavailable: true,
      userId: 'user-1',
    });
    stripeServiceMock.createRefund.mockResolvedValue({ id: 're_late' });

    await service.handleStripeWebhook(Buffer.from('{}'), 'sig_valid');

    expect(stripeServiceMock.createRefund).toHaveBeenCalledWith(
      { payment_intent: 'pi_late', reason: 'requested_by_customer' },
      'late-stock-unavailable:pi_late',
    );
    expect(
      paymentsRepositoryMock.markLatePaymentRefundedOrDisputed,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-canceled',
        status: 'refunded',
        stripeRefundId: 're_late',
      }),
    );
  });

  it('uses distinct idempotency keys for consecutive partial refunds of same amount and avoids duplicate emails', async () => {
    paymentsRepositoryMock.getRefundContextForOrder.mockResolvedValue({
      order: { id: 'order-1', status: 'finished', paymentStatus: 'partially_refunded' },
      payment: {
        id: 'pay-1',
        orderId: 'order-1',
        userId: 'user-1',
        status: 'partially_refunded',
        amount: '200.00',
        refundedAmount: '50.00',
        stripePaymentIntentId: 'pi_1',
        stripeRefundId: 're_1',
      },
    });
    stripeServiceMock.createRefund.mockResolvedValue({
      id: 're_2',
      amount: 5000,
    });
    paymentsRepositoryMock.markOrderRefunded.mockResolvedValue({ updated: false });

    const res = await service.refundOrder('order-1', { amount: '50.00' });

    expect(stripeServiceMock.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 5000 }),
      'refund:pay-1:5000:5000',
    );
    expect(res.refundedAmount).toBe('100.00');
    expect(mailServiceMock.sendOrderStatusEmail).not.toHaveBeenCalled();
  });

  it('rejects shippingOptionId without CEP and total below Stripe BRL minimum (R$ 0,50)', async () => {
    const reservedUntil = new Date(Date.now() + 25 * 60 * 1000);
    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: {
        id: 'order-1',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
        shipAddress: null,
      },
      items: [
        {
          productId: 'prod-1',
          title: 'Item',
          price: '10.00',
          quantity: 1,
          images: [],
          slug: 'item',
        },
      ],
    });

    await expect(
      service.createCheckoutSession(mockUser, 'order-1', {
        shippingOptionId: 'sedex',
      }),
    ).rejects.toThrow(BadRequestException);

    paymentsRepositoryMock.getOrderWithItemsForUser.mockResolvedValue({
      order: {
        id: 'order-free-ship',
        userId: 'user-1',
        status: 'pending',
        reservedUntil,
        shipAddress: { cep: '01310-100' },
      },
      items: [
        {
          productId: 'prod-1',
          title: 'Barato',
          price: '0.40',
          quantity: 1,
          images: [],
          slug: 'barato',
        },
      ],
    });
    shippingServiceMock.validateShippingOption.mockResolvedValue({
      id: 'free',
      carrier: 'Egames',
      service: 'Frete Grátis',
      priceCents: 0,
      deliveryDays: 5,
    });

    await expect(
      service.createCheckoutSession(mockUser, 'order-free-ship', {
        shippingOptionId: 'free',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
