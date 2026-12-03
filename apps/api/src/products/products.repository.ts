import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  type Database,
  productComments,
  products,
  type Product,
  type ProductComment,
} from '../database/schema.js';

export type ProductWithComments = Product & {
  comments: ProductComment[];
};

export interface CreateProductData {
  title: string;
  description: string;
  price: string;
  oldPrice: string | null;
  category: string;
  section: string;
  tags: string[];
  images: string[];
  stockQuantity: number;
  slug: string;
}

export interface UpdateProductData {
  title?: string;
  slug?: string;
  description?: string;
  price?: string;
  oldPrice?: string | null;
  category?: string;
  section?: string;
  tags?: string[];
  images?: string[];
  stockQuantity?: number;
}

export interface CreateCommentData {
  productId: string;
  userId: string;
  name: string;
  title: string;
  comment: string;
  rate: number;
}

@Injectable()
export class ProductsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  private async attachComments(
    items: Product[],
  ): Promise<ProductWithComments[]> {
    if (items.length === 0) {
      return [];
    }

    const productIds = items.map((item) => item.id);
    const comments = await this.db
      .select()
      .from(productComments)
      .where(inArray(productComments.productId, productIds))
      .orderBy(desc(productComments.createdAt));

    const commentsByProduct = new Map<string, ProductComment[]>();
    for (const comment of comments) {
      const existing = commentsByProduct.get(comment.productId) ?? [];
      existing.push(comment);
      commentsByProduct.set(comment.productId, existing);
    }

    return items.map((product) => ({
      ...product,
      comments: commentsByProduct.get(product.id) ?? [],
    }));
  }

  async findAllWithComments(): Promise<ProductWithComments[]> {
    const allProducts = await this.db
      .select()
      .from(products)
      .orderBy(desc(products.createdAt));

    return this.attachComments(allProducts);
  }

  async findByIdAndSlugWithComments(
    id: string,
    slug: string,
  ): Promise<ProductWithComments | null> {
    const [product] = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.slug, slug)))
      .limit(1);

    if (!product) {
      return null;
    }

    const [withComments] = await this.attachComments([product]);
    return withComments;
  }

  async incrementViews(id: string, slug: string): Promise<Product | null> {
    const [updated] = await this.db
      .update(products)
      .set({
        views: sql`${products.views} + 1`,
      })
      .where(and(eq(products.id, id), eq(products.slug, slug)))
      .returning();

    return updated ?? null;
  }

  async searchWithComments(term: string): Promise<ProductWithComments[]> {
    const pattern = `%${term}%`;
    const found = await this.db
      .select()
      .from(products)
      .where(
        or(
          ilike(products.title, pattern),
          ilike(products.section, pattern),
          ilike(products.category, pattern),
          sql`array_to_string(${products.tags}, ' ') ILIKE ${pattern}`,
        ),
      )
      .orderBy(desc(products.createdAt));

    return this.attachComments(found);
  }

  async create(data: CreateProductData): Promise<Product> {
    const [created] = await this.db
      .insert(products)
      .values(data)
      .returning();

    return created;
  }

  async existsById(id: string): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    return Boolean(existing);
  }

  async update(id: string, data: UpdateProductData): Promise<Product> {
    const [updated] = await this.db
      .update(products)
      .set(data)
      .where(eq(products.id, id))
      .returning();

    return updated;
  }

  async deleteById(id: string): Promise<boolean> {
    const [deleted] = await this.db
      .delete(products)
      .where(eq(products.id, id))
      .returning({ id: products.id });

    return Boolean(deleted);
  }

  async addCommentAndList(data: CreateCommentData): Promise<ProductComment[]> {
    await this.db.insert(productComments).values(data);

    return this.db
      .select()
      .from(productComments)
      .where(eq(productComments.productId, data.productId))
      .orderBy(desc(productComments.createdAt));
  }

  async findFinishedSalesWithItems() {
    return this.db.query.orders.findMany({
      where: { status: 'finished' },
      orderBy: { createdAt: 'desc' },
      with: { items: true },
    });
  }
}
