import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  isValidCpf,
  isValidPhone,
} from '../common/validators/brazilian-documents.validator.js';
import { UsersRepository } from './users.repository.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  let service: UsersService;
  let usersRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    usersRepositoryMock = {
      countUsers: vi.fn(),
      findAddressByUserId: vi.fn(),
      findAddressesByUserId: vi.fn(),
      createAddress: vi.fn(),
      updateAddress: vi.fn(),
      setDefaultAddress: vi.fn(),
      deleteAddress: vi.fn(),
      findCartItemsByUserId: vi.fn(),
      findFavoriteItemsByUserId: vi.fn(),
      findOrdersWithItemsByUserId: vi.fn(),
      findListsWithItemsByUserId: vi.fn(),
      findAccountProfileById: vi.fn(),
      findOAuthProvidersByUserId: vi.fn(),
      findByIdMinimal: vi.fn(),
      findIdByEmail: vi.fn(),
      updateAccountAndAddress: vi.fn(),
      findPasswordHashById: vi.fn(),
      updatePasswordById: vi.fn(),
      findCredentialsByIdAndEmail: vi.fn(),
      deleteById: vi.fn(),
      productExists: vi.fn(),
      getOrCreateCartId: vi.fn(),
      getOrCreateFavoriteId: vi.fn(),
      addCartItemSafely: vi.fn(),
      updateCartItemQuantitySafely: vi.fn(),
      removeCartItem: vi.fn(),
      hasFavoriteItem: vi.fn(),
      addFavoriteItem: vi.fn(),
      removeFavoriteItem: vi.fn(),
      moveFavoriteToCart: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: UsersRepository, useValue: usersRepositoryMock },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('delegates addToCart with quantity to UsersRepository.addCartItemSafely and returns updated cart', async () => {
    const cartRow = [
      {
        id: 'prod-1',
        title: 'DualSense Edge',
        price: '1299.90',
        oldPrice: null,
        images: ['https://example.com/ctrl.png'],
        slug: 'dualsense-edge',
        stockQuantity: 5,
        quantity: 2,
      },
    ];
    usersRepositoryMock.addCartItemSafely.mockResolvedValue({ status: 'added' });
    usersRepositoryMock.findCartItemsByUserId.mockResolvedValue(cartRow);

    const result = await service.addToCart('user-1', 'prod-1', 2);

    expect(usersRepositoryMock.addCartItemSafely).toHaveBeenCalledWith(
      'user-1',
      'prod-1',
      2,
    );
    expect(result).toEqual({
      message: 'Produto adicionado ao carrinho com sucesso',
      cart: cartRow,
    });
  });

  it('throws ConflictException when product is already in cart', async () => {
    usersRepositoryMock.addCartItemSafely.mockResolvedValue({
      status: 'already_in_cart',
    });

    await expect(service.addToCart('user-1', 'prod-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('throws BadRequestException when addToCart or updateCartItem exceeds available stock', async () => {
    usersRepositoryMock.addCartItemSafely.mockResolvedValue({
      status: 'insufficient_stock',
      title: 'RTX 5070',
      availableStock: 2,
    });

    await expect(service.addToCart('user-1', 'prod-1', 5)).rejects.toThrow(
      BadRequestException,
    );

    usersRepositoryMock.updateCartItemQuantitySafely.mockResolvedValue({
      status: 'insufficient_stock',
      title: 'RTX 5070',
      availableStock: 2,
    });

    await expect(
      service.updateCartItem('user-1', { productId: 'prod-1', quantity: 3 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('delegates addToFavorites using favoriteId from UsersRepository', async () => {
    const favoriteRow = [
      {
        id: 'prod-1',
        title: 'Monitor OLED',
        price: '3999.00',
        oldPrice: null,
        images: [],
        slug: 'monitor-oled',
        stockQuantity: 4,
      },
    ];
    usersRepositoryMock.productExists.mockResolvedValue(true);
    usersRepositoryMock.getOrCreateFavoriteId.mockResolvedValue('fav-1');
    usersRepositoryMock.hasFavoriteItem.mockResolvedValue(false);
    usersRepositoryMock.findFavoriteItemsByUserId.mockResolvedValue(
      favoriteRow,
    );

    const result = await service.addToFavorites('user-1', 'prod-1');

    expect(usersRepositoryMock.getOrCreateFavoriteId).toHaveBeenCalledWith(
      'user-1',
    );
    expect(usersRepositoryMock.addFavoriteItem).toHaveBeenCalledWith(
      'fav-1',
      'prod-1',
    );
    expect(result).toEqual(favoriteRow);
  });

  it('delegates getOrders to UsersRepository', async () => {
    const mockOrders = [
      {
        id: 'order-1',
        userId: 'user-1',
        status: 'finished',
        total: '499.90',
        items: [{ id: 'oi-1', orderId: 'order-1', title: 'Headset Pro' }],
      },
    ];
    usersRepositoryMock.findOrdersWithItemsByUserId.mockResolvedValue(
      mockOrders,
    );

    const result = await service.getOrders('user-1');

    expect(
      usersRepositoryMock.findOrdersWithItemsByUserId,
    ).toHaveBeenCalledWith('user-1');
    expect(result).toEqual(mockOrders);
  });

  it('moves favorite to cart via UsersRepository and rejects when out of stock', async () => {
    const cartRow = [
      {
        id: 'prod-1',
        title: 'Monitor OLED',
        price: '3999.00',
        oldPrice: null,
        images: [],
        slug: 'monitor-oled',
        stockQuantity: 3,
        quantity: 1,
      },
    ];
    usersRepositoryMock.moveFavoriteToCart.mockResolvedValue({
      status: 'added',
    });
    usersRepositoryMock.findCartItemsByUserId.mockResolvedValue(cartRow);
    usersRepositoryMock.findFavoriteItemsByUserId.mockResolvedValue([]);

    const result = await service.moveFavoriteToCart('user-1', 'prod-1');

    expect(usersRepositoryMock.moveFavoriteToCart).toHaveBeenCalledWith(
      'user-1',
      'prod-1',
    );
    expect(result).toEqual({
      message: 'Produto movido para o carrinho com sucesso',
      cart: cartRow,
      favorites: [],
    });

    usersRepositoryMock.moveFavoriteToCart.mockResolvedValue({
      status: 'insufficient_stock',
      title: 'Monitor OLED',
      availableStock: 0,
    });

    await expect(
      service.moveFavoriteToCart('user-1', 'prod-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('manages multiple user addresses (list, create, update, setDefault, delete)', async () => {
    const addr = {
      id: 'addr-1',
      label: 'Casa',
      recipientName: 'Ruan',
      isDefault: true,
      cep: '01001000',
    };
    usersRepositoryMock.findAddressesByUserId.mockResolvedValue([addr]);
    usersRepositoryMock.createAddress.mockResolvedValue(addr);
    usersRepositoryMock.updateAddress.mockResolvedValue(addr);
    usersRepositoryMock.setDefaultAddress.mockResolvedValue(addr);
    usersRepositoryMock.deleteAddress.mockResolvedValue(true);

    expect(await service.getAddresses('user-1')).toEqual([addr]);
    expect(
      await service.createAddress('user-1', {
        label: 'Casa',
        cep: '01001000',
        logradouro: 'Praça da Sé',
        bairro: 'Sé',
        cidade: 'São Paulo',
        estado: 'SP',
        numero: '100',
      }),
    ).toEqual(addr);
    expect(
      await service.updateAddress('user-1', 'addr-1', { label: 'Trabalho' }),
    ).toEqual(addr);
    expect(await service.setDefaultAddress('user-1', 'addr-1')).toEqual(addr);
    expect(await service.deleteAddress('user-1', 'addr-1')).toEqual({
      deleted: true,
    });

    usersRepositoryMock.deleteAddress.mockResolvedValue(false);
    await expect(
      service.deleteAddress('user-1', 'missing'),
    ).rejects.toThrow(NotFoundException);
  });

  it('updates cpf and phone in updateAccount and validates Brazilian CPF/phone formats', async () => {
    usersRepositoryMock.findByIdMinimal.mockResolvedValue({
      id: 'user-1',
      email: 'ruan@example.com',
    });

    await service.updateAccount('user-1', {
      cpf: '52998224725',
      phone: '11999998888',
    });

    expect(usersRepositoryMock.updateAccountAndAddress).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        cpf: '52998224725',
        phone: '11999998888',
      }),
    );

    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('12345678900')).toBe(false);
    expect(isValidPhone('(11) 99999-8888')).toBe(true);
    expect(isValidPhone('123')).toBe(false);
  });
});
