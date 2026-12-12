import { ConflictException, NotFoundException } from '@nestjs/common';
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
});
