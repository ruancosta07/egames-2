import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from '../users/users.service.js';
import { ListsRepository } from './lists.repository.js';
import { ListsService } from './lists.service.js';

describe('ListsService', () => {
  let service: ListsService;
  let listsRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;
  let usersServiceMock: { getCart: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    listsRepositoryMock = {
      findAllByUserId: vi.fn().mockResolvedValue([]),
      findOneByIdAndUserId: vi.fn().mockResolvedValue(null),
      existsByUserAndName: vi.fn().mockResolvedValue(false),
      listExistsForUser: vi.fn().mockResolvedValue(true),
      createList: vi.fn(),
      updateList: vi.fn(),
      deleteList: vi.fn(),
      productExists: vi.fn().mockResolvedValue(true),
      hasItem: vi.fn().mockResolvedValue(false),
      addItem: vi.fn(),
      updateItem: vi.fn(),
      removeItem: vi.fn(),
      addListItemsToCart: vi.fn(),
    };
    usersServiceMock = {
      getCart: vi.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListsService,
        { provide: ListsRepository, useValue: listsRepositoryMock },
        { provide: UsersService, useValue: usersServiceMock },
      ],
    }).compile();

    service = module.get<ListsService>(ListsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a named custom list for the user', async () => {
    const createdRow = {
      id: 'list-1',
      userId: 'user-1',
      name: 'Lista de PC',
      description: 'Setup completo',
    };
    listsRepositoryMock.createList.mockResolvedValue(createdRow);

    const result = await service.createList('user-1', {
      name: 'Lista de PC',
      description: 'Setup completo',
    });

    expect(listsRepositoryMock.createList).toHaveBeenCalledWith('user-1', {
      name: 'Lista de PC',
      description: 'Setup completo',
    });
    expect(result).toEqual({
      message: 'Lista criada com sucesso',
      list: {
        ...createdRow,
        items: [],
      },
    });
  });

  it('rejects duplicate list names for the same user', async () => {
    listsRepositoryMock.existsByUserAndName.mockResolvedValue(true);

    await expect(
      service.createList('user-1', { name: 'Lista de PC' }),
    ).rejects.toThrow(ConflictException);
  });

  it('adds a product with quantity and note to a custom list', async () => {
    const populatedList = {
      id: 'list-1',
      userId: 'user-1',
      name: 'Lista pro Desktop',
      items: [{ productId: 'prod-1', quantity: 2, note: 'Dual channel' }],
    };
    listsRepositoryMock.findOneByIdAndUserId.mockResolvedValue(populatedList);

    const result = await service.addItem('user-1', 'list-1', {
      productId: 'prod-1',
      quantity: 2,
      note: 'Dual channel',
    });

    expect(listsRepositoryMock.addItem).toHaveBeenCalledWith(
      'list-1',
      'prod-1',
      2,
      'Dual channel',
    );
    expect(result).toEqual({
      message: 'Produto adicionado à lista com sucesso',
      list: populatedList,
    });
  });

  it('throws NotFoundException when trying to get a missing list', async () => {
    listsRepositoryMock.findOneByIdAndUserId.mockResolvedValue(null);

    await expect(service.getListById('user-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });
});
