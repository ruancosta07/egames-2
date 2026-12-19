import {
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { products } from '../products/products.schema.js';
import { users } from '../users/users.schema.js';

export const orderStatusEnum = pgEnum('order_status', [
  'pending',
  'finished',
  'canceled',
]);

export const paymentStatusEnum = pgEnum('payment_status', [
  'awaiting_payment',
  'paid',
  'failed',
  'refunded',
  'partially_refunded',
  'disputed',
]);

export const fulfillmentStatusEnum = pgEnum('fulfillment_status', [
  'pending',
  'processing',
  'shipped',
  'delivered',
  'canceled',
]);

export interface ShipAddress {
  cep?: string;
  logradouro?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  numero?: string;
}

export const orders = pgTable(
  'orders',
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: orderStatusEnum().notNull().default('pending'),
    paymentStatus: paymentStatusEnum('payment_status')
      .notNull()
      .default('awaiting_payment'),
    fulfillmentStatus: fulfillmentStatusEnum('fulfillment_status')
      .notNull()
      .default('pending'),
    trackingCode: text('tracking_code'),
    total: numeric({ precision: 10, scale: 2 }).notNull(),
    discount: numeric({ precision: 10, scale: 2 }).default('0'),
    couponCode: text('coupon_code'),
    paymentMethod: text('payment_method'),
    installmentsCount: integer('installments_count').notNull().default(1),
    installmentAmount: numeric('installment_amount', {
      precision: 10,
      scale: 2,
    }),
    shipAddress: jsonb('ship_address').$type<ShipAddress>(),
    orderDate: text('order_date'),
    shipTax: numeric('ship_tax', { precision: 10, scale: 2 }),
    reservedUntil: timestamp('reserved_until'),
    canceledAt: timestamp('canceled_at'),
    cancelReason: text('cancel_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('orders_user_id_idx').on(table.userId),
    index('orders_status_reserved_until_idx').on(
      table.status,
      table.reservedUntil,
    ),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid().defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => products.id, {
      onDelete: 'set null',
    }),
    title: text().notNull(),
    price: numeric({ precision: 10, scale: 2 }).notNull(),
    oldPrice: numeric('old_price', { precision: 10, scale: 2 }),
    images: text().array().notNull().default([]),
    slug: text().notNull(),
    quantity: integer().notNull().default(1),
  },
  (table) => [index('order_items_order_id_idx').on(table.orderId)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid().defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text().notNull().default('stripe'),
    status: paymentStatusEnum().notNull().default('awaiting_payment'),
    amount: numeric({ precision: 10, scale: 2 }).notNull(),
    currency: text().notNull().default('brl'),
    paymentMethod: text('payment_method'),
    installmentsCount: integer('installments_count').notNull().default(1),
    installmentAmount: numeric('installment_amount', {
      precision: 10,
      scale: 2,
    }),
    stripeCheckoutSessionId: text('stripe_checkout_session_id').unique(),
    stripePaymentIntentId: text('stripe_payment_intent_id').unique(),
    stripeChargeId: text('stripe_charge_id'),
    stripeRefundId: text('stripe_refund_id'),
    refundedAmount: numeric('refunded_amount', {
      precision: 10,
      scale: 2,
    }).default('0'),
    idempotencyKey: text('idempotency_key').unique(),
    failureReason: text('failure_reason'),
    paidAt: timestamp('paid_at'),
    refundedAt: timestamp('refunded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index('payments_order_id_idx').on(table.orderId),
    index('payments_user_id_idx').on(table.userId),
  ],
);

export const stripeWebhookEvents = pgTable('stripe_webhook_events', {
  id: uuid().defaultRandom().primaryKey(),
  eventId: text('event_id').notNull().unique(),
  eventType: text('event_type').notNull(),
  processedAt: timestamp('processed_at').defaultNow().notNull(),
});

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type OrderItem = typeof orderItems.$inferSelect;
export type NewOrderItem = typeof orderItems.$inferInsert;
export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;
export type StripeWebhookEvent = typeof stripeWebhookEvents.$inferSelect;
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type PaymentStatus = (typeof paymentStatusEnum.enumValues)[number];
export type FulfillmentStatus =
  (typeof fulfillmentStatusEnum.enumValues)[number];
