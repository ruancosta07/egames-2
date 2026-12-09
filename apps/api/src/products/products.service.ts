import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StorageService } from '../common/services/storage.service.js';
import type { UploadedFile } from '../common/types/auth.types.js';
import { slugify } from '../common/utils/slug.util.js';
import { CategoriesRepository } from './categories.repository.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import {
  CreateProductDto,
  DECIMAL_PRICE_REGEX,
  isPlainStringRecord,
} from './dto/create-product.dto.js';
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

  private parseDecimalCents(
    value: string,
    fieldName: string,
    options?: { mustBePositive?: boolean },
  ): number {
    if (typeof value !== 'string' || !DECIMAL_PRICE_REGEX.test(value)) {
      throw new BadRequestException(
        `${fieldName} deve ser uma string decimal válida com até 2 casas decimais`,
      );
    }

    const [wholePart, fracPart = ''] = value.split('.');
    const cents =
      Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents)) {
      throw new BadRequestException(`${fieldName} inválido`);
    }

    if (options?.mustBePositive && cents <= 0) {
      throw new BadRequestException(`${fieldName} deve ser maior que zero`);
    }

    return cents;
  }

  private validatePriceAndOldPrice(
    price: string,
    oldPrice?: string | null,
  ): void {
    const priceCents = this.parseDecimalCents(price, 'price', {
      mustBePositive: true,
    });

    if (oldPrice !== undefined && oldPrice !== null) {
      const oldPriceCents = this.parseDecimalCents(oldPrice, 'oldPrice');
      if (oldPriceCents < priceCents) {
        throw new BadRequestException(
          'oldPrice deve ser maior ou igual a price',
        );
      }
    }
  }

  private validateSpecifications(specifications: unknown): void {
    if (!isPlainStringRecord(specifications)) {
      throw new BadRequestException(
        'specifications deve ser um objeto plano com valores do tipo string',
      );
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
    this.validatePriceAndOldPrice(dto.price, dto.oldPrice);
    if (dto.specifications !== undefined) {
      this.validateSpecifications(dto.specifications);
    }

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
    const existing = await this.productsRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Produto não encontrado');
    }

    if (
      dto.price !== undefined ||
      (dto.oldPrice !== undefined && dto.oldPrice !== null)
    ) {
      const effectivePrice = dto.price ?? existing.price;
      const effectiveOldPrice =
        dto.oldPrice !== undefined ? dto.oldPrice : existing.oldPrice;
      this.validatePriceAndOldPrice(effectivePrice, effectiveOldPrice);
    }

    if (dto.specifications !== undefined) {
      this.validateSpecifications(dto.specifications);
    }

    await this.ensureCategoryExists(dto.categoryId);

    const updated = await this.productsRepository.update(id, {
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.slug !== undefined && { slug: slugify(dto.slug) }),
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

    if (!updated) {
      throw new NotFoundException('Produto não encontrado');
    }

    return {
      message: 'Produto atualizado com sucesso',
      product: updated,
    };
  }

  async remove(id: string) {
    const outcome = await this.productsRepository.deleteByIdSafely(id);
    if (outcome === 'not_found') {
      throw new NotFoundException('Produto não encontrado');
    }

    if (outcome === 'has_active_reservations') {
      throw new ConflictException(
        'Não é possível excluir um produto com estoque reservado ou vinculado a pedidos pendentes',
      );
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
