import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  cartItems,
  carts,
  type Database,
  favoriteItems,
  favorites,
  oauthAccounts,
  type OAuthProvider,
  products,
  userAddresses,
  users,
} from '../database/schema.js';
import { releaseExpiredOrderReservationsInTx } from '../database/stock-reservation.helper.js';

export interface AccountAddressInput {
  label?: string;
  recipientName?: string;
  isDefault?: boolean;
  cep?: string;
  logradouro?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  numero?: string;
}

export interface UpdateAccountData {
  name?: string;
  email?: string;
  cpf?: string;
  phone?: string;
  twoStepsAuth?: boolean;
  adress?: AccountAddressInput;
}

export type CartMutationResult =
  | { status: 'added' | 'updated' }
  | { status: 'product_not_found' }
  | { status: 'already_in_cart' }
  | { status: 'item_not_in_cart' }
  | { status: 'insufficient_stock'; title: string; availableStock: number };

type DbExecutor = Pick<Database, 'select' | 'insert'>;

@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async getOrCreateCartId(
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<string> {
    const [existingCart] = await executor
      .select({ id: carts.id })
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);

    if (existingCart) {
      return existingCart.id;
    }

    await executor
      .insert(carts)
      .values({ userId })
      .onConflictDoNothing({ target: carts.userId });

    const [createdCart] = await executor
      .select({ id: carts.id })
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);

    return createdCart.id;
  }

  async getOrCreateFavoriteId(
    userId: string,
    executor: DbExecutor = this.db,
  ): Promise<string> {
    const [existingFavorite] = await executor
      .select({ id: favorites.id })
      .from(favorites)
      .where(eq(favorites.userId, userId))
      .limit(1);

    if (existingFavorite) {
      return existingFavorite.id;
    }

    await executor
      .insert(favorites)
      .values({ userId })
      .onConflictDoNothing({ target: favorites.userId });

    const [createdFavorite] = await executor
      .select({ id: favorites.id })
      .from(favorites)
      .where(eq(favorites.userId, userId))
      .limit(1);

    return createdFavorite.id;
  }

  async countUsers(): Promise<number> {
    const [{ count }] = await this.db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(users);

    return count;
  }

  async findAddressByUserId(userId: string) {
    const [address] = await this.db
      .select({
        id: userAddresses.id,
        label: userAddresses.label,
        recipientName: userAddresses.recipientName,
        isDefault: userAddresses.isDefault,
        cep: userAddresses.cep,
        logradouro: userAddresses.logradouro,
        complemento: userAddresses.complemento,
        bairro: userAddresses.bairro,
        cidade: userAddresses.cidade,
        estado: userAddresses.estado,
        numero: userAddresses.numero,
      })
      .from(userAddresses)
      .where(eq(userAddresses.userId, userId))
      .orderBy(desc(userAddresses.isDefault), desc(userAddresses.updatedAt))
      .limit(1);

    return address ?? null;
  }

  async findAddressesByUserId(userId: string) {
    return this.db
      .select()
      .from(userAddresses)
      .where(eq(userAddresses.userId, userId))
      .orderBy(desc(userAddresses.isDefault), desc(userAddresses.updatedAt));
  }

  async createAddress(userId: string, data: AccountAddressInput) {
    return this.db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: userAddresses.id })
        .from(userAddresses)
        .where(eq(userAddresses.userId, userId))
        .limit(1);

      const shouldBeDefault = data.isDefault ?? existing.length === 0;
      if (shouldBeDefault) {
        await tx
          .update(userAddresses)
          .set({ isDefault: false })
          .where(eq(userAddresses.userId, userId));
      }

      const [created] = await tx
        .insert(userAddresses)
        .values({
          userId,
          label: data.label ?? null,
          recipientName: data.recipientName ?? null,
          isDefault: shouldBeDefault,
          cep: data.cep ?? null,
          logradouro: data.logradouro ?? null,
          complemento: data.complemento ?? null,
          bairro: data.bairro ?? null,
          cidade: data.cidade ?? null,
          estado: data.estado ?? null,
          numero: data.numero ?? null,
        })
        .returning();

      return created;
    });
  }

  async updateAddress(
    userId: string,
    addressId: string,
    data: AccountAddressInput,
  ) {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: userAddresses.id })
        .from(userAddresses)
        .where(
          and(eq(userAddresses.id, addressId), eq(userAddresses.userId, userId)),
        )
        .limit(1);

      if (!current) {
        return null;
      }

      if (data.isDefault === true) {
        await tx
          .update(userAddresses)
          .set({ isDefault: false })
          .where(eq(userAddresses.userId, userId));
      }

      const [updated] = await tx
        .update(userAddresses)
        .set({
          ...(data.label !== undefined && { label: data.label }),
          ...(data.recipientName !== undefined && {
            recipientName: data.recipientName,
          }),
          ...(data.isDefault !== undefined && { isDefault: data.isDefault }),
          ...(data.cep !== undefined && { cep: data.cep }),
          ...(data.logradouro !== undefined && { logradouro: data.logradouro }),
          ...(data.complemento !== undefined && {
            complemento: data.complemento,
          }),
          ...(data.bairro !== undefined && { bairro: data.bairro }),
          ...(data.cidade !== undefined && { cidade: data.cidade }),
          ...(data.estado !== undefined && { estado: data.estado }),
          ...(data.numero !== undefined && { numero: data.numero }),
        })
        .where(
          and(eq(userAddresses.id, addressId), eq(userAddresses.userId, userId)),
        )
        .returning();

      return updated ?? null;
    });
  }

  async setDefaultAddress(userId: string, addressId: string) {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: userAddresses.id })
        .from(userAddresses)
        .where(
          and(eq(userAddresses.id, addressId), eq(userAddresses.userId, userId)),
        )
        .limit(1);

      if (!current) {
        return null;
      }

      await tx
        .update(userAddresses)
        .set({ isDefault: false })
        .where(eq(userAddresses.userId, userId));

      const [updated] = await tx
        .update(userAddresses)
        .set({ isDefault: true })
        .where(
          and(eq(userAddresses.id, addressId), eq(userAddresses.userId, userId)),
        )
        .returning();

      return updated ?? null;
    });
  }

  async deleteAddress(userId: string, addressId: string): Promise<boolean> {
    const [deleted] = await this.db
      .delete(userAddresses)
      .where(
        and(eq(userAddresses.id, addressId), eq(userAddresses.userId, userId)),
      )
      .returning({ id: userAddresses.id });

    return Boolean(deleted);
  }

  async findCartItemsByUserId(userId: string) {
    return this.db
      .select({
        id: products.id,
        title: products.title,
        price: products.price,
        oldPrice: products.oldPrice,
        images: products.images,
        slug: products.slug,
        stockQuantity: products.stockQuantity,
        quantity: cartItems.quantity,
      })
      .from(cartItems)
      .innerJoin(carts, eq(cartItems.cartId, carts.id))
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(eq(carts.userId, userId))
      .orderBy(desc(cartItems.createdAt));
  }

  async findFavoriteItemsByUserId(userId: string) {
    return this.db
      .select({
        id: products.id,
        title: products.title,
        price: products.price,
        oldPrice: products.oldPrice,
        images: products.images,
        slug: products.slug,
        stockQuantity: products.stockQuantity,
      })
      .from(favoriteItems)
      .innerJoin(favorites, eq(favoriteItems.favoriteId, favorites.id))
      .innerJoin(products, eq(favoriteItems.productId, products.id))
      .where(eq(favorites.userId, userId))
      .orderBy(desc(favoriteItems.createdAt));
  }

  async findOrdersWithItemsByUserId(userId: string) {
    return this.db.query.orders.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      with: { items: true },
    });
  }

  async findListsWithItemsByUserId(userId: string) {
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

  async findAccountProfileById(userId: string) {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatarUrl: users.avatarUrl,
        cpf: users.cpf,
        phone: users.phone,
        password: users.password,
        role: users.role,
        emailVerified: users.emailVerified,
        twoStepsAuth: users.twoStepsAuth,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return user ?? null;
  }

  async findOAuthProvidersByUserId(userId: string): Promise<OAuthProvider[]> {
    const rows = await this.db
      .select({ provider: oauthAccounts.provider })
      .from(oauthAccounts)
      .where(eq(oauthAccounts.userId, userId));

    return rows.map((row) => row.provider);
  }

  async findByIdMinimal(userId: string) {
    const [user] = await this.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return user ?? null;
  }

  async findIdByEmail(email: string): Promise<string | null> {
    const [user] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    return user?.id ?? null;
  }

  async updateAccountAndAddress(userId: string, data: UpdateAccountData) {
    await this.db.transaction(async (tx) => {
      if (
        data.name !== undefined ||
        data.email !== undefined ||
        data.cpf !== undefined ||
        data.phone !== undefined ||
        data.twoStepsAuth !== undefined
      ) {
        await tx
          .update(users)
          .set({
            ...(data.name !== undefined && { name: data.name }),
            ...(data.email !== undefined && { email: data.email }),
            ...(data.cpf !== undefined && { cpf: data.cpf }),
            ...(data.phone !== undefined && { phone: data.phone }),
            ...(data.twoStepsAuth !== undefined && {
              twoStepsAuth: data.twoStepsAuth,
            }),
          })
          .where(eq(users.id, userId));
      }

      if (data.adress) {
        const [existingAddress] = await tx
          .select({ id: userAddresses.id })
          .from(userAddresses)
          .where(eq(userAddresses.userId, userId))
          .orderBy(desc(userAddresses.isDefault), desc(userAddresses.updatedAt))
          .limit(1);

        if (existingAddress) {
          await tx
            .update(userAddresses)
            .set({
              ...(data.adress.label !== undefined && {
                label: data.adress.label,
              }),
              ...(data.adress.recipientName !== undefined && {
                recipientName: data.adress.recipientName,
              }),
              ...(data.adress.cep !== undefined && { cep: data.adress.cep }),
              ...(data.adress.logradouro !== undefined && {
                logradouro: data.adress.logradouro,
              }),
              ...(data.adress.complemento !== undefined && {
                complemento: data.adress.complemento,
              }),
              ...(data.adress.bairro !== undefined && {
                bairro: data.adress.bairro,
              }),
              ...(data.adress.cidade !== undefined && {
                cidade: data.adress.cidade,
              }),
              ...(data.adress.estado !== undefined && {
                estado: data.adress.estado,
              }),
              ...(data.adress.numero !== undefined && {
                numero: data.adress.numero,
              }),
            })
            .where(eq(userAddresses.id, existingAddress.id));
        } else {
          await tx.insert(userAddresses).values({
            userId,
            label: data.adress.label ?? 'Principal',
            recipientName: data.adress.recipientName ?? null,
            isDefault: data.adress.isDefault ?? true,
            cep: data.adress.cep ?? null,
            logradouro: data.adress.logradouro ?? null,
            complemento: data.adress.complemento ?? null,
            bairro: data.adress.bairro ?? null,
            cidade: data.adress.cidade ?? null,
            estado: data.adress.estado ?? null,
            numero: data.adress.numero ?? null,
          });
        }
      }
    });
  }

  async findPasswordHashById(userId: string) {
    const [user] = await this.db
      .select({ password: users.password })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return user ?? null;
  }

  async updatePasswordById(
    userId: string,
    hashedPassword: string,
  ): Promise<boolean> {
    const [updated] = await this.db
      .update(users)
      .set({ password: hashedPassword })
      .where(eq(users.id, userId))
      .returning({ id: users.id });

    return Boolean(updated);
  }

  async findCredentialsByIdAndEmail(userId: string, email: string) {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        password: users.password,
      })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.email, email)))
      .limit(1);

    return user ?? null;
  }

  async deleteById(userId: string): Promise<void> {
    await this.db.delete(users).where(eq(users.id, userId));
  }

  async productExists(productId: string): Promise<boolean> {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    return Boolean(product);
  }

  async addCartItemSafely(
    userId: string,
    productId: string,
    quantity = 1,
  ): Promise<CartMutationResult> {
    await this.db.transaction((tx) => releaseExpiredOrderReservationsInTx(tx));

    return this.db.transaction(async (tx) => {
      const [product] = await tx
        .select({
          id: products.id,
          title: products.title,
          stockQuantity: products.stockQuantity,
        })
        .from(products)
        .where(eq(products.id, productId))
        .limit(1)
        .for('update');

      if (!product) {
        return { status: 'product_not_found' };
      }

      const cartId = await this.getOrCreateCartId(userId, tx);

      const [existing] = await tx
        .select({ id: cartItems.id })
        .from(cartItems)
        .where(
          and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
        )
        .limit(1);

      if (existing) {
        return { status: 'already_in_cart' };
      }

      if (product.stockQuantity < quantity) {
        return {
          status: 'insufficient_stock',
          title: product.title,
          availableStock: product.stockQuantity,
        };
      }

      await tx.insert(cartItems).values({
        cartId,
        productId,
        quantity,
      });

      return { status: 'added' };
    });
  }

  async updateCartItemQuantitySafely(
    userId: string,
    productId: string,
    quantity: number,
  ): Promise<CartMutationResult> {
    await this.db.transaction((tx) => releaseExpiredOrderReservationsInTx(tx));

    return this.db.transaction(async (tx) => {
      const [product] = await tx
        .select({
          id: products.id,
          title: products.title,
          stockQuantity: products.stockQuantity,
        })
        .from(products)
        .where(eq(products.id, productId))
        .limit(1)
        .for('update');

      if (!product) {
        return { status: 'product_not_found' };
      }

      const cartId = await this.getOrCreateCartId(userId, tx);

      const [existingItem] = await tx
        .select({ id: cartItems.id })
        .from(cartItems)
        .where(
          and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
        )
        .limit(1);

      if (!existingItem) {
        return { status: 'item_not_in_cart' };
      }

      if (product.stockQuantity < quantity) {
        return {
          status: 'insufficient_stock',
          title: product.title,
          availableStock: product.stockQuantity,
        };
      }

      await tx
        .update(cartItems)
        .set({ quantity })
        .where(
          and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
        );

      return { status: 'updated' };
    });
  }

  async removeCartItem(cartId: string, productId: string): Promise<boolean> {
    const [deleted] = await this.db
      .delete(cartItems)
      .where(
        and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
      )
      .returning({ id: cartItems.id });

    return Boolean(deleted);
  }

  async hasFavoriteItem(
    favoriteId: string,
    productId: string,
  ): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: favoriteItems.id })
      .from(favoriteItems)
      .where(
        and(
          eq(favoriteItems.favoriteId, favoriteId),
          eq(favoriteItems.productId, productId),
        ),
      )
      .limit(1);

    return Boolean(existing);
  }

  async addFavoriteItem(favoriteId: string, productId: string): Promise<void> {
    await this.db.insert(favoriteItems).values({
      favoriteId,
      productId,
    });
  }

  async removeFavoriteItem(
    favoriteId: string,
    productId: string,
  ): Promise<void> {
    await this.db
      .delete(favoriteItems)
      .where(
        and(
          eq(favoriteItems.favoriteId, favoriteId),
          eq(favoriteItems.productId, productId),
        ),
      );
  }

  async moveFavoriteToCart(
    userId: string,
    productId: string,
  ): Promise<CartMutationResult> {
    await this.db.transaction((tx) => releaseExpiredOrderReservationsInTx(tx));

    return this.db.transaction(async (tx) => {
      const [product] = await tx
        .select({
          id: products.id,
          title: products.title,
          stockQuantity: products.stockQuantity,
        })
        .from(products)
        .where(eq(products.id, productId))
        .limit(1)
        .for('update');

      if (!product) {
        return { status: 'product_not_found' };
      }

      const cartId = await this.getOrCreateCartId(userId, tx);

      const [alreadyInCart] = await tx
        .select({ id: cartItems.id })
        .from(cartItems)
        .where(
          and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
        )
        .limit(1);

      if (alreadyInCart) {
        return { status: 'already_in_cart' };
      }

      if (product.stockQuantity < 1) {
        return {
          status: 'insufficient_stock',
          title: product.title,
          availableStock: product.stockQuantity,
        };
      }

      await tx.insert(cartItems).values({
        cartId,
        productId,
        quantity: 1,
      });

      const [userFavorites] = await tx
        .select({ id: favorites.id })
        .from(favorites)
        .where(eq(favorites.userId, userId))
        .limit(1);

      if (userFavorites) {
        await tx
          .delete(favoriteItems)
          .where(
            and(
              eq(favoriteItems.favoriteId, userFavorites.id),
              eq(favoriteItems.productId, productId),
            ),
          );
      }

      return { status: 'added' };
    });
  }
}
