import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from '../common/services/redis.service.js';
import type { QuoteShippingDto } from './dto/quote-shipping.dto.js';
import {
  type ProductShippingInfo,
  ShippingRepository,
} from './shipping.repository.js';

export const FREE_SHIPPING_THRESHOLD_CENTS = 29_900; // R$ 299,00

const DEFAULT_WEIGHT_GRAMS = 300;
const DEFAULT_HEIGHT_CM = 10;
const DEFAULT_WIDTH_CM = 15;
const DEFAULT_LENGTH_CM = 20;

export interface ShippingOption {
  id: string;
  carrier: string;
  service: string;
  priceCents: number;
  deliveryDays: number;
}

export interface ShippingQuoteResult {
  cep: string;
  freeShipping: boolean;
  freeShippingThresholdCents: number;
  options: ShippingOption[];
}

interface MelhorEnvioQuoteItem {
  id: number | string;
  name: string;
  price?: string;
  delivery_time?: number;
  error?: string;
  company?: { name?: string };
}

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);
  private readonly cacheTtlSeconds = 1800;

  constructor(
    private readonly redisService: RedisService,
    private readonly shippingRepository: ShippingRepository,
  ) {}

  async quote(
    dto: QuoteShippingDto,
    itemsSubtotalCentsOverride?: number,
  ): Promise<ShippingQuoteResult> {
    const cleanCep = dto.cep.replace(/\D/g, '');
    const aggregatedMap = new Map<string, number>();
    for (const item of dto.items) {
      aggregatedMap.set(
        item.productId,
        (aggregatedMap.get(item.productId) ?? 0) + item.quantity,
      );
    }
    const aggregatedItems = Array.from(aggregatedMap.entries())
      .map(([productId, quantity]) => ({ productId, quantity }))
      .sort((a, b) => a.productId.localeCompare(b.productId));

    const itemsKey = aggregatedItems
      .map((i) => `${i.productId}:${i.quantity}`)
      .join('|');
    const itemsHash = createHash('sha256')
      .update(itemsKey)
      .digest('hex')
      .slice(0, 12);
    const cacheKey = `shipping:quote:v2:${cleanCep}:${itemsHash}:${itemsSubtotalCentsOverride ?? 'db'}`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as ShippingQuoteResult;
    }

    const productIds = aggregatedItems.map((i) => i.productId);
    const dbProducts =
      await this.shippingRepository.findProductsShippingInfo(productIds);
    const productMap = new Map<string, ProductShippingInfo>(
      dbProducts.map((p) => [p.id, p]),
    );

    let itemsSubtotalCents = 0;
    let totalWeightGrams = 0;
    let totalVolumetricGrams = 0;

    const gatewayProducts = aggregatedItems.map((item) => {
      const info = productMap.get(item.productId);
      if (!info) {
        throw new BadRequestException(
          `Produto ${item.productId} não encontrado para cálculo de frete`,
        );
      }

      const weightGrams = info.weightGrams ?? DEFAULT_WEIGHT_GRAMS;
      const heightCm = info.heightCm ?? DEFAULT_HEIGHT_CM;
      const widthCm = info.widthCm ?? DEFAULT_WIDTH_CM;
      const lengthCm = info.lengthCm ?? DEFAULT_LENGTH_CM;
      const unitPriceCents = Math.round(Number(info.price) * 100);

      itemsSubtotalCents += unitPriceCents * item.quantity;
      totalWeightGrams += weightGrams * item.quantity;
      // Volumetric weight in grams: (H * W * L) / 6000 * 1000 = (H * W * L) / 6
      totalVolumetricGrams +=
        Math.round((heightCm * widthCm * lengthCm) / 6) * item.quantity;

      return {
        id: item.productId,
        width: widthCm,
        height: heightCm,
        length: lengthCm,
        weight: Number((weightGrams / 1000).toFixed(3)),
        insurance_value: Number((unitPriceCents / 100).toFixed(2)),
        quantity: item.quantity,
      };
    });

    const effectiveSubtotalCents =
      itemsSubtotalCentsOverride ?? itemsSubtotalCents;
    const freeShipping =
      effectiveSubtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS;
    const regionDigit = Number(cleanCep[0] ?? '0');

    let options = await this.fetchGatewayOptions(cleanCep, gatewayProducts);
    if (!options || options.length === 0) {
      const billableGrams = Math.max(totalWeightGrams, totalVolumetricGrams);
      options = this.calculateFallbackOptions(regionDigit, billableGrams);
    }

    if (freeShipping) {
      options = [
        {
          id: 'free',
          carrier: 'Egames',
          service: 'Frete Grátis',
          priceCents: 0,
          deliveryDays: 5 + Math.floor(regionDigit / 2),
        },
        ...options,
      ];
    }

    const result: ShippingQuoteResult = {
      cep: cleanCep,
      freeShipping,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
      options,
    };

    await this.redisService.set(
      cacheKey,
      JSON.stringify(result),
      this.cacheTtlSeconds,
    );

    return result;
  }

  private async fetchGatewayOptions(
    cleanCep: string,
    productsPayload: Array<{
      id: string;
      width: number;
      height: number;
      length: number;
      weight: number;
      insurance_value: number;
      quantity: number;
    }>,
  ): Promise<ShippingOption[] | null> {
    const token = process.env.MELHOR_ENVIO_TOKEN;
    if (!token) {
      return null;
    }

    const apiUrl =
      process.env.MELHOR_ENVIO_API_URL ??
      'https://melhorenvio.com.br/api/v2/me/shipment/calculate';
    const originCep = (
      process.env.MELHOR_ENVIO_ORIGIN_CEP ?? '01310100'
    ).replace(/\D/g, '');

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'Egames API (contato@egames.dev)',
        },
        body: JSON.stringify({
          from: { postal_code: originCep },
          to: { postal_code: cleanCep },
          products: productsPayload,
        }),
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        this.logger.warn(
          `Melhor Envio retornou status ${response.status}; usando cálculo fallback`,
        );
        return null;
      }

      const data = (await response.json()) as MelhorEnvioQuoteItem[];
      if (!Array.isArray(data)) {
        return null;
      }

      const valid = data
        .filter((item) => !item.error && item.price !== undefined)
        .map((item) => ({
          id: String(item.id),
          carrier: item.company?.name ?? 'Transportadora',
          service: item.name,
          priceCents: Math.round(Number(item.price) * 100),
          deliveryDays: item.delivery_time ?? 5,
        }));

      return valid.length > 0 ? valid : null;
    } catch (error) {
      this.logger.warn(
        `Falha ao consultar gateway de frete (${error instanceof Error ? error.message : String(error)}); usando fallback`,
      );
      return null;
    }
  }

  private calculateFallbackOptions(
    regionDigit: number,
    billableGrams: number,
  ): ShippingOption[] {
    const baseDistanceFee = 1200 + regionDigit * 250;
    const extraKg = Math.max(0, Math.ceil((billableGrams - 500) / 1000));
    const weightFee = extraKg * 450;

    return [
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
  }

  async validateShippingOption(
    cep: string,
    optionId: string,
    items: { productId: string; quantity: number }[],
    itemsSubtotalCents?: number,
  ): Promise<ShippingOption> {
    const { options } = await this.quote({ cep, items }, itemsSubtotalCents);
    const found = options.find((opt) => opt.id === optionId);
    if (!found) {
      throw new BadRequestException(
        `Opção de frete '${optionId}' inválida para o CEP informado`,
      );
    }
    return found;
  }
}
