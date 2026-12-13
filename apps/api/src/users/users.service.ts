import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import {
  CreateUserAddressDto,
  DeleteAccountDto,
  UpdateAccountDto,
  UpdateCartItemDto,
  UpdateUserAddressDto,
} from './dto/users.dto.js';
import { UsersRepository } from './users.repository.js';

@Injectable()
export class UsersService {
  constructor(private readonly usersRepository: UsersRepository) {}

  async getUserCount(): Promise<{ count: number }> {
    const count = await this.usersRepository.countUsers();
    return { count };
  }

  async getAddress(userId: string) {
    return this.usersRepository.findAddressByUserId(userId);
  }

  async getAddresses(userId: string) {
    return this.usersRepository.findAddressesByUserId(userId);
  }

  async createAddress(userId: string, dto: CreateUserAddressDto) {
    return this.usersRepository.createAddress(userId, dto);
  }

  async updateAddress(
    userId: string,
    addressId: string,
    dto: UpdateUserAddressDto,
  ) {
    const updated = await this.usersRepository.updateAddress(
      userId,
      addressId,
      dto,
    );
    if (!updated) {
      throw new NotFoundException('Endereço não encontrado');
    }

    return updated;
  }

  async setDefaultAddress(userId: string, addressId: string) {
    const updated = await this.usersRepository.setDefaultAddress(
      userId,
      addressId,
    );
    if (!updated) {
      throw new NotFoundException('Endereço não encontrado');
    }

    return updated;
  }

  async deleteAddress(userId: string, addressId: string) {
    const deleted = await this.usersRepository.deleteAddress(userId, addressId);
    if (!deleted) {
      throw new NotFoundException('Endereço não encontrado');
    }

    return { deleted: true };
  }

  async getCart(userId: string) {
    return this.usersRepository.findCartItemsByUserId(userId);
  }

  async getFavorites(userId: string) {
    return this.usersRepository.findFavoriteItemsByUserId(userId);
  }

  async getOrders(userId: string) {
    return this.usersRepository.findOrdersWithItemsByUserId(userId);
  }

  async getAccount(userId: string) {
    const user = await this.usersRepository.findAccountProfileById(userId);
    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const [adress, cart, favorites, lists, userOrders, oauthProviders] =
      await Promise.all([
        this.getAddress(userId),
        this.getCart(userId),
        this.getFavorites(userId),
        this.usersRepository.findListsWithItemsByUserId(userId),
        this.getOrders(userId),
        this.usersRepository.findOAuthProvidersByUserId(userId),
      ]);

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      cpf: user.cpf ?? null,
      phone: user.phone ?? null,
      role: user.role,
      emailVerified: Boolean(user.emailVerified),
      hasPassword: Boolean(user.password),
      oauthProviders,
      adress,
      preferences: {
        twoStepsAuth: user.twoStepsAuth,
      },
      cart,
      favorites,
      lists,
      orders: userOrders,
    };
  }

  async updateAccount(userId: string, dto: UpdateAccountDto) {
    const user = await this.usersRepository.findByIdMinimal(userId);
    if (!user) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (dto.email && dto.email !== user.email) {
      const emailTakenId = await this.usersRepository.findIdByEmail(dto.email);
      if (emailTakenId) {
        throw new ConflictException('Esse email já está em uso');
      }
    }

    await this.usersRepository.updateAccountAndAddress(userId, {
      name: dto.name,
      email: dto.email,
      cpf: dto.cpf,
      phone: dto.phone,
      twoStepsAuth: dto.preferences?.twoStepsAuth,
      adress: dto.adress,
    });

    return { message: 'Conta atualizada com sucesso' };
  }

  async confirmPassword(userId: string, password: string) {
    const user = await this.usersRepository.findPasswordHashById(userId);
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
    const updated = await this.usersRepository.updatePasswordById(
      userId,
      hashedPassword,
    );

    if (!updated) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return { message: 'Senha alterada com sucesso' };
  }

  async deleteAccount(userId: string, dto: DeleteAccountDto) {
    const user = await this.usersRepository.findCredentialsByIdAndEmail(
      userId,
      dto.email,
    );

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

    await this.usersRepository.deleteById(userId);
    return { message: 'Conta excluída com sucesso' };
  }

  async addToCart(userId: string, productId: string, quantity = 1) {
    const outcome = await this.usersRepository.addCartItemSafely(
      userId,
      productId,
      quantity,
    );

    if (outcome.status === 'product_not_found') {
      throw new NotFoundException('Produto não encontrado');
    }

    if (outcome.status === 'already_in_cart') {
      throw new ConflictException('Produto já adicionado ao carrinho');
    }

    if (outcome.status === 'insufficient_stock') {
      throw new BadRequestException(
        outcome.availableStock === 0
          ? `O produto "${outcome.title}" está sem estoque disponível`
          : `Estoque insuficiente para "${outcome.title}". Disponível: ${outcome.availableStock} unidade(s)`,
      );
    }

    const cart = await this.getCart(userId);
    return {
      message: 'Produto adicionado ao carrinho com sucesso',
      cart,
    };
  }

  async updateCartItem(userId: string, dto: UpdateCartItemDto) {
    const outcome = await this.usersRepository.updateCartItemQuantitySafely(
      userId,
      dto.productId,
      dto.quantity,
    );

    if (outcome.status === 'product_not_found') {
      throw new NotFoundException('Produto não encontrado');
    }

    if (outcome.status === 'item_not_in_cart') {
      throw new NotFoundException('Produto não encontrado no carrinho');
    }

    if (outcome.status === 'insufficient_stock') {
      throw new BadRequestException(
        outcome.availableStock === 0
          ? `O produto "${outcome.title}" está sem estoque disponível`
          : `Estoque insuficiente para "${outcome.title}". Disponível: ${outcome.availableStock} unidade(s)`,
      );
    }

    const cart = await this.getCart(userId);
    return {
      message: 'Carrinho atualizado com sucesso',
      cart,
    };
  }

  async removeFromCart(userId: string, productId: string) {
    const cartId = await this.usersRepository.getOrCreateCartId(userId);
    const deleted = await this.usersRepository.removeCartItem(
      cartId,
      productId,
    );

    if (!deleted) {
      throw new NotFoundException('Produto não encontrado no carrinho');
    }

    return this.getCart(userId);
  }

  async addToFavorites(userId: string, productId: string) {
    const exists = await this.usersRepository.productExists(productId);
    if (!exists) {
      throw new NotFoundException('Produto não encontrado');
    }

    const favoriteId = await this.usersRepository.getOrCreateFavoriteId(userId);
    const alreadyFavorite = await this.usersRepository.hasFavoriteItem(
      favoriteId,
      productId,
    );
    if (alreadyFavorite) {
      throw new ConflictException('Produto já está nos favoritos');
    }

    await this.usersRepository.addFavoriteItem(favoriteId, productId);
    return this.getFavorites(userId);
  }

  async removeFromFavorites(userId: string, productId: string) {
    const favoriteId = await this.usersRepository.getOrCreateFavoriteId(userId);
    await this.usersRepository.removeFavoriteItem(favoriteId, productId);
    return this.getFavorites(userId);
  }

  async moveFavoriteToCart(userId: string, productId: string) {
    const outcome = await this.usersRepository.moveFavoriteToCart(
      userId,
      productId,
    );

    if (outcome.status === 'product_not_found') {
      throw new NotFoundException('Produto não encontrado');
    }

    if (outcome.status === 'already_in_cart') {
      throw new ConflictException('Produto já adicionado ao carrinho');
    }

    if (outcome.status === 'insufficient_stock') {
      throw new BadRequestException(
        `O produto "${outcome.title}" está sem estoque disponível no momento`,
      );
    }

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
