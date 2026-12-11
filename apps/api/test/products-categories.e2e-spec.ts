import {
  ConflictException,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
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
    update: vi.fn().mockResolvedValue({
      message: 'Produto atualizado com sucesso',
      product: { id: productId, title: 'Headset Pro', oldPrice: null },
    }),
    remove: vi.fn(),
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

  it('DELETE /products/:id returns 409 Conflict when product has active reservations', async () => {
    productsServiceMock.remove.mockRejectedValueOnce(
      new ConflictException(
        'Não é possível excluir um produto com estoque reservado ou vinculado a pedidos pendentes',
      ),
    );

    await request(app.getHttpServer())
      .delete(`/products/${productId}`)
      .expect(409);
  });

  it('GET /products parses inStock=1/0 and rejects invalid inStock values with 400', async () => {
    await request(app.getHttpServer())
      .get('/products?inStock=1')
      .expect(200);
    expect(productsServiceMock.findAll).toHaveBeenLastCalledWith(
      expect.objectContaining({ inStock: true }),
    );

    await request(app.getHttpServer())
      .get('/products?inStock=0')
      .expect(200);
    expect(productsServiceMock.findAll).toHaveBeenLastCalledWith(
      expect.objectContaining({ inStock: false }),
    );

    await request(app.getHttpServer())
      .get('/products?inStock=abc')
      .expect(400);

    await request(app.getHttpServer())
      .get('/products?inStock=yes')
      .expect(400);
  });

  it('POST /products validates decimal price > 0 and string-only specifications', async () => {
    await request(app.getHttpServer())
      .post('/products')
      .send({
        title: 'Teclado',
        description: 'Mecânico',
        price: '0',
        category: 'perifericos',
        section: 'ofertas',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/products')
      .send({
        title: 'Teclado',
        description: 'Mecânico',
        price: '199.90',
        category: 'perifericos',
        section: 'ofertas',
        specifications: { switches: 123 },
      })
      .expect(400);
  });

  it('PATCH /products/:id allows clearing oldPrice explicitly to null', async () => {
    await request(app.getHttpServer())
      .patch(`/products/${productId}`)
      .send({ oldPrice: null })
      .expect(200);

    expect(productsServiceMock.update).toHaveBeenCalledWith(
      productId,
      expect.objectContaining({ oldPrice: null }),
    );
  });

  it('GET /categories rejects invalid type query parameter with 400', async () => {
    await request(app.getHttpServer())
      .get('/categories?type=invalid_type')
      .expect(400);
  });
});
