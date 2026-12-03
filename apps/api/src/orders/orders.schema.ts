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
    total: numeric({ precision: 10, scale: 2 }).notNull(),
    discount: numeric({ precision: 10, scale: 2 }).default('0'),
    paymentMethod: text('payment_method'),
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

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type OrderItem = typeof orderItems.$inferSelect;
export type NewOrderItem = typeof orderItems.$inferInsert;
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
