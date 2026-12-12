import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { inArray } from 'drizzle-orm';
import { type Database, products } from '../database/schema.js';

export interface ProductShippingInfo {
  id: string;
  price: string;
  weightGrams: number;
  heightCm: number;
  widthCm: number;
  lengthCm: number;
}

@Injectable()
export class ShippingRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findProductsShippingInfo(
    productIds: string[],
  ): Promise<ProductShippingInfo[]> {
    if (productIds.length === 0) {
      return [];
    }

    return this.db
      .select({
        id: products.id,
        price: products.price,
        weightGrams: products.weightGrams,
        heightCm: products.heightCm,
        widthCm: products.widthCm,
        lengthCm: products.lengthCm,
      })
      .from(products)
      .where(inArray(products.id, productIds));
  }
}
