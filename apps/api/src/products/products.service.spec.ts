import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { StorageService } from '../common/services/storage.service.js';
import { ProductsRepository } from './products.repository.js';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  let service: ProductsService;
  let productsRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    productsRepositoryMock = {
      findAllWithComments: vi.fn().mockResolvedValue([]),
      findByIdAndSlugWithComments: vi.fn().mockResolvedValue(null),
      incrementViews: vi.fn().mockResolvedValue(null),
      searchWithComments: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      existsById: vi.fn().mockResolvedValue(true),
      update: vi.fn(),
      deleteById: vi.fn().mockResolvedValue(true),
      addCommentAndList: vi.fn().mockResolvedValue([]),
      findFinishedSalesWithItems: vi.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: ProductsRepository, useValue: productsRepositoryMock },
        { provide: StorageService, useValue: { uploadProductImages: vi.fn() } },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('throws NotFoundException when product is missing on findOneByIdAndSlug', async () => {
    await expect(
      service.findOneByIdAndSlug('prod-1', 'missing-slug'),
    ).rejects.toThrow(NotFoundException);
  });
});
