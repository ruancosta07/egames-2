import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUniqueConstraintError } from '../common/utils/pg-error.util.js';
import { CouponsRepository } from './coupons.repository.js';
import type { Coupon } from './coupons.schema.js';
import type { CreateCouponDto } from './dto/create-coupon.dto.js';
import type { UpdateCouponDto } from './dto/update-coupon.dto.js';
import type { ValidateCouponDto } from './dto/validate-coupon.dto.js';

@Injectable()
export class CouponsService {
  constructor(private readonly couponsRepository: CouponsRepository) {}

  async findAll() {
    return this.couponsRepository.findAll();
  }

  async create(dto: CreateCouponDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.couponsRepository.findByCode(code);
    if (existing) {
      throw new ConflictException(`Cupom ${code} já existe`);
    }

    if (dto.discountType === 'percentage' && dto.discountValue > 100) {
      throw new BadRequestException(
        'Desconto percentual não pode ser maior que 100%',
      );
    }

    const startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (startsAt && expiresAt && startsAt > expiresAt) {
      throw new BadRequestException(
        'A data de início não pode ser posterior à data de expiração',
      );
    }

    try {
      return await this.couponsRepository.create({
        code,
        discountType: dto.discountType,
        discountValue: dto.discountValue.toFixed(2),
        minOrderAmount:
          dto.minOrderAmount !== undefined && dto.minOrderAmount !== null
            ? dto.minOrderAmount.toFixed(2)
            : null,
        maxUses: dto.maxUses ?? null,
        startsAt,
        expiresAt,
        applicableProductIds: dto.applicableProductIds ?? null,
        applicableCategoryIds: dto.applicableCategoryIds ?? null,
        isActive: dto.isActive ?? true,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(`Cupom ${code} já existe`);
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateCouponDto) {
    const existing = await this.couponsRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Cupom não encontrado');
    }

    const code = dto.code ? dto.code.trim().toUpperCase() : undefined;
    if (code && code !== existing.code) {
      const duplicate = await this.couponsRepository.findByCode(code);
      if (duplicate) {
        throw new ConflictException(`Cupom ${code} já existe`);
      }
    }

    const effectiveDiscountType = dto.discountType ?? existing.discountType;
    const effectiveDiscountValue =
      dto.discountValue ?? Number(existing.discountValue);
    if (effectiveDiscountType === 'percentage' && effectiveDiscountValue > 100) {
      throw new BadRequestException(
        'Desconto percentual não pode ser maior que 100%',
      );
    }

    const effectiveStartsAt =
      dto.startsAt !== undefined
        ? dto.startsAt
          ? new Date(dto.startsAt)
          : null
        : existing.startsAt;
    const effectiveExpiresAt =
      dto.expiresAt !== undefined
        ? dto.expiresAt
          ? new Date(dto.expiresAt)
          : null
        : existing.expiresAt;

    if (
      effectiveStartsAt &&
      effectiveExpiresAt &&
      effectiveStartsAt > effectiveExpiresAt
    ) {
      throw new BadRequestException(
        'A data de início não pode ser posterior à data de expiração',
      );
    }

    try {
      return await this.couponsRepository.update(id, {
        ...(code !== undefined ? { code } : {}),
        ...(dto.discountType !== undefined
          ? { discountType: dto.discountType }
          : {}),
        ...(dto.discountValue !== undefined
          ? { discountValue: dto.discountValue.toFixed(2) }
          : {}),
        ...(dto.minOrderAmount !== undefined
          ? {
              minOrderAmount:
                dto.minOrderAmount !== null
                  ? dto.minOrderAmount.toFixed(2)
                  : null,
            }
          : {}),
        ...(dto.maxUses !== undefined ? { maxUses: dto.maxUses } : {}),
        ...(dto.startsAt !== undefined
          ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null }
          : {}),
        ...(dto.expiresAt !== undefined
          ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
          : {}),
        ...(dto.applicableProductIds !== undefined
          ? { applicableProductIds: dto.applicableProductIds }
          : {}),
        ...(dto.applicableCategoryIds !== undefined
          ? { applicableCategoryIds: dto.applicableCategoryIds }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(`Cupom ${code} já existe`);
      }
      throw error;
    }
  }

  async remove(id: string) {
    const deleted = await this.couponsRepository.delete(id);
    if (!deleted) {
      throw new NotFoundException('Cupom não encontrado');
    }
    return { message: 'Cupom removido com sucesso' };
  }

  async validateAndCalculateDiscount(
    rawCode: string,
    orderSubtotalCents: number,
    now = new Date(),
    items?: { productId: string; categoryId?: string | null; subtotalCents: number }[],
  ): Promise<{ coupon: Coupon; discountCents: number }> {
    const code = rawCode.trim().toUpperCase();
    const coupon = await this.couponsRepository.findByCode(code);

    if (!coupon || !coupon.isActive) {
      throw new BadRequestException('Cupom inválido ou inativo');
    }

    if (coupon.startsAt && coupon.startsAt > now) {
      throw new BadRequestException('Cupom ainda não está vigente');
    }

    if (coupon.expiresAt && coupon.expiresAt < now) {
      throw new BadRequestException('Cupom expirado');
    }

    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
      throw new BadRequestException('Limite de usos do cupom atingido');
    }

    if (coupon.minOrderAmount !== null) {
      const minCents = Math.round(Number(coupon.minOrderAmount) * 100);
      if (orderSubtotalCents < minCents) {
        throw new BadRequestException(
          `Valor mínimo do pedido para este cupom é R$ ${Number(coupon.minOrderAmount).toFixed(2)}`,
        );
      }
    }

    let eligibleSubtotalCents = orderSubtotalCents;
    const hasProductRestriction =
      Array.isArray(coupon.applicableProductIds) &&
      coupon.applicableProductIds.length > 0;
    const hasCategoryRestriction =
      Array.isArray(coupon.applicableCategoryIds) &&
      coupon.applicableCategoryIds.length > 0;

    if (hasProductRestriction || hasCategoryRestriction) {
      if (!items || items.length === 0) {
        throw new BadRequestException(
          'Cupom restrito a produtos ou categorias específicas',
        );
      }

      const eligibleItems = items.filter((item) => {
        const matchesProduct =
          hasProductRestriction &&
          coupon.applicableProductIds!.includes(item.productId);
        const matchesCategory =
          hasCategoryRestriction &&
          item.categoryId &&
          coupon.applicableCategoryIds!.includes(item.categoryId);
        return matchesProduct || matchesCategory;
      });

      if (eligibleItems.length === 0) {
        throw new BadRequestException(
          'Cupom não aplicável aos produtos do pedido',
        );
      }

      eligibleSubtotalCents = eligibleItems.reduce(
        (sum, item) => sum + item.subtotalCents,
        0,
      );
    }

    const value = Number(coupon.discountValue);
    let discountCents =
      coupon.discountType === 'percentage'
        ? Math.round((eligibleSubtotalCents * value) / 100)
        : Math.round(value * 100);

    discountCents = Math.max(0, Math.min(discountCents, eligibleSubtotalCents));

    return { coupon, discountCents };
  }

  async incrementUsage(code: string): Promise<boolean> {
    return this.couponsRepository.incrementUsage(code.trim().toUpperCase());
  }

  async validateForCheckout(dto: ValidateCouponDto) {
    const productIds = [...new Set(dto.items.map((item) => item.productId))];
    const dbProducts =
      await this.couponsRepository.findProductsForValidation(productIds);
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));

    const itemsWithPrices = dto.items.map((item) => {
      const product = productMap.get(item.productId);
      if (!product) {
        throw new BadRequestException(
          `Produto ${item.productId} não encontrado para validação do cupom`,
        );
      }

      const unitPriceCents = Math.round(Number(product.price) * 100);
      return {
        productId: product.id,
        categoryId: product.categoryId,
        subtotalCents: unitPriceCents * item.quantity,
      };
    });

    const subtotalCents = itemsWithPrices.reduce(
      (sum, item) => sum + item.subtotalCents,
      0,
    );

    const { coupon, discountCents } = await this.validateAndCalculateDiscount(
      dto.code,
      subtotalCents,
      new Date(),
      itemsWithPrices,
    );

    return {
      valid: true,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      subtotalCents,
      discountCents,
      finalSubtotalCents: Math.max(0, subtotalCents - discountCents),
    };
  }
}
