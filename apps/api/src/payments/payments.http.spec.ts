import {
  type ExecutionContext,
  ValidationPipe,
} from '@nestjs/common';
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { OrdersController } from '../orders/orders.controller.js';
import { OrdersService } from '../orders/orders.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { WebhooksController } from './webhooks.controller.js';

describe('Payments & Orders HTTP', () => {
  let app: NestNodeApplication;
  let paymentsServiceMock: Record<string, ReturnType<typeof vi.fn>>;
  let ordersServiceMock: Record<string, ReturnType<typeof vi.fn>>;
  let currentRole: 'client' | 'admin' = 'client';

  const orderUuid = '550e8400-e29b-41d4-a716-446655440000';

  beforeEach(async () => {
    currentRole = 'client';
    paymentsServiceMock = {
      createCheckoutSession: vi.fn().mockResolvedValue({
        checkoutUrl: 'https://checkout.stripe.com/pay/cs_123',
        sessionId: 'cs_123',
      }),
      refundOrder: vi.fn().mockResolvedValue({
        message: 'Reembolso total realizado com sucesso',
        refundId: 're_123',
        status: 'refunded',
        refundedAmount: '100.00',
      }),
      handleStripeWebhook: vi.fn().mockResolvedValue({ received: true }),
    };

    ordersServiceMock = {
      listUserOrders: vi.fn().mockResolvedValue([]),
      listAllOrdersAdmin: vi.fn().mockResolvedValue([]),
      updateOrderFulfillmentAdmin: vi.fn().mockResolvedValue({ id: orderUuid }),
      createOrder: vi.fn().mockResolvedValue({ orderId: orderUuid }),
      confirmOrder: vi.fn().mockResolvedValue({ message: 'ok' }),
      cancelOrder: vi.fn().mockResolvedValue({ message: 'ok' }),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentsController, WebhooksController, OrdersController],
      providers: [
        { provide: PaymentsService, useValue: paymentsServiceMock },
        { provide: OrdersService, useValue: ordersServiceMock },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest<{
            user?: JwtUserPayload;
          }>();
          req.user = {
            id: 'user-1',
            email: 'user@example.com',
            name: 'User',
            role: currentRole,
          };
          return true;
        },
      })
      .overrideGuard(AdminGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest<{
            user?: JwtUserPayload;
          }>();
          req.user = {
            id: 'user-1',
            email: 'user@example.com',
            name: 'User',
            role: currentRole,
          };
          return currentRole === 'admin';
        },
      })
      .compile();

    app = moduleRef.createNestApplication<NestNodeApplication>(
      new NodeAdapter(),
      { rawBody: true },
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST /orders/:id/checkout creates a checkout session for authenticated client', async () => {
    const res = await request(app.getHttpServer())
      .post(`/orders/${orderUuid}/checkout`)
      .send({ enableInstallments: true, maxInstallments: 6 })
      .expect(201);

    expect(res.body).toEqual({
      checkoutUrl: 'https://checkout.stripe.com/pay/cs_123',
      sessionId: 'cs_123',
    });
    expect(paymentsServiceMock.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1' }),
      orderUuid,
      expect.objectContaining({ enableInstallments: true, maxInstallments: 6 }),
    );
  });

  it('POST /orders/:id/refund forbids non-admin and allows admin', async () => {
    await request(app.getHttpServer())
      .post(`/orders/${orderUuid}/refund`)
      .send({})
      .expect(403);

    currentRole = 'admin';
    const res = await request(app.getHttpServer())
      .post(`/orders/${orderUuid}/refund`)
      .send({})
      .expect(201);

    expect(res.body.refundId).toBe('re_123');
  });

  it('PATCH /orders/:id/confirm is restricted to admin', async () => {
    await request(app.getHttpServer())
      .patch(`/orders/${orderUuid}/confirm`)
      .send({ paymentMethod: 'card' })
      .expect(403);

    currentRole = 'admin';
    await request(app.getHttpServer())
      .patch(`/orders/${orderUuid}/confirm`)
      .send({ paymentMethod: 'card' })
      .expect(200);
  });

  it('POST /webhooks/stripe forwards rawBody and stripe-signature header', async () => {
    const payload = JSON.stringify({ id: 'evt_test', type: 'charge.refunded' });

    const res = await request(app.getHttpServer())
      .post('/webhooks/stripe')
      .set('stripe-signature', 't=123,v1=abc')
      .set('content-type', 'application/json')
      .send(payload)
      .expect(200);

    expect(res.body).toEqual({ received: true });
    expect(paymentsServiceMock.handleStripeWebhook).toHaveBeenCalledTimes(1);
    const [rawBodyArg, sigArg] =
      paymentsServiceMock.handleStripeWebhook.mock.calls[0];
    expect(Buffer.isBuffer(rawBodyArg)).toBe(true);
    expect(rawBodyArg.toString('utf8')).toBe(payload);
    expect(sigArg).toBe('t=123,v1=abc');
  });
});
