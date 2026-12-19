import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { coupons } from '../coupons/coupons.schema.js';
import {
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
  aggregateQuantitiesByProduct,
  calculateItemsDiscountCents,
  type DbTransaction,
  lockAndCommitReservedStockInTx,
  releaseSingleOrderReservationInTx,
  removeConfirmedOrderItemsFromCartInTx,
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

  async findOpenCheckoutSessionsByOrderId(orderId: string) {
    return this.db
      .select({
        id: payments.id,
        stripeCheckoutSessionId: payments.stripeCheckoutSessionId,
      })
      .from(payments)
      .where(
        and(
          eq(payments.orderId, orderId),
          eq(payments.status, 'awaiting_payment'),
          isNotNull(payments.stripeCheckoutSessionId),
        ),
      );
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
    reservedUntil?: Date;
    installmentsCount?: number;
  }) {
    return this.db.transaction(async (tx) => {
      if (
        input.shipAddress !== undefined ||
        input.shipTax !== undefined ||
        input.reservedUntil !== undefined
      ) {
        await tx
          .update(orders)
          .set({
            ...(input.shipAddress !== undefined && {
              shipAddress: input.shipAddress,
            }),
            ...(input.shipTax !== undefined && {
              shipTax: input.shipTax,
            }),
            ...(input.reservedUntil !== undefined && {
              reservedUntil: input.reservedUntil,
            }),
          })
          .where(eq(orders.id, input.orderId));
      }

      const inserted = await tx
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
        .onConflictDoNothing()
        .returning();

      if (inserted.length > 0) {
        const created = inserted[0];
        await tx
          .update(payments)
          .set({
            status: 'failed',
            failureReason: 'Substituída por nova sessão de checkout',
          })
          .where(
            and(
              eq(payments.orderId, input.orderId),
              eq(payments.status, 'awaiting_payment'),
              ne(payments.id, created.id),
            ),
          );
        return created;
      }

      const [bySession] = await tx
        .select()
        .from(payments)
        .where(eq(payments.stripeCheckoutSessionId, input.stripeCheckoutSessionId))
        .limit(1);
      if (bySession) {
        return bySession;
      }

      const [byIdempotency] = await tx
        .select()
        .from(payments)
        .where(eq(payments.idempotencyKey, input.idempotencyKey))
        .limit(1);
      return byIdempotency;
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

  async deleteWebhookEvent(eventId: string): Promise<void> {
    await this.db
      .delete(stripeWebhookEvents)
      .where(eq(stripeWebhookEvents.eventId, eventId));
  }

  async extendOrderReservationForAsyncPayment(
    orderId: string,
    reservedUntil: Date,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [order] = await tx
        .select({
          id: orders.id,
          status: orders.status,
          reservedUntil: orders.reservedUntil,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .for('update');

      if (!order || order.status !== 'pending') {
        return;
      }

      const nextReservedUntil =
        order.reservedUntil && order.reservedUntil > reservedUntil
          ? order.reservedUntil
          : reservedUntil;

      await tx
        .update(orders)
        .set({ reservedUntil: nextReservedUntil })
        .where(eq(orders.id, orderId));
    });
  }

  private async findTargetPaymentForOrderInTx(
    tx: DbTransaction,
    input: {
      orderId: string;
      stripeCheckoutSessionId?: string;
      stripePaymentIntentId?: string;
      includePaidFallback?: boolean;
    },
  ) {
    if (input.stripeCheckoutSessionId) {
      const [bySession] = await tx
        .select()
        .from(payments)
        .where(
          eq(payments.stripeCheckoutSessionId, input.stripeCheckoutSessionId),
        )
        .limit(1);
      if (bySession) {
        return bySession;
      }
    }

    if (input.stripePaymentIntentId) {
      const [byIntent] = await tx
        .select()
        .from(payments)
        .where(eq(payments.stripePaymentIntentId, input.stripePaymentIntentId))
        .limit(1);
      if (byIntent) {
        return byIntent;
      }
    }

    const [latestAwaiting] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.orderId, input.orderId),
          eq(payments.status, 'awaiting_payment'),
        ),
      )
      .orderBy(desc(payments.createdAt))
      .limit(1);

    if (latestAwaiting || !input.includePaidFallback) {
      return latestAwaiting ?? null;
    }

    const [latestOrderPayment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.orderId, input.orderId))
      .orderBy(desc(payments.createdAt))
      .limit(1);

    return latestOrderPayment ?? null;
  }

  private async updatePaymentFromStripeInTx(
    tx: DbTransaction,
    input: {
      orderId: string;
      stripeCheckoutSessionId?: string;
      stripePaymentIntentId?: string;
      stripeChargeId?: string;
      paymentMethod?: string;
      installmentsCount?: number;
      installmentAmount?: string;
    },
    now: Date,
    options: { markPaid: boolean; includePaidFallback?: boolean },
  ): Promise<void> {
    const target = await this.findTargetPaymentForOrderInTx(tx, {
      orderId: input.orderId,
      stripeCheckoutSessionId: input.stripeCheckoutSessionId,
      stripePaymentIntentId: input.stripePaymentIntentId,
      includePaidFallback: options.includePaidFallback,
    });

    if (!target) {
      return;
    }

    const installmentsCount = input.installmentsCount ?? target.installmentsCount ?? 1;
    const needsBackfill =
      (options.markPaid && target.status === 'awaiting_payment') ||
      (Boolean(input.stripePaymentIntentId) && !target.stripePaymentIntentId) ||
      (Boolean(input.stripeChargeId) && !target.stripeChargeId);

    if (!needsBackfill && !options.markPaid) {
      return;
    }

    await tx
      .update(payments)
      .set({
        ...(options.markPaid && {
          status: 'paid' as const,
          paidAt: target.paidAt ?? now,
        }),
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
      .where(eq(payments.id, target.id));
  }

  async markOrderPaidFromStripe(input: {
    orderId: string;
    stripeCheckoutSessionId?: string;
    stripePaymentIntentId?: string;
    stripeChargeId?: string;
    paymentMethod?: string;
    amountPaid?: string;
    extraDiscountCents?: number;
    couponCode?: string;
    installmentsCount?: number;
    installmentAmount?: string;
  }): Promise<{
    confirmed: boolean;
    userId?: string;
    stockUnavailable?: boolean;
  }> {
    const normalizedCouponCode =
      input.couponCode?.trim().toUpperCase() || undefined;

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

      const now = new Date();

      if (
        existingOrder.status === 'finished' &&
        existingOrder.paymentStatus === 'paid'
      ) {
        await this.updatePaymentFromStripeInTx(tx, input, now, {
          markPaid: true,
          includePaidFallback: true,
        });
        return { confirmed: false, userId: existingOrder.userId };
      }

      const items = await tx
        .select({
          productId: orderItems.productId,
          price: orderItems.price,
          oldPrice: orderItems.oldPrice,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, input.orderId));

      if (existingOrder.status === 'canceled') {
        const validItems = items.filter(
          (item): item is { productId: string; price: string; oldPrice: string | null; quantity: number } =>
            Boolean(item.productId) && item.quantity > 0,
        );
        const aggregated = aggregateQuantitiesByProduct(validItems);
        if (aggregated.length > 0) {
          const productIds = aggregated.map((item) => item.productId);
          const lockedProducts = await tx
            .select({
              id: products.id,
              stockQuantity: products.stockQuantity,
            })
            .from(products)
            .where(inArray(products.id, productIds))
            .orderBy(asc(products.id))
            .for('update');

          const stockMap = new Map(
            lockedProducts.map((p) => [p.id, p.stockQuantity]),
          );
          const hasStock = aggregated.every(
            (item) => (stockMap.get(item.productId) ?? -1) >= item.quantity,
          );

          if (!hasStock) {
            await this.updatePaymentFromStripeInTx(tx, input, now, {
              markPaid: false,
            });
            return {
              confirmed: false,
              stockUnavailable: true,
              userId: existingOrder.userId,
            };
          }

          for (const item of aggregated) {
            await tx
              .update(products)
              .set({
                stockQuantity: sql`${products.stockQuantity} - ${item.quantity}`,
              })
              .where(eq(products.id, item.productId));
          }
        }
      } else if (existingOrder.status === 'pending') {
        await lockAndCommitReservedStockInTx(tx, items);
      }

      const itemsDiscountCents = calculateItemsDiscountCents(items);
      const extraDiscountCents = Math.max(
        0,
        Math.round(input.extraDiscountCents ?? 0),
      );
      const totalDiscountCents = itemsDiscountCents + extraDiscountCents;

      const installmentsCount = input.installmentsCount ?? 1;

      await tx
        .update(orders)
        .set({
          status: 'finished',
          paymentStatus: 'paid',
          fulfillmentStatus: 'processing',
          reservedUntil: null,
          canceledAt: null,
          cancelReason: null,
          paymentMethod: input.paymentMethod ?? existingOrder.paymentMethod ?? 'card',
          orderDate: existingOrder.orderDate ?? now.toISOString(),
          installmentsCount,
          discount: (totalDiscountCents / 100).toFixed(2),
          ...(normalizedCouponCode && { couponCode: normalizedCouponCode }),
          ...(input.installmentAmount !== undefined && {
            installmentAmount: input.installmentAmount,
          }),
          ...(input.amountPaid !== undefined && { total: input.amountPaid }),
        })
        .where(eq(orders.id, input.orderId));

      await removeConfirmedOrderItemsFromCartInTx(
        tx,
        existingOrder.userId,
        items,
      );

      await this.updatePaymentFromStripeInTx(tx, input, now, {
        markPaid: true,
      });

      if (normalizedCouponCode) {
        await tx
          .update(coupons)
          .set({
            usedCount: sql`${coupons.usedCount} + 1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(coupons.code, normalizedCouponCode),
              or(
                isNull(coupons.maxUses),
                lt(coupons.usedCount, coupons.maxUses),
              ),
            ),
          );
      }

      return { confirmed: true, userId: existingOrder.userId };
    });
  }

  async markLatePaymentRefundedOrDisputed(input: {
    orderId: string;
    stripeCheckoutSessionId?: string;
    stripePaymentIntentId?: string;
    status: 'refunded' | 'disputed';
    stripeRefundId?: string;
    refundedAmount?: string;
    failureReason?: string;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const target = await this.findTargetPaymentForOrderInTx(tx, {
        orderId: input.orderId,
        stripeCheckoutSessionId: input.stripeCheckoutSessionId,
        stripePaymentIntentId: input.stripePaymentIntentId,
        includePaidFallback: true,
      });

      if (!target) {
        return;
      }

      const now = new Date();
      await tx
        .update(payments)
        .set({
          status: input.status,
          ...(input.stripePaymentIntentId && {
            stripePaymentIntentId: input.stripePaymentIntentId,
          }),
          ...(input.stripeRefundId && { stripeRefundId: input.stripeRefundId }),
          ...(input.refundedAmount !== undefined && {
            refundedAmount: input.refundedAmount,
          }),
          ...(input.status === 'refunded' && { refundedAt: now }),
          ...(input.failureReason && { failureReason: input.failureReason }),
        })
        .where(eq(payments.id, target.id));

      await tx
        .update(orders)
        .set({ paymentStatus: input.status })
        .where(eq(orders.id, input.orderId));
    });
  }

  async markOrderPaymentFailedOrExpired(input: {
    orderId: string;
    reason: string;
    stripeCheckoutSessionId?: string;
    stripePaymentIntentId?: string;
    onlyCancelIfActiveSession?: boolean;
  }): Promise<{ canceledOrder: boolean }> {
    return this.db.transaction(async (tx) => {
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
        return { canceledOrder: false };
      }

      if (input.stripeCheckoutSessionId) {
        await tx
          .update(payments)
          .set({
            status: 'failed',
            failureReason: input.reason,
          })
          .where(
            and(
              eq(payments.stripeCheckoutSessionId, input.stripeCheckoutSessionId),
              eq(payments.status, 'awaiting_payment'),
            ),
          );
      } else if (input.stripePaymentIntentId) {
        await tx
          .update(payments)
          .set({
            status: 'failed',
            failureReason: input.reason,
          })
          .where(
            and(
              eq(payments.stripePaymentIntentId, input.stripePaymentIntentId),
              eq(payments.status, 'awaiting_payment'),
            ),
          );
      }

      if (existingOrder.status !== 'pending') {
        return { canceledOrder: false };
      }

      if (input.onlyCancelIfActiveSession && input.stripeCheckoutSessionId) {
        const orderPayments = await tx
          .select({
            id: payments.id,
            status: payments.status,
            stripeCheckoutSessionId: payments.stripeCheckoutSessionId,
          })
          .from(payments)
          .where(eq(payments.orderId, existingOrder.id))
          .orderBy(desc(payments.createdAt));

        if (orderPayments.length > 0) {
          const hasOtherActiveOrPaid = orderPayments.some(
            (p) =>
              p.stripeCheckoutSessionId !== input.stripeCheckoutSessionId &&
              (p.status === 'awaiting_payment' || p.status === 'paid'),
          );
          const latestPayment = orderPayments[0];
          const isLatestSession =
            latestPayment.stripeCheckoutSessionId ===
            input.stripeCheckoutSessionId;

          if (hasOtherActiveOrPaid || !isLatestSession) {
            return { canceledOrder: false };
          }
        }
      }

      await releaseSingleOrderReservationInTx(tx, existingOrder.id, input.reason);
      await tx
        .update(orders)
        .set({
          paymentStatus: 'failed',
          fulfillmentStatus: 'canceled',
        })
        .where(eq(orders.id, existingOrder.id));

      return { canceledOrder: true };
    });
  }

  async getRefundContextForOrder(orderId: string) {
    return this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .for('update');

      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.orderId, orderId))
        .orderBy(desc(payments.createdAt))
        .limit(1)
        .for('update');

      return {
        order: order ?? null,
        payment: payment ?? null,
      };
    });
  }

  async markOrderRefunded(input: {
    orderId: string;
    paymentId: string;
    stripeRefundId?: string;
    refundedAmount: string;
    isPartial: boolean;
    restoreStock?: boolean;
  }): Promise<{ updated: boolean }> {
    return this.db.transaction(async (tx) => {
      const [lockedOrder] = await tx
        .select({
          id: orders.id,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
        })
        .from(orders)
        .where(eq(orders.id, input.orderId))
        .limit(1)
        .for('update');

      const [lockedPayment] = await tx
        .select({
          id: payments.id,
          status: payments.status,
          refundedAmount: payments.refundedAmount,
          stripeRefundId: payments.stripeRefundId,
        })
        .from(payments)
        .where(eq(payments.id, input.paymentId))
        .limit(1)
        .for('update');

      if (!lockedOrder || !lockedPayment) {
        return { updated: false };
      }

      if (
        input.stripeRefundId &&
        lockedPayment.stripeRefundId &&
        lockedPayment.stripeRefundId === input.stripeRefundId
      ) {
        return { updated: false };
      }

      const paymentStatus = input.isPartial ? 'partially_refunded' : 'refunded';
      const currentRefundedCents = Math.round(
        Number(lockedPayment.refundedAmount ?? 0) * 100,
      );
      const incomingRefundedCents = Math.round(
        Number(input.refundedAmount) * 100,
      );

      if (
        incomingRefundedCents <= currentRefundedCents &&
        lockedPayment.status === paymentStatus
      ) {
        return { updated: false };
      }

      const alreadyCanceledOrRefunded =
        lockedOrder.status === 'canceled' ||
        lockedOrder.paymentStatus === 'refunded';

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
          ...(!input.isPartial &&
            !alreadyCanceledOrRefunded && {
              status: 'canceled',
              fulfillmentStatus: 'canceled',
              canceledAt: now,
              cancelReason: 'Pedido reembolsado via Stripe',
            }),
        })
        .where(eq(orders.id, input.orderId));

      if (
        input.restoreStock &&
        !input.isPartial &&
        !alreadyCanceledOrRefunded
      ) {
        const items = await tx
          .select({
            productId: orderItems.productId,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .where(eq(orderItems.orderId, input.orderId));

        const validItems = items.filter(
          (item): item is { productId: string; quantity: number } =>
            Boolean(item.productId) && item.quantity > 0,
        );
        const aggregated = aggregateQuantitiesByProduct(validItems);

        if (aggregated.length > 0) {
          const productIds = aggregated.map((item) => item.productId);
          await tx
            .select({ id: products.id })
            .from(products)
            .where(inArray(products.id, productIds))
            .orderBy(asc(products.id))
            .for('update');

          for (const item of aggregated) {
            await tx
              .update(products)
              .set({
                stockQuantity: sql`${products.stockQuantity} + ${item.quantity}`,
              })
              .where(eq(products.id, item.productId));
          }
        }
      }

      return { updated: true };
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
