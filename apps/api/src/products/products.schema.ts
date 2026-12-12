import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from '../users/users.schema.js';

export type CategoryType = 'department' | 'brand';

export const categories = pgTable('categories', {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull(),
  slug: text().notNull().unique(),
  description: text(),
  type: text().$type<CategoryType>().notNull().default('department'),
  imageUrl: text('image_url'),
  parentId: uuid('parent_id'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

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
    categoryId: uuid('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    section: text().notNull(),
    tags: text().array().notNull().default([]),
    specifications: jsonb('specifications').$type<Record<string, string>>(),
    views: integer().notNull().default(0),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    reservedQuantity: integer('reserved_quantity').notNull().default(0),
    weightGrams: integer('weight_grams').notNull().default(300),
    heightCm: integer('height_cm').notNull().default(10),
    widthCm: integer('width_cm').notNull().default(15),
    lengthCm: integer('length_cm').notNull().default(20),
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

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ProductComment = typeof productComments.$inferSelect;
export type NewProductComment = typeof productComments.$inferInsert;
