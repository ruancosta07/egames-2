import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUniqueConstraintError } from '../common/utils/pg-error.util.js';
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
    const category = await this.categoriesRepository.findBySlug(slug, {
      activeOnly: true,
    });
    if (!category) {
      throw new NotFoundException('Categoria não encontrada');
    }

    return category;
  }

  private async validateParentCategory(
    parentId?: string | null,
    currentId?: string,
  ): Promise<void> {
    if (!parentId) {
      return;
    }

    if (currentId && parentId === currentId) {
      throw new BadRequestException(
        'Uma categoria não pode ser pai de si mesma',
      );
    }

    const visited = new Set<string>(currentId ? [currentId] : []);
    let cursorId: string | null = parentId;

    while (cursorId) {
      if (visited.has(cursorId)) {
        throw new BadRequestException(
          'Ciclo detectado na hierarquia de categorias',
        );
      }
      visited.add(cursorId);

      const ancestor = await this.categoriesRepository.findById(cursorId);
      if (!ancestor) {
        if (cursorId === parentId) {
          throw new BadRequestException('Categoria pai não encontrada');
        }
        break;
      }

      cursorId = ancestor.parentId;
    }
  }

  async create(dto: CreateCategoryDto) {
    const slug = dto.slug ? slugify(dto.slug) : slugify(dto.name);
    const existing = await this.categoriesRepository.findBySlug(slug);
    if (existing) {
      throw new ConflictException('Já existe uma categoria com este slug');
    }

    await this.validateParentCategory(dto.parentId);

    try {
      return await this.categoriesRepository.create({
        name: dto.name,
        slug,
        description: dto.description ?? null,
        type: dto.type ?? 'department',
        imageUrl: dto.imageUrl ?? null,
        parentId: dto.parentId ?? null,
        isActive: dto.isActive ?? true,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Já existe uma categoria com este slug');
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const current = await this.categoriesRepository.findById(id);
    if (!current) {
      throw new NotFoundException('Categoria não encontrada');
    }

    await this.validateParentCategory(dto.parentId, id);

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

    try {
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
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Já existe uma categoria com este slug');
      }
      throw error;
    }
  }

  async remove(id: string) {
    const deleted = await this.categoriesRepository.deleteById(id);
    if (!deleted) {
      throw new NotFoundException('Categoria não encontrada');
    }

    return { deleted: true };
  }
}
