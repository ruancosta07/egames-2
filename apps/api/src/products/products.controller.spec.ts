import { Test, TestingModule } from '@nestjs/testing';
import { StorageService } from '../common/services/storage.service.js';
import { CategoriesRepository } from './categories.repository.js';
import { ProductsController } from './products.controller.js';
import { ProductsRepository } from './products.repository.js';
import { ProductsService } from './products.service.js';

describe('ProductsController', () => {
  let controller: ProductsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ProductsController],
      providers: [
        ProductsService,
        { provide: ProductsRepository, useValue: {} },
        { provide: CategoriesRepository, useValue: {} },
        { provide: StorageService, useValue: { uploadProductImages: vi.fn() } },
      ],
    }).compile();

    controller = module.get<ProductsController>(ProductsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
