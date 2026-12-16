import { BadRequestException } from '@nestjs/common';
import { vi } from 'vitest';
import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  ShippingService,
} from './shipping.service.js';

describe('ShippingService', () => {
  const createService = (
    redisOverrides: Partial<{
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
    }> = {},
    products: Array<{
      id: string;
      price: string;
      weightGrams: number;
      heightCm: number;
      widthCm: number;
      lengthCm: number;
    }> = [],
  ) => {
    const redisMock = {
      get: redisOverrides.get ?? vi.fn().mockResolvedValue(null),
      set: redisOverrides.set ?? vi.fn().mockResolvedValue(undefined),
    };
    const repoMock = {
      findProductsShippingInfo: vi.fn().mockResolvedValue(products),
    };
    const service = new ShippingService(redisMock as never, repoMock as never);
    return { service, redisMock, repoMock };
  };

  it('returns cached quote when present in Redis', async () => {
    const cached = {
      cep: '01310100',
      freeShipping: false,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
      options: [
        {
          id: 'pac',
          carrier: 'Correios',
          service: 'PAC',
          priceCents: 1500,
          deliveryDays: 5,
        },
      ],
    };
    const { service, redisMock } = createService({
      get: vi.fn().mockResolvedValue(JSON.stringify(cached)),
    });

    const result = await service.quote({
      cep: '01310-100',
      items: [{ productId: 'p-1', quantity: 1 }],
    });

    expect(result).toEqual(cached);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it('computes shipping options using product weight/dimensions and caches them', async () => {
    const { service, redisMock } = createService({}, [
      {
        id: 'p-1',
        price: '100.00',
        weightGrams: 1500,
        heightCm: 20,
        widthCm: 20,
        lengthCm: 30,
      },
    ]);

    const result = await service.quote({
      cep: '01310-100',
      items: [{ productId: 'p-1', quantity: 2 }],
    });

    expect(result.cep).toBe('01310100');
    expect(result.freeShipping).toBe(false);
    expect(result.options).toHaveLength(3);
    expect(redisMock.set).toHaveBeenCalledTimes(1);
  });

  it('adds free shipping option when subtotal meets R$ 299 threshold', async () => {
    const { service } = createService({}, [
      {
        id: 'p-gpu',
        price: '300.00',
        weightGrams: 1200,
        heightCm: 15,
        widthCm: 25,
        lengthCm: 35,
      },
    ]);

    const result = await service.quote({
      cep: '01310-100',
      items: [{ productId: 'p-gpu', quantity: 1 }],
    });

    expect(result.freeShipping).toBe(true);
    expect(result.options[0]).toMatchObject({
      id: 'free',
      service: 'Frete Grátis',
      priceCents: 0,
    });
  });

  it('validates shipping option and throws BadRequestException for unknown option', async () => {
    const { service } = createService({}, [
      {
        id: 'p-1',
        price: '100.00',
        weightGrams: 500,
        heightCm: 10,
        widthCm: 15,
        lengthCm: 20,
      },
    ]);

    const option = await service.validateShippingOption('01310-100', 'sedex', [
      { productId: 'p-1', quantity: 1 },
    ]);
    expect(option.id).toBe('sedex');

    await expect(
      service.validateShippingOption('01310-100', 'drone', [
        { productId: 'p-1', quantity: 1 },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('aggregates duplicate productId quantities before calculating and rejects missing products', async () => {
    const { service, repoMock } = createService({}, [
      {
        id: 'p-1',
        price: '160.00',
        weightGrams: 500,
        heightCm: 10,
        widthCm: 15,
        lengthCm: 20,
      },
    ]);

    const result = await service.quote({
      cep: '01310-100',
      items: [
        { productId: 'p-1', quantity: 1 },
        { productId: 'p-1', quantity: 1 },
      ],
    });

    expect(repoMock.findProductsShippingInfo).toHaveBeenCalledWith(['p-1']);
    expect(result.freeShipping).toBe(true);

    await expect(
      service.quote({
        cep: '01310-100',
        items: [{ productId: 'missing-id', quantity: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('uses itemsSubtotalCents override for free shipping rule when provided', async () => {
    const { service } = createService({}, [
      {
        id: 'p-1',
        price: '350.00',
        weightGrams: 500,
        heightCm: 10,
        widthCm: 15,
        lengthCm: 20,
      },
    ]);

    // Order snapshot had price below R$ 299.00 even though catalog price is now R$ 350.00
    const result = await service.quote(
      {
        cep: '01310-100',
        items: [{ productId: 'p-1', quantity: 1 }],
      },
      25_000,
    );

    expect(result.freeShipping).toBe(false);
  });
});
