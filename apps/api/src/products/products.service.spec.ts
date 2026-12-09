import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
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
      findById: vi.fn().mockResolvedValue({
        id: 'prod-1',
        title: 'Headset',
        price: '100.00',
        oldPrice: '150.00',
        slug: 'headset',
      }),
      existsById: vi.fn().mockResolvedValue(true),
      update: vi.fn().mockResolvedValue({ id: 'prod-1', title: 'Headset' }),
      deleteByIdSafely: vi.fn().mockResolvedValue('deleted'),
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

  it('throws ConflictException when removing product with active reservations or pending order items', async () => {
    productsRepositoryMock.deleteByIdSafely.mockResolvedValueOnce(
      'has_active_reservations',
    );

    await expect(service.remove('prod-1')).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when removing non-existent product', async () => {
    productsRepositoryMock.deleteByIdSafely.mockResolvedValueOnce('not_found');

    await expect(service.remove('prod-1')).rejects.toThrow(NotFoundException);
  });

  it('rejects non-positive price, oldPrice < price, and non-string specifications on create', async () => {
    await expect(
      service.create({
        title: 'Mouse',
        description: 'Gamer',
        price: '0.00',
        category: 'perifericos',
        section: 'ofertas',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create({
        title: 'Mouse',
        description: 'Gamer',
        price: '100.00',
        oldPrice: '90.00',
        category: 'perifericos',
        section: 'ofertas',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create({
        title: 'Mouse',
        description: 'Gamer',
        price: '100.00',
        category: 'perifericos',
        section: 'ofertas',
        specifications: { dpi: 16000 as unknown as string },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('validates oldPrice against existing price, allows clearing oldPrice to null, and keeps slug stable when title changes', async () => {
    await expect(
      service.update('prod-1', { oldPrice: '90.00' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.update('prod-1', { price: '200.00' }),
    ).rejects.toThrow(BadRequestException);

    await service.update('prod-1', {
      title: 'Headset Novo',
      oldPrice: null,
    });

    expect(productsRepositoryMock.update).toHaveBeenCalledWith(
      'prod-1',
      expect.objectContaining({
        title: 'Headset Novo',
        oldPrice: null,
      }),
    );
    const updatePayload = productsRepositoryMock.update.mock.calls.at(-1)?.[1];
    expect(updatePayload).not.toHaveProperty('slug');

    await service.update('prod-1', { slug: 'Headset Custom Slug' });
    expect(productsRepositoryMock.update).toHaveBeenLastCalledWith(
      'prod-1',
      expect.objectContaining({
        slug: 'headset-custom-slug',
      }),
    );
  });
});
