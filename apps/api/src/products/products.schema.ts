import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from '../users/users.schema.js';

export const products = pgTable(
  'products',
  {
    id: uuid().defaultRandom().primaryKey(),
    title: text().notNull(),
    description: text().notNull(),
    images: text().array().notNull().default([]),
    price: numeric({ precision: 10, scale: 2 }).notNull(),
    oldPrice: numeric('old_price', { precision: 10, scale: 2 }),
    slug: text().notNull(),
    category: text().notNull(),
    section: text().notNull(),
    tags: text().array().notNull().default([]),
    views: integer().notNull().default(0),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      'products_stock_quantity_non_negative',
      sql`${table.stockQuantity} >= 0`,
    ),
    check(
      'products_reserved_quantity_non_negative',
      sql`${table.reservedQuantity} >= 0`,
    ),
  ],
);

export const productComments = pgTable('product_comments', {
  id: uuid().defaultRandom().primaryKey(),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text().notNull(),
  title: text().notNull(),
  comment: text().notNull(),
  rate: integer().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ProductComment = typeof productComments.$inferSelect;
export type NewProductComment = typeof productComments.$inferInsert;
