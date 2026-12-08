import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';
import {
  cartItems,
  carts,
  type Database,
  products,
  userListItems,
  userLists,
} from '../database/schema.js';
import { releaseExpiredOrderReservationsInTx } from '../database/stock-reservation.helper.js';

export type AddListToCartResult =
  | { status: 'empty' }
  | { status: 'added'; count: number }
  | { status: 'product_not_found' }
  | { status: 'insufficient_stock'; title: string; availableStock: number };

@Injectable()
export class ListsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findAllByUserId(userId: string) {
    return this.db.query.userLists.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      with: {
        items: {
          with: {
            product: true,
          },
        },
      },
    });
  }

  async findOneByIdAndUserId(listId: string, userId: string) {
    const list = await this.db.query.userLists.findFirst({
      where: { id: listId, userId },
      with: {
        items: {
          with: {
            product: true,
          },
        },
      },
    });

    return list ?? null;
  }

  async existsByUserAndName(
    userId: string,
    name: string,
    excludeListId?: string,
  ): Promise<boolean> {
    const condition = excludeListId
      ? and(
          eq(userLists.userId, userId),
          eq(userLists.name, name),
          ne(userLists.id, excludeListId),
        )
      : and(eq(userLists.userId, userId), eq(userLists.name, name));

    const [existing] = await this.db
      .select({ id: userLists.id })
      .from(userLists)
      .where(condition)
      .limit(1);

    return Boolean(existing);
  }

  async listExistsForUser(listId: string, userId: string): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: userLists.id })
      .from(userLists)
      .where(and(eq(userLists.id, listId), eq(userLists.userId, userId)))
      .limit(1);

    return Boolean(existing);
  }

  async createList(
    userId: string,
    data: { name: string; description?: string },
  ) {
    const [created] = await this.db
      .insert(userLists)
      .values({
        userId,
        name: data.name,
        description: data.description ?? null,
      })
      .returning();

    return created;
  }

  async updateList(
    listId: string,
    userId: string,
    data: { name?: string; description?: string },
  ): Promise<boolean> {
    const [updated] = await this.db
      .update(userLists)
      .set({
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
      })
      .where(and(eq(userLists.id, listId), eq(userLists.userId, userId)))
      .returning({ id: userLists.id });

    return Boolean(updated);
  }

  async deleteList(listId: string, userId: string): Promise<boolean> {
    const [deleted] = await this.db
      .delete(userLists)
      .where(and(eq(userLists.id, listId), eq(userLists.userId, userId)))
      .returning({ id: userLists.id });

    return Boolean(deleted);
  }

  async productExists(productId: string): Promise<boolean> {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    return Boolean(product);
  }

  async hasItem(listId: string, productId: string): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: userListItems.id })
      .from(userListItems)
      .where(
        and(
          eq(userListItems.listId, listId),
          eq(userListItems.productId, productId),
        ),
      )
      .limit(1);

    return Boolean(existing);
  }

  async addItem(
    listId: string,
    productId: string,
    quantity = 1,
    note?: string,
  ): Promise<void> {
    await this.db.insert(userListItems).values({
      listId,
      productId,
      quantity,
      note: note ?? null,
    });
  }

  async updateItem(
    listId: string,
    productId: string,
    data: { quantity?: number; note?: string },
  ): Promise<boolean> {
    const [updated] = await this.db
      .update(userListItems)
      .set({
        ...(data.quantity !== undefined && { quantity: data.quantity }),
        ...(data.note !== undefined && { note: data.note }),
      })
      .where(
        and(
          eq(userListItems.listId, listId),
          eq(userListItems.productId, productId),
        ),
      )
      .returning({ id: userListItems.id });

    return Boolean(updated);
  }

  async removeItem(listId: string, productId: string): Promise<boolean> {
    const [deleted] = await this.db
      .delete(userListItems)
      .where(
        and(
          eq(userListItems.listId, listId),
          eq(userListItems.productId, productId),
        ),
      )
      .returning({ id: userListItems.id });

    return Boolean(deleted);
  }

  async addListItemsToCart(
    userId: string,
    listId: string,
  ): Promise<AddListToCartResult> {
    await this.db.transaction((tx) => releaseExpiredOrderReservationsInTx(tx));

    return this.db.transaction(async (tx) => {
      const items = await tx
        .select({
          productId: userListItems.productId,
          quantity: userListItems.quantity,
        })
        .from(userListItems)
        .where(eq(userListItems.listId, listId));

      if (items.length === 0) {
        return { status: 'empty' };
      }

      const productIds = Array.from(new Set(items.map((i) => i.productId))).sort();
      const lockedProducts = await tx
        .select({
          id: products.id,
          title: products.title,
          stockQuantity: products.stockQuantity,
        })
        .from(products)
        .where(inArray(products.id, productIds))
        .orderBy(asc(products.id))
        .for('update');

      const productMap = new Map(lockedProducts.map((p) => [p.id, p]));

      for (const item of items) {
        const product = productMap.get(item.productId);
        if (!product) {
          return { status: 'product_not_found' };
        }
        if (product.stockQuantity < item.quantity) {
          return {
            status: 'insufficient_stock',
            title: product.title,
            availableStock: product.stockQuantity,
          };
        }
      }

      let [userCart] = await tx
        .select({ id: carts.id })
        .from(carts)
        .where(eq(carts.userId, userId))
        .limit(1);

      if (!userCart) {
        await tx
          .insert(carts)
          .values({ userId })
          .onConflictDoNothing({ target: carts.userId });

        [userCart] = await tx
          .select({ id: carts.id })
          .from(carts)
          .where(eq(carts.userId, userId))
          .limit(1);
      }

      await tx
        .insert(cartItems)
        .values(
          items.map((item) => ({
            cartId: userCart.id,
            productId: item.productId,
            quantity: item.quantity,
          })),
        )
        .onConflictDoNothing({
          target: [cartItems.cartId, cartItems.productId],
        });

      return { status: 'added', count: items.length };
    });
  }
}
