import { and, asc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import {
  type Database,
  orderItems,
  orders,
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
      canceledAt: now,
      reservedUntil: null,
      cancelReason,
    })
    .where(eq(orders.id, orderId));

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
      canceledAt: now,
      reservedUntil: null,
      cancelReason: ORDER_EXPIRATION_CANCEL_REASON,
    })
    .where(inArray(orders.id, expiredIds));

  await lockAndRestoreReservedStockInTx(tx, items);

  return expiredIds;
}
