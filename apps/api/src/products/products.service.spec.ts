import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { StorageService } from '../common/services/storage.service.js';
import { CategoriesRepository } from './categories.repository.js';
import { ProductsRepository } from './products.repository.js';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  let service: ProductsService;
  let productsRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;
  let categoriesRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    productsRepositoryMock = {
      findAllWithComments: vi.fn().mockResolvedValue([]),
      findAllPaginated: vi.fn().mockResolvedValue({
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      }),
      findByIdAndSlugWithComments: vi.fn().mockResolvedValue(null),
      incrementViews: vi.fn().mockResolvedValue(null),
      searchWithComments: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'prod-1', title: 'Headset' }),
      existsById: vi.fn().mockResolvedValue(true),
      update: vi.fn().mockResolvedValue({ id: 'prod-1', title: 'Headset' }),
      deleteById: vi.fn().mockResolvedValue(true),
      addCommentAndList: vi.fn().mockResolvedValue([]),
      findFinishedSalesWithItems: vi.fn().mockResolvedValue([]),
    };
    categoriesRepositoryMock = {
      findById: vi.fn().mockResolvedValue({ id: 'cat-1', name: 'Monitores' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: ProductsRepository, useValue: productsRepositoryMock },
        { provide: CategoriesRepository, useValue: categoriesRepositoryMock },
        { provide: StorageService, useValue: { uploadProductImages: vi.fn().mockResolvedValue([]) } },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('delegates paginated query to repository on findAll', async () => {
    const query = { page: 2, limit: 10, sort: 'price_asc' as const, inStock: true };
    await service.findAll(query);
    expect(productsRepositoryMock.findAllPaginated).toHaveBeenCalledWith(query);
  });

  it('throws BadRequestException when minPrice > maxPrice', async () => {
    await expect(
      service.findAll({ minPrice: 500, maxPrice: 100 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('persists categoryId and specifications when creating product', async () => {
    await service.create({
      title: 'Monitor 144Hz',
      description: 'Monitor gamer IPS',
      price: '1299.90',
      category: 'monitores',
      categoryId: '550e8400-e29b-41d4-a716-446655440000',
      section: 'ofertas',
      specifications: { Painel: 'IPS', Taxa: '144Hz' },
    });

    expect(productsRepositoryMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: '550e8400-e29b-41d4-a716-446655440000',
        specifications: { Painel: 'IPS', Taxa: '144Hz' },
        slug: 'monitor-144hz',
      }),
    );
  });

  it('throws NotFoundException when product is missing on findOneByIdAndSlug', async () => {
    await expect(
      service.findOneByIdAndSlug('prod-1', 'missing-slug'),
    ).rejects.toThrow(NotFoundException);
  });

  it('throws NotFoundException when categoryId does not exist on create', async () => {
    categoriesRepositoryMock.findById.mockResolvedValueOnce(null);

    await expect(
      service.create({
        title: 'Monitor',
        description: 'Gamer',
        price: '999.00',
        category: 'monitores',
        categoryId: '550e8400-e29b-41d4-a716-446655440999',
        section: 'ofertas',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
