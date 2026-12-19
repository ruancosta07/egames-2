import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdminGuard } from '../src/common/guards/admin.guard.js';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { OrdersController } from '../src/orders/orders.controller.js';
import { OrdersService } from '../src/orders/orders.service.js';
import { PaymentsController } from '../src/payments/payments.controller.js';
import { PaymentsService } from '../src/payments/payments.service.js';

describe('Checkout, Stripe Webhook & Admin Orders (E2E)', () => {
  let app: INestApplication;

  const ordersServiceMock = {
    createOrderFromCart: vi.fn(),
    findUserOrders: vi.fn(),
    findUserOrderById: vi.fn(),
    findAllAdminOrders: vi.fn(),
    listAllOrdersAdmin: vi.fn().mockResolvedValue([
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        status: 'paid',
        total: '299.90',
      },
    ]),
    updateOrderStatus: vi.fn(),
    confirmOrder: vi.fn().mockResolvedValue({
      message: 'Pedido atualizado com sucesso',
      orders: [],
      cart: [],
    }),
    updateOrderFulfillmentAdmin: vi.fn().mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      status: 'shipped',
    }),
  };

  const paymentsServiceMock = {
    createCheckoutSession: vi.fn().mockResolvedValue({
      sessionId: 'cs_test_123',
      url: 'https://checkout.stripe.com/pay/cs_test_123',
    }),
    handleStripeWebhook: vi.fn().mockResolvedValue({ received: true }),
    refundOrder: vi.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrdersController, PaymentsController],
      providers: [
        { provide: OrdersService, useValue: ordersServiceMock },
        { provide: PaymentsService, useValue: paymentsServiceMock },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => Record<string, unknown> } }) => {
          const req = context.switchToHttp().getRequest();
          req.user = { id: 'user-1', role: 'admin', email: 'admin@egames.com' };
          return true;
        },
      })
      .overrideGuard(AdminGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('POST /orders/:id/checkout creates a Stripe checkout session', async () => {
    const orderId = '550e8400-e29b-41d4-a716-446655440000';
    const res = await request(app.getHttpServer())
      .post(`/orders/${orderId}/checkout`)
      .send({})
      .expect(201);

    expect(res.body).toEqual({
      sessionId: 'cs_test_123',
      url: 'https://checkout.stripe.com/pay/cs_test_123',
    });
    expect(paymentsServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1', role: 'admin' }),
      orderId,
      expect.any(Object),
    );
  });

  it('POST /orders/:id/refund processes admin refund', async () => {
    const orderId = '550e8400-e29b-41d4-a716-446655440000';
    paymentsServiceMock.refundOrder.mockResolvedValue({
      refundId: 're_123',
      status: 'succeeded',
    });

    const res = await request(app.getHttpServer())
      .post(`/orders/${orderId}/refund`)
      .send({ reason: 'requested_by_customer' })
      .expect(201);

    expect(res.body).toEqual({
      refundId: 're_123',
      status: 'succeeded',
    });
    expect(paymentsServiceMock.refundOrder).toHaveBeenCalledTimes(1);
  });

  it('GET /orders/admin and PATCH /orders/admin/:id/status manage orders', async () => {
    const orderId = '550e8400-e29b-41d4-a716-446655440000';

    const listRes = await request(app.getHttpServer())
      .get('/orders/admin')
      .expect(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].status).toBe('paid');

    const patchRes = await request(app.getHttpServer())
      .patch(`/orders/admin/${orderId}/fulfillment`)
      .send({ status: 'shipped' })
      .expect(200);
    expect(patchRes.body.status).toBe('shipped');
  });

  it('POST /orders/:id/checkout accepts pix paymentMethod and rejects invalid paymentMethod', async () => {
    const orderId = '550e8400-e29b-41d4-a716-446655440000';
    paymentsServiceMock.createCheckoutSession.mockResolvedValue({
      sessionId: 'cs_pix_123',
      checkoutUrl: 'https://checkout.stripe.com/pay/cs_pix_123',
      paymentMethod: 'pix',
      pixDiscount: '10.00',
    });

    const okRes = await request(app.getHttpServer())
      .post(`/orders/${orderId}/checkout`)
      .send({ paymentMethod: 'pix' })
      .expect(201);
    expect(okRes.body.paymentMethod).toBe('pix');

    await request(app.getHttpServer())
      .post(`/orders/${orderId}/checkout`)
      .send({ paymentMethod: 'crypto' })
      .expect(400);
  });

  it('PATCH /orders/:id/confirm delegates orderId and dto without admin userId', async () => {
    const orderId = '550e8400-e29b-41d4-a716-446655440000';
    const res = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .send({ paymentMethod: 'pix' })
      .expect(200);

    expect(res.body.message).toBe('Pedido atualizado com sucesso');
    expect(ordersServiceMock.confirmOrder).toHaveBeenCalledWith(
      orderId,
      expect.objectContaining({ paymentMethod: 'pix' }),
    );
  });
});
