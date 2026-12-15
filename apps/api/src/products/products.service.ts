import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StorageService } from '../common/services/storage.service.js';
import type { UploadedFile } from '../common/types/auth.types.js';
import { slugify } from '../common/utils/slug.util.js';
import { CategoriesRepository } from './categories.repository.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ListProductsQueryDto } from './dto/list-products-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import {
  type PaginatedProductsResult,
  ProductsRepository,
  type ProductWithComments,
} from './products.repository.js';

export type { PaginatedProductsResult, ProductWithComments };

@Injectable()
export class ProductsService {
  constructor(
    private readonly productsRepository: ProductsRepository,
    private readonly categoriesRepository: CategoriesRepository,
    private readonly storageService: StorageService,
  ) {}

  private async ensureCategoryExists(categoryId?: string): Promise<void> {
    if (!categoryId) {
      return;
    }
    const category = await this.categoriesRepository.findById(categoryId);
    if (!category) {
      throw new NotFoundException('Categoria não encontrada');
    }
  }

  async findAll(
    query: ListProductsQueryDto = {},
  ): Promise<PaginatedProductsResult> {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException(
        'minPrice não pode ser maior que maxPrice',
      );
    }

    return this.productsRepository.findAllPaginated(query);
  }

  async findOneByIdAndSlug(
    id: string,
    slug: string,
  ): Promise<ProductWithComments> {
    const product = await this.productsRepository.findByIdAndSlugWithComments(
      id,
      slug,
    );

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    return product;
  }

  async incrementViews(id: string, slug: string) {
    const updated = await this.productsRepository.incrementViews(id, slug);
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

    const found = await this.productsRepository.searchWithComments(trimmed);
    if (found.length === 0) {
      throw new NotFoundException('Nenhum produto encontrado');
    }

    return found;
  }

  async create(dto: CreateProductDto, files: UploadedFile[] = []) {
    await this.ensureCategoryExists(dto.categoryId);

    const uploadedUrls = await this.storageService.uploadProductImages(files);
    const images = [...(dto.images ?? []), ...uploadedUrls];

    const created = await this.productsRepository.create({
      title: dto.title,
      description: dto.description,
      price: dto.price,
      oldPrice: dto.oldPrice ?? null,
      category: dto.category,
      categoryId: dto.categoryId ?? null,
      section: dto.section,
      tags: dto.tags ?? [],
      specifications: dto.specifications ?? null,
      images,
      stockQuantity: dto.stockQuantity ?? 0,
      ...(dto.weightGrams !== undefined && { weightGrams: dto.weightGrams }),
      ...(dto.heightCm !== undefined && { heightCm: dto.heightCm }),
      ...(dto.widthCm !== undefined && { widthCm: dto.widthCm }),
      ...(dto.lengthCm !== undefined && { lengthCm: dto.lengthCm }),
      slug: slugify(dto.title),
    });

    return {
      message: 'Produto criado com sucesso',
      product: created,
    };
  }

  async update(id: string, dto: UpdateProductDto) {
    const exists = await this.productsRepository.existsById(id);
    if (!exists) {
      throw new NotFoundException('Produto não encontrado');
    }

    await this.ensureCategoryExists(dto.categoryId);

    const updated = await this.productsRepository.update(id, {
      ...(dto.title !== undefined && {
        title: dto.title,
        slug: slugify(dto.title),
      }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.price !== undefined && { price: dto.price }),
      ...(dto.oldPrice !== undefined && { oldPrice: dto.oldPrice }),
      ...(dto.category !== undefined && { category: dto.category }),
      ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
      ...(dto.section !== undefined && { section: dto.section }),
      ...(dto.tags !== undefined && { tags: dto.tags }),
      ...(dto.specifications !== undefined && {
        specifications: dto.specifications,
      }),
      ...(dto.images !== undefined && { images: dto.images }),
      ...(dto.stockQuantity !== undefined && {
        stockQuantity: dto.stockQuantity,
      }),
      ...(dto.weightGrams !== undefined && { weightGrams: dto.weightGrams }),
      ...(dto.heightCm !== undefined && { heightCm: dto.heightCm }),
      ...(dto.widthCm !== undefined && { widthCm: dto.widthCm }),
      ...(dto.lengthCm !== undefined && { lengthCm: dto.lengthCm }),
    });

    return {
      message: 'Produto atualizado com sucesso',
      product: updated,
    };
  }

  async remove(id: string) {
    const deleted = await this.productsRepository.deleteById(id);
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
  ) {
    const exists = await this.productsRepository.existsById(productId);
    if (!exists) {
      throw new NotFoundException('Produto não encontrado');
    }

    return this.productsRepository.addCommentAndList({
      productId,
      userId: user.id,
      name: dto.name ?? user.name,
      title: dto.title,
      comment: dto.comment,
      rate: dto.rate,
    });
  }

  async getFinishedSales() {
    return this.productsRepository.findFinishedSalesWithItems();
  }
}
