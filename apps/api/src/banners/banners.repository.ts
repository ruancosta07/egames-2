import { Inject, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm';
import type { Database } from '../database/schema.js';
import { banners, type Banner, type NewBanner } from './banners.schema.js';

@Injectable()
export class BannersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findActive(slot?: string, now = new Date()): Promise<Banner[]> {
    const conditions = [
      eq(banners.isActive, true),
      or(isNull(banners.startsAt), lte(banners.startsAt, now)),
      or(isNull(banners.endsAt), gte(banners.endsAt, now)),
    ];

    if (slot) {
      conditions.push(eq(banners.slot, slot));
    }

    return this.db
      .select()
      .from(banners)
      .where(and(...conditions))
      .orderBy(asc(banners.displayOrder), asc(banners.createdAt));
  }

  async findAllAdmin(): Promise<Banner[]> {
    return this.db
      .select()
      .from(banners)
      .orderBy(asc(banners.slot), asc(banners.displayOrder), asc(banners.createdAt));
  }

  async findById(id: string): Promise<Banner | undefined> {
    const [banner] = await this.db
      .select()
      .from(banners)
      .where(eq(banners.id, id))
      .limit(1);
    return banner;
  }

  async create(data: NewBanner): Promise<Banner> {
    const [created] = await this.db.insert(banners).values(data).returning();
    return created;
  }

  async update(
    id: string,
    data: Partial<NewBanner>,
  ): Promise<Banner | undefined> {
    const [updated] = await this.db
      .update(banners)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(banners.id, id))
      .returning();
    return updated;
  }

  async reorder(items: { id: string; displayOrder: number }[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const item of items) {
        await tx
          .update(banners)
          .set({ displayOrder: item.displayOrder, updatedAt: new Date() })
          .where(eq(banners.id, item.id));
      }
    });
  }

  async delete(id: string): Promise<Banner | undefined> {
    const [deleted] = await this.db
      .delete(banners)
      .where(eq(banners.id, id))
      .returning();
    return deleted;
  }
}
