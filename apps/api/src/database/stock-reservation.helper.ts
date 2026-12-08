import { and, asc, eq, gt, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import {
  cartItems,
  carts,
  type Database,
  orderItems,
  orders,
  payments,
  products,
} from './schema.js';

export const ORDER_RESERVATION_TTL_MINUTES = 30;
export const ORDER_RESERVATION_TTL_MS =
  ORDER_RESERVATION_TTL_MINUTES * 60 * 1000;
export const ORDER_EXPIRATION_CANCEL_REASON =
  'Tempo limite de pagamento (30 minutos) expirado';

export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export function getOrderExpirationDate(from = new Date()): Date {
  return new Date(from.getTime() + ORDER_RESERVATION_TTL_MS);
}

export function aggregateQuantitiesByProduct(
  items: Array<{ productId: string; quantity: number }>,
): Array<{ productId: string; quantity: number }> {
  const byProduct = new Map<string, number>();

  for (const item of items) {
    byProduct.set(
      item.productId,
      (byProduct.get(item.productId) ?? 0) + item.quantity,
    );
  }

  return Array.from(byProduct.entries())
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) => a.productId.localeCompare(b.productId));
}

export async function lockAndRestoreReservedStockInTx(
  tx: DbTransaction,
  items: Array<{ productId: string | null; quantity: number }>,
): Promise<void> {
  const validItems = items.filter(
    (item): item is { productId: string; quantity: number } =>
      Boolean(item.productId) && item.quantity > 0,
  );
  if (validItems.length === 0) {
    return;
  }

  const aggregated = aggregateQuantitiesByProduct(validItems);
  const productIds = aggregated.map((item) => item.productId);

  // Lock rows in deterministic order to avoid deadlocks under concurrency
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
        reservedQuantity: sql`GREATEST(0, ${products.reservedQuantity} - ${item.quantity})`,
      })
      .where(eq(products.id, item.productId));
  }
}

export async function lockAndCommitReservedStockInTx(
  tx: DbTransaction,
  items: Array<{ productId: string | null; quantity: number }>,
): Promise<void> {
  const validItems = items.filter(
    (item): item is { productId: string; quantity: number } =>
      Boolean(item.productId) && item.quantity > 0,
  );
  if (validItems.length === 0) {
    return;
  }

  const aggregated = aggregateQuantitiesByProduct(validItems);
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
        reservedQuantity: sql`GREATEST(0, ${products.reservedQuantity} - ${item.quantity})`,
      })
      .where(eq(products.id, item.productId));
  }
}

export function toCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined) {
    return 0;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.round(parsed * 100);
}

export function calculateItemsDiscountCents(
  items: Array<{
    price: string | number;
    oldPrice?: string | number | null;
    quantity: number;
  }>,
): number {
  return items.reduce((sum, item) => {
    const priceCents = toCents(item.price);
    const oldPriceCents =
      item.oldPrice !== null && item.oldPrice !== undefined
        ? toCents(item.oldPrice)
        : priceCents;
    return sum + Math.max(0, oldPriceCents - priceCents) * item.quantity;
  }, 0);
}

export async function removeConfirmedOrderItemsFromCartInTx(
  tx: DbTransaction,
  userId: string,
  items: Array<{ productId: string | null; quantity: number }>,
): Promise<void> {
  const validItems = items.filter(
    (item): item is { productId: string; quantity: number } =>
      Boolean(item.productId) && item.quantity > 0,
  );
  if (validItems.length === 0) {
    return;
  }

  const [userCart] = await tx
    .select({ id: carts.id })
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);

  if (!userCart) {
    return;
  }

  const aggregated = aggregateQuantitiesByProduct(validItems);
  for (const item of aggregated) {
    const deleted = await tx
      .delete(cartItems)
      .where(
        and(
          eq(cartItems.cartId, userCart.id),
          eq(cartItems.productId, item.productId),
          lte(cartItems.quantity, item.quantity),
        ),
      )
      .returning({ id: cartItems.id });

    if (deleted.length === 0) {
      await tx
        .update(cartItems)
        .set({
          quantity: sql`${cartItems.quantity} - ${item.quantity}`,
        })
        .where(
          and(
            eq(cartItems.cartId, userCart.id),
            eq(cartItems.productId, item.productId),
            gt(cartItems.quantity, item.quantity),
          ),
        );
    }
  }
}

export async function releaseSingleOrderReservationInTx(
  tx: DbTransaction,
  orderId: string,
  cancelReason: string,
  now = new Date(),
): Promise<void> {
  const items = await tx
    .select({
      productId: orderItems.productId,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  await tx
    .update(orders)
    .set({
      status: 'canceled',
      fulfillmentStatus: 'canceled',
      canceledAt: now,
      reservedUntil: null,
      cancelReason,
    })
    .where(eq(orders.id, orderId));

  await tx
    .update(orders)
    .set({
      paymentStatus: 'failed',
    })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.paymentStatus, 'awaiting_payment'),
      ),
    );

  await tx
    .update(payments)
    .set({
      status: 'failed',
      failureReason: cancelReason,
    })
    .where(
      and(
        eq(payments.orderId, orderId),
        eq(payments.status, 'awaiting_payment'),
      ),
    );

  await lockAndRestoreReservedStockInTx(tx, items);
}

export async function releaseExpiredOrderReservationsInTx(
  tx: DbTransaction,
  now = new Date(),
  batchSize = 50,
): Promise<string[]> {
  const expiredOrders = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.status, 'pending'),
        isNotNull(orders.reservedUntil),
        lte(orders.reservedUntil, now),
      ),
    )
    .orderBy(asc(orders.reservedUntil))
    .limit(batchSize)
    .for('update', { skipLocked: true });

  if (expiredOrders.length === 0) {
    return [];
  }

  const expiredIds = expiredOrders.map((o) => o.id);
  const items = await tx
    .select({
      productId: orderItems.productId,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(inArray(orderItems.orderId, expiredIds));

  await tx
    .update(orders)
    .set({
      status: 'canceled',
      fulfillmentStatus: 'canceled',
      canceledAt: now,
      reservedUntil: null,
      cancelReason: ORDER_EXPIRATION_CANCEL_REASON,
    })
    .where(inArray(orders.id, expiredIds));

  await tx
    .update(orders)
    .set({
      paymentStatus: 'failed',
    })
    .where(
      and(
        inArray(orders.id, expiredIds),
        eq(orders.paymentStatus, 'awaiting_payment'),
      ),
    );

  await tx
    .update(payments)
    .set({
      status: 'failed',
      failureReason: ORDER_EXPIRATION_CANCEL_REASON,
    })
    .where(
      and(
        inArray(payments.orderId, expiredIds),
        eq(payments.status, 'awaiting_payment'),
      ),
    );

  await lockAndRestoreReservedStockInTx(tx, items);

  return expiredIds;
}
