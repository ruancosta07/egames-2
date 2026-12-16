import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BannersController } from '../src/banners/banners.controller.js';
import { BannersService } from '../src/banners/banners.service.js';
import { AdminGuard } from '../src/common/guards/admin.guard.js';
import { AuthGuard } from '../src/common/guards/auth.guard.js';
import { CouponsController } from '../src/coupons/coupons.controller.js';
import { CouponsService } from '../src/coupons/coupons.service.js';
import { ShippingController } from '../src/shipping/shipping.controller.js';
import { ShippingService } from '../src/shipping/shipping.service.js';

describe('Banners, Coupons & Shipping (E2E)', () => {
  let app: INestApplication;

  const bannerId1 = '550e8400-e29b-41d4-a716-446655440001';
  const bannerId2 = '550e8400-e29b-41d4-a716-446655440002';
  const couponId = '550e8400-e29b-41d4-a716-446655440010';
  const productId = '550e8400-e29b-41d4-a716-446655440020';

  const bannersServiceMock = {
    listPublic: vi.fn().mockResolvedValue([
      {
        id: bannerId1,
        title: 'Semana Gamer',
        imageUrl: 'https://cdn.egames.dev/banners/hero.webp',
        displayOrder: 0,
      },
    ]),
    findAllAdmin: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    update: vi.fn(),
    reorder: vi.fn().mockResolvedValue({ updated: 2 }),
    remove: vi.fn().mockResolvedValue({ deleted: true }),
  };

  const couponsServiceMock = {
    findAll: vi.fn().mockResolvedValue([
      {
        id: couponId,
        code: 'EGAMES10',
        type: 'percentage',
        value: '10.00',
        isActive: true,
      },
    ]),
    create: vi.fn().mockResolvedValue({
      id: couponId,
      code: 'EGAMES10',
      type: 'percentage',
      value: '10.00',
    }),
    update: vi.fn().mockResolvedValue({
      id: couponId,
      code: 'EGAMES10',
      isActive: false,
    }),
    remove: vi.fn().mockResolvedValue({ deleted: true }),
    validateForCheckout: vi.fn().mockResolvedValue({
      valid: true,
      code: 'EGAMES10',
      discountType: 'percentage',
      discountValue: '10.00',
      subtotalCents: 20000,
      discountCents: 2000,
      finalSubtotalCents: 18000,
    }),
  };

  const shippingServiceMock = {
    quote: vi.fn().mockResolvedValue({
      cep: '01310-100',
      options: [
        {
          id: 'sedex',
          service: 'SEDEX',
          priceCents: 2490,
          estimatedDays: 2,
        },
      ],
    }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BannersController, CouponsController, ShippingController],
      providers: [
        { provide: BannersService, useValue: bannersServiceMock },
        { provide: CouponsService, useValue: couponsServiceMock },
        { provide: ShippingService, useValue: shippingServiceMock },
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

  it('GET /banners returns active public banners and PATCH /banners/reorder reorders them', async () => {
    const publicRes = await request(app.getHttpServer())
      .get('/banners')
      .expect(200);
    expect(publicRes.body).toHaveLength(1);
    expect(publicRes.body[0].title).toBe('Semana Gamer');

    const reorderRes = await request(app.getHttpServer())
      .patch('/banners/reorder')
      .send({
        items: [
          { id: bannerId2, displayOrder: 0 },
          { id: bannerId1, displayOrder: 1 },
        ],
      })
      .expect(200);
    expect(reorderRes.body).toEqual({ updated: 2 });
    expect(bannersServiceMock.reorder).toHaveBeenCalledWith({
      items: [
        { id: bannerId2, displayOrder: 0 },
        { id: bannerId1, displayOrder: 1 },
      ],
    });
  });

  it('CRUD /coupons creates, lists, updates, and deletes coupons', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/coupons')
      .send({
        code: 'EGAMES10',
        discountType: 'percentage',
        discountValue: 10,
      })
      .expect(201);
    expect(createRes.body.code).toBe('EGAMES10');

    const listRes = await request(app.getHttpServer())
      .get('/coupons')
      .expect(200);
    expect(listRes.body).toHaveLength(1);

    const patchRes = await request(app.getHttpServer())
      .patch(`/coupons/${couponId}`)
      .send({ isActive: false })
      .expect(200);
    expect(patchRes.body.isActive).toBe(false);

    const delRes = await request(app.getHttpServer())
      .delete(`/coupons/${couponId}`)
      .expect(200);
    expect(delRes.body).toEqual({ deleted: true });
  });

  it('POST /shipping/quote returns shipping options for valid CEP and items', async () => {
    const res = await request(app.getHttpServer())
      .post('/shipping/quote')
      .send({
        cep: '01310-100',
        items: [{ productId, quantity: 2 }],
      })
      .expect(201);

    expect(res.body.cep).toBe('01310-100');
    expect(res.body.options).toHaveLength(1);
    expect(res.body.options[0].id).toBe('sedex');
  });

  it('POST /coupons/validate validates coupon for authenticated client', async () => {
    const res = await request(app.getHttpServer())
      .post('/coupons/validate')
      .send({
        code: 'EGAMES10',
        items: [{ productId, quantity: 2 }],
      })
      .expect(200);

    expect(res.body.valid).toBe(true);
    expect(res.body.discountCents).toBe(2000);
    expect(couponsServiceMock.validateForCheckout).toHaveBeenCalledWith({
      code: 'EGAMES10',
      items: [{ productId, quantity: 2 }],
    });
  });

  it('POST /coupons rejects whitespace-only code and PATCH /coupons/:id preserves minOrderAmount: null', async () => {
    await request(app.getHttpServer())
      .post('/coupons')
      .send({
        code: '   ',
        discountType: 'fixed',
        discountValue: 10,
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/coupons/${couponId}`)
      .send({ minOrderAmount: null })
      .expect(200);

    expect(couponsServiceMock.update).toHaveBeenCalledWith(couponId, {
      minOrderAmount: null,
    });
  });
});
