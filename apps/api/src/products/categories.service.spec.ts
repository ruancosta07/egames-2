import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { CategoriesRepository } from './categories.repository.js';
import { CategoriesService } from './categories.service.js';

describe('CategoriesService', () => {
  let service: CategoriesService;
  let repositoryMock: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    repositoryMock = {
      findAll: vi.fn().mockResolvedValue([]),
      findById: vi.fn().mockResolvedValue(null),
      findBySlug: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({
        id: 'cat-1',
        name: 'Periféricos',
        slug: 'perifericos',
        type: 'department',
      }),
      update: vi.fn(),
      deleteById: vi.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: CategoriesRepository, useValue: repositoryMock },
      ],
    }).compile();

    service = module.get<CategoriesService>(CategoriesService);
  });

  it('lists only active categories in listPublic', async () => {
    await service.listPublic('brand');
    expect(repositoryMock.findAll).toHaveBeenCalledWith({
      type: 'brand',
      activeOnly: true,
    });
  });

  it('throws NotFoundException when slug does not exist', async () => {
    await expect(service.findBySlug('inexistente')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('creates category with auto-generated slug', async () => {
    const result = await service.create({
      name: 'Periféricos',
      type: 'department',
    });

    expect(repositoryMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Periféricos',
        slug: 'perifericos',
        type: 'department',
      }),
    );
    expect(result.slug).toBe('perifericos');
  });

  it('throws ConflictException when slug already exists', async () => {
    repositoryMock.findBySlug.mockResolvedValue({
      id: 'cat-1',
      slug: 'perifericos',
    });

    await expect(
      service.create({ name: 'Periféricos' }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when deleting missing category', async () => {
    repositoryMock.deleteById.mockResolvedValue(false);
    await expect(service.remove('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('filters activeOnly=true on public findBySlug', async () => {
    repositoryMock.findBySlug.mockResolvedValue({
      id: 'cat-1',
      slug: 'perifericos',
      isActive: true,
    });

    await service.findBySlug('perifericos');

    expect(repositoryMock.findBySlug).toHaveBeenCalledWith('perifericos', {
      activeOnly: true,
    });
  });

  it('throws BadRequestException when parentId does not exist on create', async () => {
    repositoryMock.findById.mockResolvedValueOnce(null);

    await expect(
      service.create({
        name: 'Teclados',
        parentId: '550e8400-e29b-41d4-a716-446655440099',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents self-reference and hierarchy cycles on update', async () => {
    repositoryMock.findById.mockResolvedValueOnce({
      id: 'cat-1',
      name: 'Cat 1',
      slug: 'cat-1',
      parentId: null,
    });

    await expect(
      service.update('cat-1', { parentId: 'cat-1' }),
    ).rejects.toThrow(BadRequestException);

    // Cycle: cat-1 -> cat-2 -> cat-1
    repositoryMock.findById
      .mockResolvedValueOnce({
        id: 'cat-1',
        name: 'Cat 1',
        slug: 'cat-1',
        parentId: null,
      })
      .mockResolvedValueOnce({
        id: 'cat-2',
        name: 'Cat 2',
        slug: 'cat-2',
        parentId: 'cat-1',
      });

    await expect(
      service.update('cat-1', { parentId: 'cat-2' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('translates Postgres 23505 unique violation into ConflictException on create', async () => {
    repositoryMock.create.mockRejectedValueOnce({
      cause: { code: '23505' },
    });

    await expect(
      service.create({ name: 'Periféricos' }),
    ).rejects.toThrow(ConflictException);
  });
});
