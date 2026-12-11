import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq } from 'drizzle-orm';
import {
  categories,
  type Category,
  type CategoryType,
  type Database,
  type NewCategory,
} from '../database/schema.js';

@Injectable()
export class CategoriesRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findAll(filters?: {
    type?: CategoryType;
    activeOnly?: boolean;
  }): Promise<Category[]> {
    const conditions = [];
    if (filters?.type) {
      conditions.push(eq(categories.type, filters.type));
    }
    if (filters?.activeOnly) {
      conditions.push(eq(categories.isActive, true));
    }

    return this.db
      .select()
      .from(categories)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(categories.name));
  }

  async findById(id: string): Promise<Category | null> {
    const [category] = await this.db
      .select()
      .from(categories)
      .where(eq(categories.id, id))
      .limit(1);

    return category ?? null;
  }

  async findBySlug(
    slug: string,
    options?: { activeOnly?: boolean },
  ): Promise<Category | null> {
    const conditions = [eq(categories.slug, slug)];
    if (options?.activeOnly) {
      conditions.push(eq(categories.isActive, true));
    }

    const [category] = await this.db
      .select()
      .from(categories)
      .where(and(...conditions))
      .limit(1);

    return category ?? null;
  }

  async create(data: NewCategory): Promise<Category> {
    const [created] = await this.db
      .insert(categories)
      .values(data)
      .returning();

    return created;
  }

  async update(
    id: string,
    data: Partial<Omit<NewCategory, 'id' | 'createdAt'>>,
  ): Promise<Category | null> {
    const [updated] = await this.db
      .update(categories)
      .set(data)
      .where(eq(categories.id, id))
      .returning();

    return updated ?? null;
  }

  async deleteById(id: string): Promise<boolean> {
    const [deleted] = await this.db
      .delete(categories)
      .where(eq(categories.id, id))
      .returning({ id: categories.id });

    return Boolean(deleted);
  }
}
