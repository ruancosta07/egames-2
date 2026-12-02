import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import bcrypt from 'bcrypt';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  cartItems,
  carts,
  type Database,
  favoriteItems,
  oauthAccounts,
  products,
  userAddresses,
  users,
} from '../database/schema.js';
import {
  DeleteAccountDto,
  UpdateAccountDto,
  UpdateCartItemDto,
} from './dto/users.dto.js';

@Injectable()
export class UsersService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  private async getOrCreateCartId(
    userId: string,
    executor: Pick<Database, 'select' | 'insert'> = this.db,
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

  async getUserCount(): Promise<{ count: number }> {
    const [{ count }] = await this.db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(users);

    return { count };
  }

  async getAddress(userId: string) {
    const [address] = await this.db
      .select({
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
      .limit(1);

    return address ?? null;
  }

  async getCart(userId: string) {
    return this.db
      .select({
        id: products.id,
        title: products.title,
        price: products.price,
        oldPrice: products.oldPrice,
        images: products.images,
        slug: products.slug,
        quantity: cartItems.quantity,
      })
      .from(cartItems)
      .innerJoin(carts, eq(cartItems.cartId, carts.id))
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(eq(carts.userId, userId))
      .orderBy(desc(cartItems.createdAt));
  }

  async getFavorites(userId: string) {
    return this.db
      .select({
        id: products.id,
        title: products.title,
        price: products.price,
        oldPrice: products.oldPrice,
        images: products.images,
        slug: products.slug,
      })
      .from(favoriteItems)
      .innerJoin(products, eq(favoriteItems.productId, products.id))
      .where(eq(favoriteItems.userId, userId))
      .orderBy(desc(favoriteItems.createdAt));
  }

  async getOrders(userId: string) {
    return this.db.query.orders.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      with: { items: true },
    });
  }

  async getAccount(userId: string) {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatarUrl: users.avatarUrl,
        password: users.password,
        role: users.role,
        twoStepsAuth: users.twoStepsAuth,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const [adress, cart, favorites, userOrders, linkedAccounts] =
      await Promise.all([
        this.getAddress(userId),
        this.getCart(userId),
        this.getFavorites(userId),
        this.getOrders(userId),
        this.db
          .select({ provider: oauthAccounts.provider })
          .from(oauthAccounts)
          .where(eq(oauthAccounts.userId, userId)),
      ]);

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      role: user.role,
      hasPassword: Boolean(user.password),
      oauthProviders: linkedAccounts.map((account) => account.provider),
      adress,
      preferences: {
        twoStepsAuth: user.twoStepsAuth,
      },
      cart,
      favorites,
      orders: userOrders,
    };
  }

  async updateAccount(userId: string, dto: UpdateAccountDto) {
    const [user] = await this.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (dto.email && dto.email !== user.email) {
      const [emailTaken] = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, dto.email))
        .limit(1);

      if (emailTaken) {
        throw new ConflictException('Esse email já está em uso');
      }
    }

    await this.db.transaction(async (tx) => {
      if (
        dto.name !== undefined ||
        dto.email !== undefined ||
        dto.preferences?.twoStepsAuth !== undefined
      ) {
        await tx
          .update(users)
          .set({
            ...(dto.name !== undefined && { name: dto.name }),
            ...(dto.email !== undefined && { email: dto.email }),
            ...(dto.preferences?.twoStepsAuth !== undefined && {
              twoStepsAuth: dto.preferences.twoStepsAuth,
            }),
          })
          .where(eq(users.id, userId));
      }

      if (dto.adress) {
        await tx
          .insert(userAddresses)
          .values({
            userId,
            cep: dto.adress.cep ?? null,
            logradouro: dto.adress.logradouro ?? null,
            complemento: dto.adress.complemento ?? null,
            bairro: dto.adress.bairro ?? null,
            cidade: dto.adress.cidade ?? null,
            estado: dto.adress.estado ?? null,
            numero: dto.adress.numero ?? null,
          })
          .onConflictDoUpdate({
            target: userAddresses.userId,
            set: {
              ...(dto.adress.cep !== undefined && { cep: dto.adress.cep }),
              ...(dto.adress.logradouro !== undefined && {
                logradouro: dto.adress.logradouro,
              }),
              ...(dto.adress.complemento !== undefined && {
                complemento: dto.adress.complemento,
              }),
              ...(dto.adress.bairro !== undefined && {
                bairro: dto.adress.bairro,
              }),
              ...(dto.adress.cidade !== undefined && {
                cidade: dto.adress.cidade,
              }),
              ...(dto.adress.estado !== undefined && {
                estado: dto.adress.estado,
              }),
              ...(dto.adress.numero !== undefined && {
                numero: dto.adress.numero,
              }),
            },
          });
      }
    });

    return { message: 'Conta atualizada com sucesso' };
  }

  async confirmPassword(userId: string, password: string) {
    const [user] = await this.db
      .select({ password: users.password })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (!user.password) {
      throw new BadRequestException(
        'Esta conta utiliza login social e não possui senha cadastrada',
      );
    }

    const matches = await bcrypt.compare(password, user.password);
    if (!matches) {
      throw new UnauthorizedException('Senha incorreta');
    }

    return { message: 'Senha confirmada com sucesso' };
  }

  async changePassword(userId: string, newPassword: string) {
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    const [updated] = await this.db
      .update(users)
      .set({ password: hashedPassword })
      .where(eq(users.id, userId))
      .returning({ id: users.id });

    if (!updated) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return { message: 'Senha alterada com sucesso' };
  }

  async deleteAccount(userId: string, dto: DeleteAccountDto) {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        password: users.password,
      })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.email, dto.email)))
      .limit(1);

    if (!user) {
      throw new BadRequestException('Email ou senha incorretos');
    }

    if (!user.password) {
      throw new BadRequestException(
        'Esta conta utiliza login social e não possui senha cadastrada',
      );
    }

    const matches = await bcrypt.compare(dto.password, user.password);
    if (!matches) {
      throw new BadRequestException('Email ou senha incorretos');
    }

    await this.db.delete(users).where(eq(users.id, userId));
    return { message: 'Conta excluída com sucesso' };
  }

  async addToCart(userId: string, productId: string) {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    const cartId = await this.getOrCreateCartId(userId);

    const [existing] = await this.db
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(
        and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
      )
      .limit(1);

    if (existing) {
      throw new ConflictException('Produto já adicionado ao carrinho');
    }

    await this.db.insert(cartItems).values({
      cartId,
      productId,
      quantity: 1,
    });

    const cart = await this.getCart(userId);
    return {
      message: 'Produto adicionado ao carrinho com sucesso',
      cart,
    };
  }

  async updateCartItem(userId: string, dto: UpdateCartItemDto) {
    const cartId = await this.getOrCreateCartId(userId);

    const [updated] = await this.db
      .update(cartItems)
      .set({ quantity: dto.quantity })
      .where(
        and(
          eq(cartItems.cartId, cartId),
          eq(cartItems.productId, dto.productId),
        ),
      )
      .returning({ id: cartItems.id });

    if (!updated) {
      throw new NotFoundException('Produto não encontrado no carrinho');
    }

    const cart = await this.getCart(userId);
    return {
      message: 'Carrinho atualizado com sucesso',
      cart,
    };
  }

  async removeFromCart(userId: string, productId: string) {
    const cartId = await this.getOrCreateCartId(userId);

    const [deleted] = await this.db
      .delete(cartItems)
      .where(
        and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
      )
      .returning({ id: cartItems.id });

    if (!deleted) {
      throw new NotFoundException('Produto não encontrado no carrinho');
    }

    return this.getCart(userId);
  }

  async addToFavorites(userId: string, productId: string) {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    const [existing] = await this.db
      .select({ id: favoriteItems.id })
      .from(favoriteItems)
      .where(
        and(
          eq(favoriteItems.userId, userId),
          eq(favoriteItems.productId, productId),
        ),
      )
      .limit(1);

    if (existing) {
      throw new ConflictException('Produto já está nos favoritos');
    }

    await this.db.insert(favoriteItems).values({
      userId,
      productId,
    });

    return this.getFavorites(userId);
  }

  async removeFromFavorites(userId: string, productId: string) {
    await this.db
      .delete(favoriteItems)
      .where(
        and(
          eq(favoriteItems.userId, userId),
          eq(favoriteItems.productId, productId),
        ),
      );

    return this.getFavorites(userId);
  }

  async moveFavoriteToCart(userId: string, productId: string) {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!product) {
      throw new NotFoundException('Produto não encontrado');
    }

    await this.db.transaction(async (tx) => {
      const cartId = await this.getOrCreateCartId(userId, tx);

      const [alreadyInCart] = await tx
        .select({ id: cartItems.id })
        .from(cartItems)
        .where(
          and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId)),
        )
        .limit(1);

      if (alreadyInCart) {
        throw new ConflictException('Produto já adicionado ao carrinho');
      }

      await tx.insert(cartItems).values({
        cartId,
        productId,
        quantity: 1,
      });

      await tx
        .delete(favoriteItems)
        .where(
          and(
            eq(favoriteItems.userId, userId),
            eq(favoriteItems.productId, productId),
          ),
        );
    });

    const [cart, favorites] = await Promise.all([
      this.getCart(userId),
      this.getFavorites(userId),
    ]);

    return {
      message: 'Produto movido para o carrinho com sucesso',
      cart,
      favorites,
    };
  }
}
