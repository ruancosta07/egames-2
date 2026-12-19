import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  cartItems,
  carts,
  type Database,
  type FulfillmentStatus,
  orderItems,
  orders,
  type OrderStatus,
  type PaymentStatus,
  products,
  type ShipAddress,
} from '../database/schema.js';
import {
  ORDER_EXPIRATION_CANCEL_REASON,
  aggregateQuantitiesByProduct,
  calculateItemsDiscountCents,
  getOrderExpirationDate,
  lockAndCommitReservedStockInTx,
  releaseExpiredOrderReservationsInTx,
  releaseSingleOrderReservationInTx,
  removeConfirmedOrderItemsFromCartInTx,
  toCents,
} from '../database/stock-reservation.helper.js';

export interface RequestedOrderItemInput {
  productId: string;
  quantity: number;
}

export interface ConfirmOrderData {
  paymentMethod: string;
  shipAddress?: ShipAddress;
  orderDate?: string;
  shipTax?: string;
}

export type CreateOrderResult =
  | {
      status: 'created';
      order: {
        id: string;
        reservedUntil: Date | null;
      };
    }
  | { status: 'empty_cart' }
  | { status: 'product_not_found'; productId: string }
  | {
      status: 'insufficient_stock';
      productId: string;
      title: string;
      availableStock: number;
      requestedQuantity: number;
    };

export type ConfirmOrderResult =
  | { status: 'confirmed'; userId: string }
  | { status: 'not_found' }
  | { status: 'already_finished' }
  | { status: 'already_canceled' }
  | { status: 'expired' };

export type UpdateOrderFulfillmentResult =
  | {
      status: 'updated';
      order: typeof orders.$inferSelect;
      previousFulfillmentStatus: FulfillmentStatus;
    }
  | { status: 'not_found' }
  | { status: 'canceled_order' }
  | { status: 'unpaid_order' };

class InsufficientStockAbortError extends Error {
  constructor(
    public readonly details: {
      productId: string;
      title: string;
      availableStock: number;
      requestedQuantity: number;
    },
  ) {
    super(`Insufficient stock for product ${details.productId}`);
    this.name = 'InsufficientStockAbortError';
  }
}

export type CancelOrderResult =
  | { status: 'canceled' }
  | { status: 'not_found' }
  | { status: 'already_finished' }
  | { status: 'already_canceled' };

@Injectable()
export class OrdersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async cancelExpiredPendingOrders(now = new Date()): Promise<number> {
    return this.db.transaction(async (tx) => {
      const canceledIds = await releaseExpiredOrderReservationsInTx(tx, now);
      return canceledIds.length;
    });
  }

  async createOrderWithStockReservation(input: {
    userId: string;
    requestedItems?: RequestedOrderItemInput[];
    now?: Date;
  }): Promise<CreateOrderResult> {
    const now = input.now ?? new Date();

    await this.db.transaction((tx) =>
      releaseExpiredOrderReservationsInTx(tx, now),
    );

    try {
      return await this.db.transaction(async (tx) => {
        let itemsToReserve: RequestedOrderItemInput[];
        if (input.requestedItems && input.requestedItems.length > 0) {
          itemsToReserve = aggregateQuantitiesByProduct(input.requestedItems);
        } else {
          const [userCart] = await tx
            .select({ id: carts.id })
            .from(carts)
            .where(eq(carts.userId, input.userId))
            .limit(1);

          if (!userCart) {
            return { status: 'empty_cart' };
          }

          const rows = await tx
            .select({
              productId: cartItems.productId,
              quantity: cartItems.quantity,
            })
            .from(cartItems)
            .where(eq(cartItems.cartId, userCart.id));

          if (rows.length === 0) {
            return { status: 'empty_cart' };
          }

          itemsToReserve = aggregateQuantitiesByProduct(rows);
        }

        const productIds = itemsToReserve.map((item) => item.productId);
        const lockedProducts = await tx
          .select()
          .from(products)
          .where(inArray(products.id, productIds))
          .orderBy(asc(products.id))
          .for('update');

        const productMap = new Map(lockedProducts.map((p) => [p.id, p]));

        for (const requested of itemsToReserve) {
          const product = productMap.get(requested.productId);
          if (!product) {
            return {
              status: 'product_not_found',
              productId: requested.productId,
            };
          }
          if (product.stockQuantity < requested.quantity) {
            return {
              status: 'insufficient_stock',
              productId: product.id,
              title: product.title,
              availableStock: product.stockQuantity,
              requestedQuantity: requested.quantity,
            };
          }
        }

        for (const requested of itemsToReserve) {
          const product = productMap.get(requested.productId)!;
          const [reserved] = await tx
            .update(products)
            .set({
              stockQuantity: sql`${products.stockQuantity} - ${requested.quantity}`,
              reservedQuantity: sql`${products.reservedQuantity} + ${requested.quantity}`,
            })
            .where(
              and(
                eq(products.id, requested.productId),
                gte(products.stockQuantity, requested.quantity),
              ),
            )
            .returning({ id: products.id });

          if (!reserved) {
            throw new InsufficientStockAbortError({
              productId: product.id,
              title: product.title,
              availableStock: product.stockQuantity,
              requestedQuantity: requested.quantity,
            });
          }
        }

        let totalCents = 0;
        let discountCents = 0;
        const orderItemsPayload = itemsToReserve.map((requested) => {
          const product = productMap.get(requested.productId)!;
          const priceCents = toCents(product.price);
          const oldPriceCents =
            product.oldPrice !== null && product.oldPrice !== undefined
              ? toCents(product.oldPrice)
              : priceCents;

          totalCents += priceCents * requested.quantity;
          discountCents +=
            Math.max(0, oldPriceCents - priceCents) * requested.quantity;

          return {
            productId: product.id,
            title: product.title,
            price: product.price,
            oldPrice: product.oldPrice,
            images: product.images,
            slug: product.slug,
            quantity: requested.quantity,
          };
        });

        const reservedUntil = getOrderExpirationDate(now);
        const [order] = await tx
          .insert(orders)
          .values({
            userId: input.userId,
            status: 'pending',
            total: (totalCents / 100).toFixed(2),
            discount: (discountCents / 100).toFixed(2),
            reservedUntil,
          })
          .returning({
            id: orders.id,
            reservedUntil: orders.reservedUntil,
          });

        await tx.insert(orderItems).values(
          orderItemsPayload.map((item) => ({
            orderId: order.id,
            ...item,
          })),
        );

        return {
          status: 'created',
          order,
        };
      });
    } catch (error) {
      if (error instanceof InsufficientStockAbortError) {
        return {
          status: 'insufficient_stock',
          ...error.details,
        };
      }
      throw error;
    }
  }

  async confirmOrderWithStockCommit(
    orderId: string,
    data: ConfirmOrderData,
    now = new Date(),
  ): Promise<ConfirmOrderResult> {
    return this.db.transaction(async (tx) => {
      const [existingOrder] = await tx
        .select({
          id: orders.id,
          userId: orders.userId,
          status: orders.status,
          reservedUntil: orders.reservedUntil,
          orderDate: orders.orderDate,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .for('update');

      if (!existingOrder) {
        return { status: 'not_found' };
      }

      if (existingOrder.status === 'finished') {
        return { status: 'already_finished' };
      }

      if (existingOrder.status === 'canceled') {
        return { status: 'already_canceled' };
      }

      if (
        existingOrder.reservedUntil &&
        existingOrder.reservedUntil.getTime() <= now.getTime()
      ) {
        await releaseSingleOrderReservationInTx(
          tx,
          existingOrder.id,
          ORDER_EXPIRATION_CANCEL_REASON,
          now,
        );
        return { status: 'expired' };
      }

      const items = await tx
        .select({
          productId: orderItems.productId,
          price: orderItems.price,
          oldPrice: orderItems.oldPrice,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));

      await lockAndCommitReservedStockInTx(tx, items);

      const itemsSubtotalCents = items.reduce(
        (sum, item) => sum + toCents(item.price) * item.quantity,
        0,
      );
      const itemsDiscountCents = calculateItemsDiscountCents(items);
      const shipTaxCents = data.shipTax ? toCents(data.shipTax) : 0;
      const authoritativeTotal = (
        (itemsSubtotalCents + shipTaxCents) /
        100
      ).toFixed(2);

      await tx
        .update(orders)
        .set({
          status: 'finished',
          paymentStatus: 'paid',
          fulfillmentStatus: 'processing',
          reservedUntil: null,
          paymentMethod: data.paymentMethod,
          total: authoritativeTotal,
          discount: (itemsDiscountCents / 100).toFixed(2),
          ...(data.shipAddress !== undefined && {
            shipAddress: data.shipAddress,
          }),
          orderDate: data.orderDate ?? existingOrder.orderDate ?? now.toISOString(),
          ...(data.shipTax !== undefined && {
            shipTax: (shipTaxCents / 100).toFixed(2),
          }),
        })
        .where(eq(orders.id, orderId));

      await removeConfirmedOrderItemsFromCartInTx(
        tx,
        existingOrder.userId,
        items,
      );

      return { status: 'confirmed', userId: existingOrder.userId };
    });
  }

  async cancelOrderAndReleaseStock(
    orderId: string,
    userId: string,
    reason = 'Cancelado pelo usuário',
    now = new Date(),
  ): Promise<CancelOrderResult> {
    return this.db.transaction(async (tx) => {
      const [existingOrder] = await tx
        .select({
          id: orders.id,
          status: orders.status,
        })
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
        .limit(1)
        .for('update');

      if (!existingOrder) {
        return { status: 'not_found' };
      }

      if (existingOrder.status === 'finished') {
        return { status: 'already_finished' };
      }

      if (existingOrder.status === 'canceled') {
        return { status: 'already_canceled' };
      }

      await releaseSingleOrderReservationInTx(tx, existingOrder.id, reason, now);
      return { status: 'canceled' };
    });
  }

  async listAllOrders(filters?: {
    status?: OrderStatus;
    paymentStatus?: PaymentStatus;
    fulfillmentStatus?: FulfillmentStatus;
  }) {
    const whereFilter = {
      ...(filters?.status && { status: filters.status }),
      ...(filters?.paymentStatus && { paymentStatus: filters.paymentStatus }),
      ...(filters?.fulfillmentStatus && {
        fulfillmentStatus: filters.fulfillmentStatus,
      }),
    };

    return this.db.query.orders.findMany({
      ...(Object.keys(whereFilter).length > 0 && { where: whereFilter }),
      with: {
        items: true,
        payments: true,
      },
      orderBy: () => [desc(orders.createdAt)],
    });
  }

  async updateOrderFulfillment(
    orderId: string,
    data: {
      fulfillmentStatus?: FulfillmentStatus;
      trackingCode?: string;
    },
  ): Promise<UpdateOrderFulfillmentResult> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: orders.id,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          fulfillmentStatus: orders.fulfillmentStatus,
        })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1)
        .for('update');

      if (!existing) {
        return { status: 'not_found' };
      }

      if (
        data.fulfillmentStatus === 'shipped' ||
        data.fulfillmentStatus === 'delivered'
      ) {
        if (
          existing.status === 'canceled' ||
          existing.fulfillmentStatus === 'canceled'
        ) {
          return { status: 'canceled_order' };
        }

        if (existing.paymentStatus !== 'paid') {
          return { status: 'unpaid_order' };
        }
      }

      const [updated] = await tx
        .update(orders)
        .set({
          ...(data.fulfillmentStatus !== undefined && {
            fulfillmentStatus: data.fulfillmentStatus,
          }),
          ...(data.trackingCode !== undefined && {
            trackingCode: data.trackingCode,
          }),
        })
        .where(eq(orders.id, orderId))
        .returning();

      return {
        status: 'updated',
        order: updated,
        previousFulfillmentStatus: existing.fulfillmentStatus,
      };
    });
  }
}
