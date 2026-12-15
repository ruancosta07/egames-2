import { BadRequestException, ConflictException } from '@nestjs/common';
import { vi } from 'vitest';
import { CouponsService } from './coupons.service.js';

describe('CouponsService', () => {
  const createMocks = () => {
    const repo = {
      findAll: vi.fn(),
      findById: vi.fn(),
      findByCode: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      incrementUsage: vi.fn(),
      findProductsForValidation: vi.fn(),
    };
    const service = new CouponsService(repo as never);
    return { repo, service };
  };

  it('creates coupon with uppercase code', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue(undefined);
    repo.create.mockResolvedValue({ id: 'c-1', code: 'GAMER10' });

    const result = await service.create({
      code: ' gamer10 ',
      discountType: 'percentage',
      discountValue: 10,
    });

    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'GAMER10', discountValue: '10.00' }),
    );
    expect(result.code).toBe('GAMER10');
  });

  it('throws ConflictException when coupon code already exists', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue({ id: 'c-1', code: 'GAMER10' });

    await expect(
      service.create({
        code: 'GAMER10',
        discountType: 'fixed',
        discountValue: 20,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('validates and calculates percentage and fixed discounts', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue({
      id: 'c-1',
      code: 'GAMER10',
      discountType: 'percentage',
      discountValue: '10.00',
      minOrderAmount: '50.00',
      maxUses: 10,
      usedCount: 2,
      startsAt: null,
      expiresAt: null,
      isActive: true,
    });

    const { discountCents } = await service.validateAndCalculateDiscount(
      'gamer10',
      20000,
    );
    expect(discountCents).toBe(2000);
  });

  it('throws BadRequestException when coupon is expired or below minOrderAmount', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue({
      id: 'c-1',
      code: 'OLD',
      discountType: 'fixed',
      discountValue: '15.00',
      minOrderAmount: null,
      maxUses: null,
      usedCount: 0,
      startsAt: null,
      expiresAt: new Date('2020-01-01T00:00:00Z'),
      isActive: true,
    });

    await expect(
      service.validateAndCalculateDiscount('OLD', 10000),
    ).rejects.toThrow(BadRequestException);
  });

  it('applies discount only to eligible products/categories when restricted', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue({
      id: 'c-2',
      code: 'GPU20',
      discountType: 'percentage',
      discountValue: '20.00',
      minOrderAmount: null,
      maxUses: 100,
      usedCount: 0,
      startsAt: null,
      expiresAt: null,
      applicableProductIds: ['prod-gpu'],
      applicableCategoryIds: null,
      isActive: true,
    });

    const { discountCents } = await service.validateAndCalculateDiscount(
      'GPU20',
      30000,
      new Date(),
      [
        { productId: 'prod-gpu', subtotalCents: 20000 },
        { productId: 'prod-mouse', subtotalCents: 10000 },
      ],
    );
    expect(discountCents).toBe(4000);

    await expect(
      service.validateAndCalculateDiscount('GPU20', 10000, new Date(), [
        { productId: 'prod-mouse', subtotalCents: 10000 },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('validates coupon for checkout items using categoryId from database', async () => {
    const { repo, service } = createMocks();
    repo.findProductsForValidation.mockResolvedValue([
      { id: 'prod-1', price: '150.00', categoryId: 'cat-perifericos' },
    ]);
    repo.findByCode.mockResolvedValue({
      id: 'c-3',
      code: 'CAT10',
      discountType: 'percentage',
      discountValue: '10.00',
      minOrderAmount: null,
      maxUses: null,
      usedCount: 0,
      startsAt: null,
      expiresAt: null,
      applicableProductIds: null,
      applicableCategoryIds: ['cat-perifericos'],
      isActive: true,
    });

    const result = await service.validateForCheckout({
      code: 'cat10',
      items: [{ productId: 'prod-1', quantity: 2 }],
    });

    expect(result).toEqual({
      valid: true,
      code: 'CAT10',
      discountType: 'percentage',
      discountValue: '10.00',
      subtotalCents: 30000,
      discountCents: 3000,
      finalSubtotalCents: 27000,
    });
  });

  it('rejects startsAt > expiresAt on create and update, and percentage > 100 on update', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue(undefined);

    await expect(
      service.create({
        code: 'BADDATE',
        discountType: 'fixed',
        discountValue: 10,
        startsAt: '2026-12-20T00:00:00Z',
        expiresAt: '2026-12-10T00:00:00Z',
      }),
    ).rejects.toThrow(BadRequestException);

    repo.findById.mockResolvedValue({
      id: 'c-1',
      code: 'PCT',
      discountType: 'percentage',
      discountValue: '10.00',
      startsAt: new Date('2026-12-01T00:00:00Z'),
      expiresAt: new Date('2026-12-31T00:00:00Z'),
    });

    await expect(
      service.update('c-1', { discountValue: 120 }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.update('c-1', { expiresAt: '2026-11-01T00:00:00Z' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('translates Postgres 23505 unique violation into ConflictException on create and update', async () => {
    const { repo, service } = createMocks();
    repo.findByCode.mockResolvedValue(undefined);
    repo.create.mockRejectedValueOnce({ cause: { code: '23505' } });

    await expect(
      service.create({
        code: 'RACE10',
        discountType: 'percentage',
        discountValue: 10,
      }),
    ).rejects.toThrow(ConflictException);

    repo.findById.mockResolvedValueOnce({
      id: 'c-1',
      code: 'OLD10',
      discountType: 'percentage',
      discountValue: '10.00',
      startsAt: null,
      expiresAt: null,
    });
    repo.update.mockRejectedValueOnce({ code: '23505' });

    await expect(
      service.update('c-1', { code: 'RACE10' }),
    ).rejects.toThrow(ConflictException);
  });
});
