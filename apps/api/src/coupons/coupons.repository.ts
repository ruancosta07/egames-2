import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { type Database, products } from '../database/schema.js';
import { coupons, type Coupon, type NewCoupon } from './coupons.schema.js';

@Injectable()
export class CouponsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findAll(): Promise<Coupon[]> {
    return this.db
      .select()
      .from(coupons)
      .orderBy(desc(coupons.createdAt));
  }

  async findById(id: string): Promise<Coupon | undefined> {
    const [coupon] = await this.db
      .select()
      .from(coupons)
      .where(eq(coupons.id, id))
      .limit(1);
    return coupon;
  }

  async findByCode(code: string): Promise<Coupon | undefined> {
    const [coupon] = await this.db
      .select()
      .from(coupons)
      .where(eq(coupons.code, code))
      .limit(1);
    return coupon;
  }

  async create(data: NewCoupon): Promise<Coupon> {
    const [created] = await this.db.insert(coupons).values(data).returning();
    return created;
  }

  async update(
    id: string,
    data: Partial<NewCoupon>,
  ): Promise<Coupon | undefined> {
    const [updated] = await this.db
      .update(coupons)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(coupons.id, id))
      .returning();
    return updated;
  }

  async delete(id: string): Promise<Coupon | undefined> {
    const [deleted] = await this.db
      .delete(coupons)
      .where(eq(coupons.id, id))
      .returning();
    return deleted;
  }

  async incrementUsage(code: string): Promise<boolean> {
    const updated = await this.db
      .update(coupons)
      .set({
        usedCount: sql`${coupons.usedCount} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(coupons.code, code),
          or(isNull(coupons.maxUses), lt(coupons.usedCount, coupons.maxUses)),
        ),
      )
      .returning({ id: coupons.id });

    return updated.length > 0;
  }

  async findProductsForValidation(productIds: string[]) {
    if (productIds.length === 0) {
      return [];
    }

    return this.db
      .select({
        id: products.id,
        price: products.price,
        categoryId: products.categoryId,
      })
      .from(products)
      .where(inArray(products.id, productIds));
  }
}
