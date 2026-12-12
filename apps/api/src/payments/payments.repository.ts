import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  cartItems,
  carts,
  type Database,
  orderItems,
  orders,
  payments,
  products,
  type ShipAddress,
  stripeWebhookEvents,
  users,
} from '../database/schema.js';
import {
  lockAndCommitReservedStockInTx,
  releaseSingleOrderReservationInTx,
} from '../database/stock-reservation.helper.js';

@Injectable()
export class PaymentsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findUserById(userId: string) {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        stripeCustomerId: users.stripeCustomerId,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return user ?? null;
  }

  async setUserStripeCustomerId(
    userId: string,
    stripeCustomerId: string,
  ): Promise<void> {
    await this.db
      .update(users)
      .set({ stripeCustomerId })
      .where(eq(users.id, userId));
  }

  async getOrderWithItemsForUser(orderId: string, userId: string) {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .limit(1);

    if (!order) {
      return null;
    }

    const rows = await this.db
      .select({
        item: orderItems,
        categoryId: products.categoryId,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(eq(orderItems.orderId, orderId));

    const items = rows.map((row) => ({
      ...row.item,
      categoryId: row.categoryId ?? null,
    }));

    return { order, items };
  }

  async findLatestPaymentByOrderId(orderId: string) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.orderId, orderId))
      .orderBy(desc(payments.createdAt))
      .limit(1);

    return payment ?? null;
  }

  async findPaymentByStripePaymentIntentId(paymentIntentId: string) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.stripePaymentIntentId, paymentIntentId))
      .limit(1);

    return payment ?? null;
  }

  async findPaymentByStripeCheckoutSessionId(sessionId: string) {
    const [payment] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.stripeCheckoutSessionId, sessionId))
      .limit(1);

    return payment ?? null;
  }

  async createPendingPayment(input: {
    orderId: string;
    userId: string;
    amount: string;
    currency: string;
    stripeCheckoutSessionId: string;
    stripePaymentIntentId?: string | null;
    idempotencyKey: string;
    shipAddress?: ShipAddress;
    shipTax?: string;
    installmentsCount?: number;
  }) {
    return this.db.transaction(async (tx) => {
      if (input.shipAddress !== undefined || input.shipTax !== undefined) {
        await tx
          .update(orders)
          .set({
            ...(input.shipAddress !== undefined && {
              shipAddress: input.shipAddress,
            }),
            ...(input.shipTax !== undefined && {
              shipTax: input.shipTax,
            }),
          })
          .where(eq(orders.id, input.orderId));
      }

      const [payment] = await tx
        .insert(payments)
        .values({
          orderId: input.orderId,
          userId: input.userId,
          provider: 'stripe',
          status: 'awaiting_payment',
          amount: input.amount,
          currency: input.currency,
          stripeCheckoutSessionId: input.stripeCheckoutSessionId,
          stripePaymentIntentId: input.stripePaymentIntentId ?? null,
          idempotencyKey: input.idempotencyKey,
          installmentsCount: input.installmentsCount ?? 1,
        })
        .returning();

      return payment;
    });
  }

  async recordWebhookEventIfNew(
    eventId: string,
    eventType: string,
  ): Promise<boolean> {
    const inserted = await this.db
      .insert(stripeWebhookEvents)
      .values({ eventId, eventType })
      .onConflictDoNothing({ target: stripeWebhookEvents.eventId })
      .returning({ id: stripeWebhookEvents.id });

    return inserted.length > 0;
  }

  async markOrderPaidFromStripe(input: {
    orderId: string;
    stripeCheckoutSessionId?: string;
    stripePaymentIntentId?: string;
    stripeChargeId?: string;
    paymentMethod?: string;
    amountPaid?: string;
    installmentsCount?: number;
    installmentAmount?: string;
  }): Promise<{
    confirmed: boolean;
    userId?: string;
  }> {
    return this.db.transaction(async (tx) => {
      const [existingOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, input.orderId))
        .limit(1)
        .for('update');

      if (!existingOrder) {
        return { confirmed: false };
      }

      if (
        existingOrder.status === 'finished' &&
        existingOrder.paymentStatus === 'paid'
      ) {
        return { confirmed: false, userId: existingOrder.userId };
      }

      const items = await tx
        .select({
          productId: orderItems.productId,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, input.orderId));

      if (existingOrder.status === 'pending') {
        await lockAndCommitReservedStockInTx(tx, items);
      }

      const installmentsCount = input.installmentsCount ?? 1;
      const now = new Date();

      await tx
        .update(orders)
        .set({
          status: 'finished',
          paymentStatus: 'paid',
          fulfillmentStatus: 'processing',
          reservedUntil: null,
          paymentMethod: input.paymentMethod ?? existingOrder.paymentMethod ?? 'card',
          orderDate: existingOrder.orderDate ?? now.toISOString(),
          installmentsCount,
          ...(input.installmentAmount !== undefined && {
            installmentAmount: input.installmentAmount,
          }),
          ...(input.amountPaid !== undefined && { total: input.amountPaid }),
        })
        .where(eq(orders.id, input.orderId));

      if (input.stripeCheckoutSessionId) {
        await tx
          .update(payments)
          .set({
            status: 'paid',
            paidAt: now,
            ...(input.stripePaymentIntentId && {
              stripePaymentIntentId: input.stripePaymentIntentId,
            }),
            ...(input.stripeChargeId && {
              stripeChargeId: input.stripeChargeId,
            }),
            ...(input.paymentMethod && { paymentMethod: input.paymentMethod }),
            installmentsCount,
            ...(input.installmentAmount !== undefined && {
              installmentAmount: input.installmentAmount,
            }),
          })
          .where(
            eq(payments.stripeCheckoutSessionId, input.stripeCheckoutSessionId),
          );
      } else if (input.stripePaymentIntentId) {
        await tx
          .update(payments)
          .set({
            status: 'paid',
            paidAt: now,
            ...(input.stripeChargeId && {
              stripeChargeId: input.stripeChargeId,
            }),
            ...(input.paymentMethod && { paymentMethod: input.paymentMethod }),
            installmentsCount,
            ...(input.installmentAmount !== undefined && {
              installmentAmount: input.installmentAmount,
            }),
          })
          .where(
            eq(payments.stripePaymentIntentId, input.stripePaymentIntentId),
          );
      }

      const [userCart] = await tx
        .select({ id: carts.id })
        .from(carts)
        .where(eq(carts.userId, existingOrder.userId))
        .limit(1);

      if (userCart) {
        await tx.delete(cartItems).where(eq(cartItems.cartId, userCart.id));
      }

      return { confirmed: true, userId: existingOrder.userId };
    });
  }

  async markOrderPaymentFailedOrExpired(input: {
    orderId: string;
    reason: string;
    stripeCheckoutSessionId?: string;
    stripePaymentIntentId?: string;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [existingOrder] = await tx
        .select({
          id: orders.id,
          status: orders.status,
        })
        .from(orders)
        .where(eq(orders.id, input.orderId))
        .limit(1)
        .for('update');

      if (!existingOrder) {
        return;
      }

      if (existingOrder.status === 'pending') {
        await releaseSingleOrderReservationInTx(tx, existingOrder.id, input.reason);
        await tx
          .update(orders)
          .set({
            paymentStatus: 'failed',
            fulfillmentStatus: 'canceled',
          })
          .where(eq(orders.id, existingOrder.id));
      }

      if (input.stripeCheckoutSessionId) {
        await tx
          .update(payments)
          .set({
            status: 'failed',
            failureReason: input.reason,
          })
          .where(
            eq(payments.stripeCheckoutSessionId, input.stripeCheckoutSessionId),
          );
      } else if (input.stripePaymentIntentId) {
        await tx
          .update(payments)
          .set({
            status: 'failed',
            failureReason: input.reason,
          })
          .where(
            eq(payments.stripePaymentIntentId, input.stripePaymentIntentId),
          );
      }
    });
  }

  async markOrderRefunded(input: {
    orderId: string;
    paymentId: string;
    stripeRefundId?: string;
    refundedAmount: string;
    isPartial: boolean;
    restoreStock?: boolean;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const paymentStatus = input.isPartial ? 'partially_refunded' : 'refunded';
      const now = new Date();

      await tx
        .update(payments)
        .set({
          status: paymentStatus,
          refundedAmount: input.refundedAmount,
          refundedAt: now,
          ...(input.stripeRefundId && { stripeRefundId: input.stripeRefundId }),
        })
        .where(eq(payments.id, input.paymentId));

      await tx
        .update(orders)
        .set({
          paymentStatus,
          ...(!input.isPartial && {
            status: 'canceled',
            fulfillmentStatus: 'canceled',
            canceledAt: now,
            cancelReason: 'Pedido reembolsado via Stripe',
          }),
        })
        .where(eq(orders.id, input.orderId));

      if (input.restoreStock && !input.isPartial) {
        const items = await tx
          .select({
            productId: orderItems.productId,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .where(eq(orderItems.orderId, input.orderId));

        for (const item of items) {
          if (item.productId && item.quantity > 0) {
            await tx
              .update(products)
              .set({
                stockQuantity: sql`${products.stockQuantity} + ${item.quantity}`,
              })
              .where(eq(products.id, item.productId));
          }
        }
      }
    });
  }

  async markOrderDisputed(orderId: string, paymentId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(payments)
        .set({ status: 'disputed' })
        .where(eq(payments.id, paymentId));

      await tx
        .update(orders)
        .set({ paymentStatus: 'disputed' })
        .where(eq(orders.id, orderId));
    });
  }
}
