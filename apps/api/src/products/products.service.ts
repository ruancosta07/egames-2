import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { StorageService } from '../common/services/storage.service.js';
import type { UploadedFile } from '../common/types/auth.types.js';
import { slugify } from '../common/utils/slug.util.js';
import {
  type Database,
  orderItems,
  orders,
  productComments,
  products,
  type Product,
  type ProductComment,
} from '../database/schema.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';

export type ProductWithComments = Product & {
  comments: ProductComment[];
};

@Injectable()
export class ProductsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly storageService: StorageService,
  ) {}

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

  async findAll(): Promise<ProductWithComments[]> {
    const allProducts = await this.db
      .select()
      .from(products)
      .orderBy(desc(products.createdAt));

    return this.attachComments(allProducts);
  }

  async findOneByIdAndSlug(
    id: string,
    slug: string,
  ): Promise<ProductWithComments> {
    const [product] = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), eq(products.slug, slug)))
      .limit(1);

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    const [withComments] = await this.attachComments([product]);
    return withComments;
  }

  async incrementViews(id: string, slug: string): Promise<Product> {
    const [updated] = await this.db
      .update(products)
      .set({
        views: sql`${products.views} + 1`,
      })
      .where(and(eq(products.id, id), eq(products.slug, slug)))
      .returning();

    if (!updated) {
      throw new NotFoundException('Produto não encontrado');
    }

    return updated;
  }

  async search(searchTerm: string): Promise<ProductWithComments[]> {
    const trimmed = searchTerm?.trim();
    if (!trimmed) {
      throw new BadRequestException('Termo de pesquisa não fornecido');
    }

    const pattern = `%${trimmed}%`;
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

    if (found.length === 0) {
      throw new NotFoundException('Nenhum produto encontrado');
    }

    return this.attachComments(found);
  }

  async create(dto: CreateProductDto, files: UploadedFile[] = []) {
    const uploadedUrls = await this.storageService.uploadProductImages(files);
    const images = [...(dto.images ?? []), ...uploadedUrls];

    const [created] = await this.db
      .insert(products)
      .values({
        title: dto.title,
        description: dto.description,
        price: dto.price,
        oldPrice: dto.oldPrice ?? null,
        category: dto.category,
        section: dto.section,
        tags: dto.tags ?? [],
        images,
        stockQuantity: dto.stockQuantity ?? 0,
        slug: slugify(dto.title),
      })
      .returning();

    return {
      message: 'Produto criado com sucesso',
      product: created,
    };
  }

  async update(id: string, dto: UpdateProductDto) {
    const [existing] = await this.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Produto não encontrado');
    }

    const [updated] = await this.db
      .update(products)
      .set({
        ...(dto.title !== undefined && {
          title: dto.title,
          slug: slugify(dto.title),
        }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.price !== undefined && { price: dto.price }),
        ...(dto.oldPrice !== undefined && { oldPrice: dto.oldPrice }),
        ...(dto.category !== undefined && { category: dto.category }),
        ...(dto.section !== undefined && { section: dto.section }),
        ...(dto.tags !== undefined && { tags: dto.tags }),
        ...(dto.images !== undefined && { images: dto.images }),
        ...(dto.stockQuantity !== undefined && {
          stockQuantity: dto.stockQuantity,
        }),
      })
      .where(eq(products.id, id))
      .returning();

    return {
      message: 'Produto atualizado com sucesso',
      product: updated,
    };
  }

  async remove(id: string) {
    const [deleted] = await this.db
      .delete(products)
      .where(eq(products.id, id))
      .returning({ id: products.id });

    if (!deleted) {
      throw new NotFoundException('Produto não encontrado');
    }

    return { message: 'Produto excluído com sucesso' };
  }

  async uploadImages(files: UploadedFile[]): Promise<string[]> {
    if (!files || files.length === 0) {
      throw new BadRequestException('Nenhuma imagem enviada');
    }

    return this.storageService.uploadProductImages(files);
  }

  async addComment(
    productId: string,
    user: { id: string; name: string },
    dto: CreateCommentDto,
  ): Promise<ProductComment[]> {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    await this.db.insert(productComments).values({
      productId,
      userId: user.id,
      name: dto.name ?? user.name,
      title: dto.title,
      comment: dto.comment,
      rate: dto.rate,
    });

    return this.db
      .select()
      .from(productComments)
      .where(eq(productComments.productId, productId))
      .orderBy(desc(productComments.createdAt));
  }

  async getFinishedSales() {
    const finishedOrders = await this.db
      .select()
      .from(orders)
      .where(eq(orders.status, 'finished'))
      .orderBy(desc(orders.createdAt));

    if (finishedOrders.length === 0) {
      return [];
    }

    const orderIds = finishedOrders.map((o) => o.id);
    const items = await this.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds));

    const itemsByOrder = new Map<string, (typeof items)[number][]>();
    for (const item of items) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }

    return finishedOrders.map((order) => ({
      ...order,
      items: itemsByOrder.get(order.id) ?? [],
    }));
  }
}
