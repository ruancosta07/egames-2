import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdminGuard } from '../src/common/guards/admin.guard.js';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { CategoriesController } from '../src/products/categories.controller.js';
import { CategoriesService } from '../src/products/categories.service.js';
import { ProductsController } from '../src/products/products.controller.js';
import { ProductsService } from '../src/products/products.service.js';

describe('Products & Categories (E2E)', () => {
  let app: INestApplication;

  const categoryId = '550e8400-e29b-41d4-a716-446655440001';
  const productId = '550e8400-e29b-41d4-a716-446655440010';

  const productsServiceMock = {
    findAll: vi.fn().mockResolvedValue({
      data: [
        {
          id: productId,
          title: 'Headset Pro',
          price: '299.90',
          categoryId,
          specifications: { Driver: '50mm' },
          comments: [],
        },
      ],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    }),
    create: vi.fn().mockResolvedValue({
      message: 'Produto criado com sucesso',
      product: { id: productId, title: 'Headset Pro', categoryId },
    }),
  };

  const categoriesServiceMock = {
    listPublic: vi.fn().mockResolvedValue([
      {
        id: categoryId,
        name: 'Periféricos',
        slug: 'perifericos',
        type: 'department',
        isActive: true,
      },
    ]),
    create: vi.fn().mockResolvedValue({
      id: categoryId,
      name: 'Logitech',
      slug: 'logitech',
      type: 'brand',
    }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProductsController, CategoriesController],
      providers: [
        { provide: ProductsService, useValue: productsServiceMock },
        { provide: CategoriesService, useValue: categoriesServiceMock },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AdminGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /products parses pagination, sort, and filters', async () => {
    const res = await request(app.getHttpServer())
      .get('/products?page=1&limit=10&sort=price_asc&tags=fps,rgb&inStock=true&minPrice=50&maxPrice=500')
      .expect(200);

    expect(res.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
    expect(productsServiceMock.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        limit: 10,
        sort: 'price_asc',
        tags: ['fps', 'rgb'],
        inStock: true,
        minPrice: 50,
        maxPrice: 500,
      }),
    );
  });

  it('GET /products rejects invalid sort option with 400', async () => {
    await request(app.getHttpServer())
      .get('/products?sort=invalid_sort')
      .expect(400);
  });

  it('GET /categories and POST /categories work as expected', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/categories?type=department')
      .expect(200);
    expect(listRes.body).toHaveLength(1);
    expect(categoriesServiceMock.listPublic).toHaveBeenCalledWith('department');

    const createRes = await request(app.getHttpServer())
      .post('/categories')
      .send({ name: 'Logitech', type: 'brand' })
      .expect(201);
    expect(createRes.body.slug).toBe('logitech');
  });
});
