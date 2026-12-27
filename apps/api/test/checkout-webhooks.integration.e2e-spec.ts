import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import Stripe from 'stripe';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  coupons,
  orders,
  payments,
  products,
  relations,
  stripeWebhookEvents,
  users,
} from '../src/database/schema.js';
import { StripeService } from '../src/payments/stripe.service.js';

const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)(
  'Checkout, Signed Stripe Webhooks, Guards & Real Postgres/Redis (E2E)',
  () => {
    let app: NestNodeApplication;
    let pool: Pool;
    let db: NodePgDatabase<typeof relations>;
    let jwtService: JwtService;

    const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const webhookSecret =
      process.env.STRIPE_WEBHOOK_SECRET || 'whsec_test_e2e_secret';
    process.env.STRIPE_WEBHOOK_SECRET = webhookSecret;

    const stripeSdk = new Stripe('sk_test_e2e_stub');

    let clientUserId: string;
    let adminUserId: string;
    let clientToken: string;
    let adminToken: string;
    let productId: string;
    let couponId: string;
    const couponCode = `E2E10-${runId.toUpperCase()}`;

    const createdEventIds: string[] = [];
    let sessionCounter = 0;

    let firstOrderId: string;
    let firstSessionId: string;
    let firstPaymentIntentId: string;
    let secondOrderId: string;
    let secondSessionId: string;

    const signStripePayload = (event: Record<string, unknown>) => {
      const payload = JSON.stringify(event);
      const signature = stripeSdk.webhooks.generateTestHeaderString({
        payload,
        secret: webhookSecret,
      });
      return { payload, signature };
    };

    const stripeServiceStub = {
      getCurrency: () => 'brl',
      createCustomer: async (input: {
        email: string;
        name: string;
        userId: string;
      }) => ({
        id: `cus_e2e_${input.userId.slice(0, 8)}`,
        email: input.email,
        name: input.name,
      }),
      createCoupon: async () => ({
        id: `cpn_stripe_${runId}`,
      }),
      createCheckoutSession: async (
        params: Stripe.Checkout.SessionCreateParams,
      ) => {
        sessionCounter += 1;
        const sid = `cs_e2e_${runId}_${sessionCounter}`;
        const pi = `pi_e2e_${runId}_${sessionCounter}`;
        return {
          id: sid,
          url: `https://checkout.stripe.com/c/pay/${sid}`,
          payment_intent: pi,
          expires_at: params.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
        };
      },
      expireCheckoutSession: async (sessionId: string) => ({
        id: sessionId,
        status: 'expired',
      }),
      retrievePaymentIntent: async (paymentIntentId: string) => ({
        id: paymentIntentId,
        amount: 17100,
        amount_received: 17100,
        payment_method_types: ['pix'],
        latest_charge: {
          id: `ch_e2e_${paymentIntentId}`,
          payment_method_details: {
            type: 'pix',
          },
        },
      }),
      createRefund: async (params: Stripe.RefundCreateParams) => ({
        id: `re_e2e_${runId}`,
        amount: params.amount ?? 17100,
        status: 'succeeded',
      }),
      constructWebhookEvent: (rawBody: Buffer, signature: string) => {
        return stripeSdk.webhooks.constructEvent(
          rawBody,
          signature,
          webhookSecret,
        );
      },
    };

    beforeAll(async () => {
      pool = new Pool({ connectionString: process.env.DATABASE_URL });
      db = drizzle({ client: pool, relations });

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(StripeService)
        .useValue(stripeServiceStub)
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

      jwtService = moduleRef.get(JwtService);

      const [clientUser] = await db
        .insert(users)
        .values({
          name: 'E2E Client',
          email: `client-${runId}@e2e.local`,
          role: 'client',
          emailVerified: true,
        })
        .returning();

      const [adminUser] = await db
        .insert(users)
        .values({
          name: 'E2E Admin',
          email: `admin-${runId}@e2e.local`,
          role: 'admin',
          emailVerified: true,
        })
        .returning();

      clientUserId = clientUser.id;
      adminUserId = adminUser.id;

      clientToken = await jwtService.signAsync({
        id: clientUser.id,
        email: clientUser.email,
        name: clientUser.name,
        role: clientUser.role,
      });

      adminToken = await jwtService.signAsync({
        id: adminUser.id,
        email: adminUser.email,
        name: adminUser.name,
        role: adminUser.role,
      });

      const [seededProduct] = await db
        .insert(products)
        .values({
          title: `Headset E2E ${runId}`,
          description: 'Produto de teste E2E',
          images: ['https://example.com/headset.png'],
          price: '100.00',
          slug: `headset-e2e-${runId}`,
          category: 'perifericos',
          section: 'destaques',
          tags: ['e2e'],
          stockQuantity: 10,
          reservedQuantity: 0,
        })
        .returning();

      productId = seededProduct.id;

      const [seededCoupon] = await db
        .insert(coupons)
        .values({
          code: couponCode,
          discountType: 'percentage',
          discountValue: '10.00',
          maxUses: 5,
          usedCount: 0,
          isActive: true,
        })
        .returning();

      couponId = seededCoupon.id;
    });

    afterAll(async () => {
      try {
        if (createdEventIds.length > 0) {
          await db
            .delete(stripeWebhookEvents)
            .where(inArray(stripeWebhookEvents.eventId, createdEventIds));
        }
        if (couponId) {
          await db.delete(coupons).where(eq(coupons.id, couponId));
        }
        if (productId) {
          await db.delete(products).where(eq(products.id, productId));
        }
        const userIds = [clientUserId, adminUserId].filter(Boolean);
        if (userIds.length > 0) {
          await db.delete(users).where(inArray(users.id, userIds));
        }
      } finally {
        await app?.close();
        await pool?.end();
      }
    });

    describe('a) AuthGuard & AdminGuard', () => {
      it('rejects unauthenticated requests to protected endpoints with 401', async () => {
        await request(app.getHttpServer()).get('/orders/admin').expect(401);
        await request(app.getHttpServer())
          .post('/orders')
          .send({})
          .expect(401);
      });

      it('rejects authenticated client requests to admin endpoints with 403', async () => {
        const fakeOrderId = '550e8400-e29b-41d4-a716-446655440000';

        await request(app.getHttpServer())
          .get('/orders/admin')
          .set('Authorization', `Bearer ${clientToken}`)
          .expect(403);

        await request(app.getHttpServer())
          .patch(`/orders/admin/${fakeOrderId}/fulfillment`)
          .set('Authorization', `Bearer ${clientToken}`)
          .send({ fulfillmentStatus: 'shipped' })
          .expect(403);

        await request(app.getHttpServer())
          .post(`/orders/${fakeOrderId}/refund`)
          .set('Authorization', `Bearer ${clientToken}`)
          .send({})
          .expect(403);
      });
    });

    describe('b) Full Checkout + Coupon + Signed Webhook + Idempotency', () => {
      it('adds items to cart, creates order reserving stock, starts checkout, processes signed webhook and is idempotent', async () => {
        await request(app.getHttpServer())
          .post('/users/me/cart')
          .set('Authorization', `Bearer ${clientToken}`)
          .send({ productId, quantity: 2 })
          .expect(200);

        const orderRes = await request(app.getHttpServer())
          .post('/orders')
          .set('Authorization', `Bearer ${clientToken}`)
          .send({})
          .expect(201);

        firstOrderId = orderRes.body.orderId;
        expect(firstOrderId).toBeTruthy();

        const [productAfterOrder] = await db
          .select()
          .from(products)
          .where(eq(products.id, productId));
        expect(productAfterOrder.reservedQuantity).toBe(2);
        expect(productAfterOrder.stockQuantity).toBe(8);

        const checkoutRes = await request(app.getHttpServer())
          .post(`/orders/${firstOrderId}/checkout`)
          .set('Authorization', `Bearer ${clientToken}`)
          .send({ couponCode, paymentMethod: 'pix' })
          .expect(201);

        firstSessionId = checkoutRes.body.sessionId;
        expect(firstSessionId).toBeTruthy();
        expect(checkoutRes.body.checkoutUrl).toContain(firstSessionId);

        const [paymentRow] = await db
          .select()
          .from(payments)
          .where(eq(payments.stripeCheckoutSessionId, firstSessionId));
        expect(paymentRow).toBeDefined();
        expect(paymentRow.orderId).toBe(firstOrderId);
        firstPaymentIntentId = paymentRow.stripePaymentIntentId!;
        expect(firstPaymentIntentId).toBeTruthy();

        // Invalid signature must return 400
        await request(app.getHttpServer())
          .post('/webhooks/stripe')
          .set('Content-Type', 'application/json')
          .set('stripe-signature', 't=123,v1=invalidsig')
          .send(JSON.stringify({ id: 'evt_invalid', type: 'ping' }))
          .expect(400);

        // Validly signed checkout.session.completed event
        const eventId = `evt_completed_${runId}`;
        createdEventIds.push(eventId);
        const completedEvent = {
          id: eventId,
          object: 'event',
          type: 'checkout.session.completed',
          data: {
            object: {
              id: firstSessionId,
              object: 'checkout.session',
              payment_status: 'paid',
              payment_intent: firstPaymentIntentId,
              payment_method_types: ['pix'],
              amount_total: 17100,
              metadata: {
                orderId: firstOrderId,
                userId: clientUserId,
                couponCode,
                discountCents: '2000',
                pixDiscountCents: '900',
              },
            },
          },
        };

        const { payload, signature } = signStripePayload(completedEvent);

        await request(app.getHttpServer())
          .post('/webhooks/stripe')
          .set('Content-Type', 'application/json')
          .set('stripe-signature', signature)
          .send(payload)
          .expect(200);

        // Verify Postgres state after webhook
        const [paidOrder] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, firstOrderId));
        expect(paidOrder.status).toBe('finished');
        expect(paidOrder.paymentStatus).toBe('paid');
        expect(paidOrder.couponCode).toBe(couponCode);

        const [productAfterPay] = await db
          .select()
          .from(products)
          .where(eq(products.id, productId));
        expect(productAfterPay.stockQuantity).toBe(8);
        expect(productAfterPay.reservedQuantity).toBe(0);

        const [couponAfterPay] = await db
          .select()
          .from(coupons)
          .where(eq(coupons.id, couponId));
        expect(couponAfterPay.usedCount).toBe(1);

        const [recordedEvent] = await db
          .select()
          .from(stripeWebhookEvents)
          .where(eq(stripeWebhookEvents.eventId, eventId));
        expect(recordedEvent).toBeDefined();

        // Idempotency: re-sending exact same signed event must return 200 without double-decrementing
        const replayRes = await request(app.getHttpServer())
          .post('/webhooks/stripe')
          .set('Content-Type', 'application/json')
          .set('stripe-signature', signature)
          .send(payload)
          .expect(200);
        expect(replayRes.body).toEqual({ received: true, duplicate: true });

        const [productAfterReplay] = await db
          .select()
          .from(products)
          .where(eq(products.id, productId));
        expect(productAfterReplay.stockQuantity).toBe(8);

        const [couponAfterReplay] = await db
          .select()
          .from(coupons)
          .where(eq(coupons.id, couponId));
        expect(couponAfterReplay.usedCount).toBe(1);
      });
    });

    describe('c) Signed Webhook checkout.session.expired releases reserved stock', () => {
      it('cancels the pending order and releases reserved stock when session expires', async () => {
        await request(app.getHttpServer())
          .post('/users/me/cart')
          .set('Authorization', `Bearer ${clientToken}`)
          .send({ productId, quantity: 3 })
          .expect(200);

        const orderRes = await request(app.getHttpServer())
          .post('/orders')
          .set('Authorization', `Bearer ${clientToken}`)
          .send({})
          .expect(201);

        secondOrderId = orderRes.body.orderId;

        const [productReserved] = await db
          .select()
          .from(products)
          .where(eq(products.id, productId));
        expect(productReserved.reservedQuantity).toBe(3);

        const checkoutRes = await request(app.getHttpServer())
          .post(`/orders/${secondOrderId}/checkout`)
          .set('Authorization', `Bearer ${clientToken}`)
          .send({ paymentMethod: 'card' })
          .expect(201);

        secondSessionId = checkoutRes.body.sessionId;

        const expiredEventId = `evt_expired_${runId}`;
        createdEventIds.push(expiredEventId);
        const expiredEvent = {
          id: expiredEventId,
          object: 'event',
          type: 'checkout.session.expired',
          data: {
            object: {
              id: secondSessionId,
              object: 'checkout.session',
              metadata: {
                orderId: secondOrderId,
                userId: clientUserId,
              },
            },
          },
        };

        const { payload, signature } = signStripePayload(expiredEvent);

        await request(app.getHttpServer())
          .post('/webhooks/stripe')
          .set('Content-Type', 'application/json')
          .set('stripe-signature', signature)
          .send(payload)
          .expect(200);

        const [canceledOrder] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, secondOrderId));
        expect(canceledOrder.status).toBe('canceled');

        const [productReleased] = await db
          .select()
          .from(products)
          .where(eq(products.id, productId));
        expect(productReleased.reservedQuantity).toBe(0);
        expect(productReleased.stockQuantity).toBe(8);
      });
    });

    describe('d) Admin Fulfillment + Admin Refund + Signed Webhook charge.refunded', () => {
      it('allows admin to update fulfillment, refund, and process charge.refunded webhook', async () => {
        await request(app.getHttpServer())
          .patch(`/orders/admin/${firstOrderId}/fulfillment`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            fulfillmentStatus: 'shipped',
            trackingCode: 'BR123456789BR',
          })
          .expect(200);

        const [shippedOrder] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, firstOrderId));
        expect(shippedOrder.fulfillmentStatus).toBe('shipped');
        expect(shippedOrder.trackingCode).toBe('BR123456789BR');

        await request(app.getHttpServer())
          .post(`/orders/${firstOrderId}/refund`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reason: 'requested_by_customer' })
          .expect(201);

        const refundedEventId = `evt_refunded_${runId}`;
        createdEventIds.push(refundedEventId);
        const chargeRefundedEvent = {
          id: refundedEventId,
          object: 'event',
          type: 'charge.refunded',
          data: {
            object: {
              id: `ch_e2e_${firstPaymentIntentId}`,
              object: 'charge',
              payment_intent: firstPaymentIntentId,
              amount: 17100,
              amount_refunded: 17100,
            },
          },
        };

        const { payload, signature } = signStripePayload(chargeRefundedEvent);

        await request(app.getHttpServer())
          .post('/webhooks/stripe')
          .set('Content-Type', 'application/json')
          .set('stripe-signature', signature)
          .send(payload)
          .expect(200);

        const [refundedOrder] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, firstOrderId));
        expect(refundedOrder.paymentStatus).toBe('refunded');
      });

      it('allows admin to list orders via GET /orders/admin', async () => {
        const listRes = await request(app.getHttpServer())
          .get('/orders/admin')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        const found = (listRes.body as Array<{ id: string }>).find(
          (o) => o.id === firstOrderId,
        );
        expect(found).toBeDefined();
      });
    });

    describe('e) Healthcheck & Shipping Quote with Real Postgres + Redis', () => {
      it('GET /health reports database and redis up', async () => {
        const res = await request(app.getHttpServer())
          .get('/health')
          .expect(200);

        expect(res.body.status).toBe('ok');
        expect(res.body.checks.database.status).toBe('up');
        expect(res.body.checks.redis.status).toBe('up');
        if (process.env.E2E_USE_REDIS === 'true' && process.env.REDIS_URL) {
          expect(res.body.checks.redis.mode).toBe('redis');
        }
      });

      it('POST /shipping/quote calculates shipping options for seeded product and valid CEP', async () => {
        const res = await request(app.getHttpServer())
          .post('/shipping/quote')
          .send({
            cep: '01310-100',
            items: [{ productId, quantity: 1 }],
          })
          .expect(201);

        expect(Array.isArray(res.body.options)).toBe(true);
        expect(res.body.options.length).toBeGreaterThan(0);
      });
    });
  },
);
