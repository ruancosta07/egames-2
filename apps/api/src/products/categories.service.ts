import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { slugify } from '../common/utils/slug.util.js';
import { CategoriesRepository } from './categories.repository.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import type { CategoryType } from './products.schema.js';

@Injectable()
export class CategoriesService {
  constructor(private readonly categoriesRepository: CategoriesRepository) {}

  async listPublic(type?: CategoryType) {
    return this.categoriesRepository.findAll({ type, activeOnly: true });
  }

  async listAdmin(type?: CategoryType) {
    return this.categoriesRepository.findAll({ type, activeOnly: false });
  }

  async findBySlug(slug: string) {
    const category = await this.categoriesRepository.findBySlug(slug);
    if (!category) {
      throw new NotFoundException('Categoria não encontrada');
    }

    return category;
  }

  async create(dto: CreateCategoryDto) {
    const slug = dto.slug ? slugify(dto.slug) : slugify(dto.name);
    const existing = await this.categoriesRepository.findBySlug(slug);
    if (existing) {
      throw new ConflictException('Já existe uma categoria com este slug');
    }

    return this.categoriesRepository.create({
      name: dto.name,
      slug,
      description: dto.description ?? null,
      type: dto.type ?? 'department',
      imageUrl: dto.imageUrl ?? null,
      parentId: dto.parentId ?? null,
      isActive: dto.isActive ?? true,
    });
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const current = await this.categoriesRepository.findById(id);
    if (!current) {
      throw new NotFoundException('Categoria não encontrada');
    }

    let nextSlug = dto.slug ? slugify(dto.slug) : undefined;
    if (!nextSlug && dto.name && dto.name !== current.name) {
      nextSlug = slugify(dto.name);
    }

    if (nextSlug && nextSlug !== current.slug) {
      const existing = await this.categoriesRepository.findBySlug(nextSlug);
      if (existing) {
        throw new ConflictException('Já existe uma categoria com este slug');
      }
    }

    const updated = await this.categoriesRepository.update(id, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(nextSlug !== undefined && { slug: nextSlug }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.type !== undefined && { type: dto.type }),
      ...(dto.imageUrl !== undefined && { imageUrl: dto.imageUrl }),
      ...(dto.parentId !== undefined && { parentId: dto.parentId }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
    });

    if (!updated) {
      throw new NotFoundException('Categoria não encontrada');
    }

    return updated;
  }

  async remove(id: string) {
    const deleted = await this.categoriesRepository.deleteById(id);
    if (!deleted) {
      throw new NotFoundException('Categoria não encontrada');
    }

    return { deleted: true };
  }
}
