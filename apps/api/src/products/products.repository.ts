import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  categories,
  type Database,
  orderItems,
  orders,
  productComments,
  products,
  type Product,
  type ProductComment,
} from '../database/schema.js';
import type { ProductSortOption } from './dto/list-products-query.dto.js';

export type ProductWithComments = Product & {
  comments: ProductComment[];
};

export interface PaginatedProductsResult {
  data: ProductWithComments[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface FindProductsQuery {
  page?: number;
  limit?: number;
  sort?: ProductSortOption;
  category?: string;
  categoryId?: string;
  section?: string;
  tags?: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  search?: string;
}

export interface CreateProductData {
  title: string;
  description: string;
  price: string;
  oldPrice: string | null;
  category: string;
  categoryId?: string | null;
  section: string;
  tags: string[];
  specifications?: Record<string, string> | null;
  images: string[];
  stockQuantity: number;
  weightGrams?: number;
  heightCm?: number;
  widthCm?: number;
  lengthCm?: number;
  slug: string;
}

export interface UpdateProductData {
  title?: string;
  slug?: string;
  description?: string;
  price?: string;
  oldPrice?: string | null;
  category?: string;
  categoryId?: string | null;
  section?: string;
  tags?: string[];
  specifications?: Record<string, string> | null;
  images?: string[];
  stockQuantity?: number;
  weightGrams?: number;
  heightCm?: number;
  widthCm?: number;
  lengthCm?: number;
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

  private buildWhereClause(query: FindProductsQuery): SQL | undefined {
    const conditions: SQL[] = [];

    if (query.categoryId) {
      conditions.push(eq(products.categoryId, query.categoryId));
    }

    if (query.category) {
      const cat = query.category.trim();
      if (cat) {
        conditions.push(
          or(
            ilike(products.category, cat),
            eq(categories.slug, cat.toLowerCase()),
          )!,
        );
      }
    }

    if (query.section) {
      conditions.push(ilike(products.section, query.section.trim()));
    }

    if (query.tags && query.tags.length > 0) {
      conditions.push(
        sql`${products.tags} && ARRAY[${sql.join(
          query.tags.map((t) => sql`${t}`),
          sql`, `,
        )}]::text[]`,
      );
    }

    if (query.minPrice !== undefined) {
      conditions.push(gte(products.price, query.minPrice.toFixed(2)));
    }

    if (query.maxPrice !== undefined) {
      conditions.push(lte(products.price, query.maxPrice.toFixed(2)));
    }

    if (query.inStock === true) {
      conditions.push(gt(products.stockQuantity, 0));
    } else if (query.inStock === false) {
      conditions.push(lte(products.stockQuantity, 0));
    }

    if (query.search) {
      const pattern = `%${query.search.trim()}%`;
      conditions.push(
        or(
          ilike(products.title, pattern),
          ilike(products.description, pattern),
          ilike(products.category, pattern),
          ilike(products.section, pattern),
          sql`array_to_string(${products.tags}, ' ') ILIKE ${pattern}`,
        )!,
      );
    }

    return conditions.length > 0 ? and(...conditions) : undefined;
  }

  private buildOrderBy(sort: ProductSortOption = 'newest'): SQL[] {
    switch (sort) {
      case 'price_asc':
        return [asc(products.price), asc(products.id)];
      case 'price_desc':
        return [desc(products.price), asc(products.id)];
      case 'most_viewed':
        return [desc(products.views), asc(products.id)];
      case 'best_rated':
        return [
          sql`(SELECT COALESCE(AVG(${productComments.rate}), 0) FROM ${productComments} WHERE ${productComments.productId} = ${products.id}) DESC`,
          asc(products.id),
        ];
      case 'newest':
      default:
        return [desc(products.createdAt), asc(products.id)];
    }
  }

  async findAllPaginated(
    query: FindProductsQuery = {},
  ): Promise<PaginatedProductsResult> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    const whereClause = this.buildWhereClause(query);
    const orderByClause = this.buildOrderBy(query.sort);

    const [{ total }] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(whereClause);

    const rows = await this.db
      .select({ product: products })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(whereClause)
      .orderBy(...orderByClause)
      .limit(limit)
      .offset(offset);

    const items = rows.map((row) => row.product);
    const data = await this.attachComments(items);

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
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

  async searchWithComments(
    term: string,
    limit = 50,
  ): Promise<ProductWithComments[]> {
    const pattern = `%${term}%`;
    const found = await this.db
      .select()
      .from(products)
      .where(
        or(
          ilike(products.title, pattern),
          ilike(products.description, pattern),
          ilike(products.section, pattern),
          ilike(products.category, pattern),
          sql`array_to_string(${products.tags}, ' ') ILIKE ${pattern}`,
        ),
      )
      .orderBy(desc(products.createdAt), asc(products.id))
      .limit(limit);

    return this.attachComments(found);
  }

  async create(data: CreateProductData): Promise<Product> {
    const [created] = await this.db
      .insert(products)
      .values(data)
      .returning();

    return created;
  }

  async findById(id: string): Promise<Product | null> {
    const [product] = await this.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    return product ?? null;
  }

  async existsById(id: string): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    return Boolean(existing);
  }

  async update(id: string, data: UpdateProductData): Promise<Product | null> {
    if (data.stockQuantity !== undefined) {
      return this.db.transaction(async (tx) => {
        const [locked] = await tx
          .select({ id: products.id })
          .from(products)
          .where(eq(products.id, id))
          .limit(1)
          .for('update');

        if (!locked) {
          return null;
        }

        const [updated] = await tx
          .update(products)
          .set(data)
          .where(eq(products.id, id))
          .returning();

        return updated ?? null;
      });
    }

    const [updated] = await this.db
      .update(products)
      .set(data)
      .where(eq(products.id, id))
      .returning();

    return updated ?? null;
  }

  async deleteByIdSafely(
    id: string,
  ): Promise<'deleted' | 'not_found' | 'has_active_reservations'> {
    return this.db.transaction(async (tx) => {
      const [product] = await tx
        .select({
          id: products.id,
          reservedQuantity: products.reservedQuantity,
        })
        .from(products)
        .where(eq(products.id, id))
        .limit(1)
        .for('update');

      if (!product) {
        return 'not_found';
      }

      if (product.reservedQuantity > 0) {
        return 'has_active_reservations';
      }

      const [pendingOrderItem] = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(
          and(
            eq(orderItems.productId, id),
            eq(orders.status, 'pending'),
          ),
        )
        .limit(1);

      if (pendingOrderItem) {
        return 'has_active_reservations';
      }

      await tx.delete(products).where(eq(products.id, id));
      return 'deleted';
    });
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
