import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from '../common/services/redis.service.js';
import type { QuoteShippingDto } from './dto/quote-shipping.dto.js';

export interface ShippingOption {
  id: string;
  carrier: string;
  service: string;
  priceCents: number;
  deliveryDays: number;
}

@Injectable()
export class ShippingService {
  private readonly cacheTtlSeconds = 1800;

  constructor(private readonly redisService: RedisService) {}

  async quote(dto: QuoteShippingDto): Promise<{
    cep: string;
    options: ShippingOption[];
  }> {
    const cleanCep = dto.cep.replace(/\D/g, '');
    const itemsKey = dto.items
      .map((i) => `${i.productId}:${i.quantity}`)
      .sort()
      .join('|');
    const itemsHash = createHash('sha256')
      .update(itemsKey)
      .digest('hex')
      .slice(0, 12);
    const cacheKey = `shipping:quote:${cleanCep}:${itemsHash}`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as { cep: string; options: ShippingOption[] };
    }

    const totalUnits = dto.items.reduce((acc, item) => acc + item.quantity, 0);
    const regionDigit = Number(cleanCep[0] ?? '0');
    const baseDistanceFee = 1200 + regionDigit * 250;
    const weightFee = Math.max(0, totalUnits - 1) * 350;

    const options: ShippingOption[] = [
      {
        id: 'pac',
        carrier: 'Correios',
        service: 'PAC',
        priceCents: baseDistanceFee + weightFee,
        deliveryDays: 5 + Math.floor(regionDigit / 2),
      },
      {
        id: 'sedex',
        carrier: 'Correios',
        service: 'SEDEX',
        priceCents: Math.round((baseDistanceFee + weightFee) * 1.65),
        deliveryDays: 2 + Math.floor(regionDigit / 4),
      },
      {
        id: 'express',
        carrier: 'Jadlog',
        service: 'Expresso',
        priceCents: Math.round((baseDistanceFee + weightFee) * 1.4),
        deliveryDays: 3 + Math.floor(regionDigit / 3),
      },
    ];

    const result = { cep: cleanCep, options };
    await this.redisService.set(
      cacheKey,
      JSON.stringify(result),
      this.cacheTtlSeconds,
    );

    return result;
  }

  async validateShippingOption(
    cep: string,
    optionId: string,
    items: { productId: string; quantity: number }[],
  ): Promise<ShippingOption> {
    const { options } = await this.quote({ cep, items });
    const found = options.find((opt) => opt.id === optionId);
    if (!found) {
      throw new BadRequestException(
        `Opção de frete '${optionId}' inválida para o CEP informado`,
      );
    }
    return found;
  }
}
