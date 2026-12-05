import { BadRequestException } from '@nestjs/common';
import { vi } from 'vitest';
import { ShippingService } from './shipping.service.js';

describe('ShippingService', () => {
  it('returns cached quote when present in Redis', async () => {
    const cached = {
      cep: '01310100',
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
    const redisMock = {
      get: vi.fn().mockResolvedValue(JSON.stringify(cached)),
      set: vi.fn(),
    };
    const service = new ShippingService(redisMock as never);

    const result = await service.quote({
      cep: '01310-100',
      items: [{ productId: 'p-1', quantity: 1 }],
    });

    expect(result).toEqual(cached);
    expect(redisMock.set).not.toHaveBeenCalled();
  });

  it('computes shipping options and caches them in Redis', async () => {
    const redisMock = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
    };
    const service = new ShippingService(redisMock as never);

    const result = await service.quote({
      cep: '01310-100',
      items: [{ productId: 'p-1', quantity: 2 }],
    });

    expect(result.cep).toBe('01310100');
    expect(result.options).toHaveLength(3);
    expect(redisMock.set).toHaveBeenCalledTimes(1);
  });

  it('validates shipping option and throws BadRequestException for unknown option', async () => {
    const redisMock = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue(undefined),
    };
    const service = new ShippingService(redisMock as never);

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
});
