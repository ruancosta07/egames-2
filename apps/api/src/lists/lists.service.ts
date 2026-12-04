import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UsersService } from '../users/users.service.js';
import {
  AddListItemDto,
  CreateListDto,
  UpdateListDto,
  UpdateListItemDto,
} from './dto/lists.dto.js';
import { ListsRepository } from './lists.repository.js';

@Injectable()
export class ListsService {
  constructor(
    private readonly listsRepository: ListsRepository,
    private readonly usersService: UsersService,
  ) {}

  async getUserLists(userId: string) {
    return this.listsRepository.findAllByUserId(userId);
  }

  async getListById(userId: string, listId: string) {
    const list = await this.listsRepository.findOneByIdAndUserId(
      listId,
      userId,
    );
    if (!list) {
      throw new NotFoundException('Lista não encontrada');
    }

    return list;
  }

  async createList(userId: string, dto: CreateListDto) {
    const nameTaken = await this.listsRepository.existsByUserAndName(
      userId,
      dto.name,
    );
    if (nameTaken) {
      throw new ConflictException('Você já possui uma lista com esse nome');
    }

    const created = await this.listsRepository.createList(userId, {
      name: dto.name,
      description: dto.description,
    });

    return {
      message: 'Lista criada com sucesso',
      list: {
        ...created,
        items: [],
      },
    };
  }

  async updateList(userId: string, listId: string, dto: UpdateListDto) {
    if (dto.name === undefined && dto.description === undefined) {
      throw new BadRequestException('Informe ao menos um campo para atualizar');
    }

    const exists = await this.listsRepository.listExistsForUser(listId, userId);
    if (!exists) {
      throw new NotFoundException('Lista não encontrada');
    }

    if (dto.name !== undefined) {
      const nameTaken = await this.listsRepository.existsByUserAndName(
        userId,
        dto.name,
        listId,
      );
      if (nameTaken) {
        throw new ConflictException('Você já possui uma lista com esse nome');
      }
    }

    await this.listsRepository.updateList(listId, userId, {
      name: dto.name,
      description: dto.description,
    });

    const list = await this.getListById(userId, listId);
    return {
      message: 'Lista atualizada com sucesso',
      list,
    };
  }

  async deleteList(userId: string, listId: string) {
    const deleted = await this.listsRepository.deleteList(listId, userId);
    if (!deleted) {
      throw new NotFoundException('Lista não encontrada');
    }

    return { message: 'Lista excluída com sucesso' };
  }

  async addItem(userId: string, listId: string, dto: AddListItemDto) {
    const listExists = await this.listsRepository.listExistsForUser(
      listId,
      userId,
    );
    if (!listExists) {
      throw new NotFoundException('Lista não encontrada');
    }

    const productExists = await this.listsRepository.productExists(
      dto.productId,
    );
    if (!productExists) {
      throw new NotFoundException('Produto não encontrado');
    }

    const alreadyInList = await this.listsRepository.hasItem(
      listId,
      dto.productId,
    );
    if (alreadyInList) {
      throw new ConflictException('Produto já adicionado a esta lista');
    }

    await this.listsRepository.addItem(
      listId,
      dto.productId,
      dto.quantity ?? 1,
      dto.note,
    );

    const list = await this.getListById(userId, listId);
    return {
      message: 'Produto adicionado à lista com sucesso',
      list,
    };
  }

  async updateItem(
    userId: string,
    listId: string,
    productId: string,
    dto: UpdateListItemDto,
  ) {
    if (dto.quantity === undefined && dto.note === undefined) {
      throw new BadRequestException('Informe quantidade ou nota para atualizar');
    }

    const listExists = await this.listsRepository.listExistsForUser(
      listId,
      userId,
    );
    if (!listExists) {
      throw new NotFoundException('Lista não encontrada');
    }

    const updated = await this.listsRepository.updateItem(listId, productId, {
      quantity: dto.quantity,
      note: dto.note,
    });
    if (!updated) {
      throw new NotFoundException('Produto não encontrado nesta lista');
    }

    const list = await this.getListById(userId, listId);
    return {
      message: 'Item da lista atualizado com sucesso',
      list,
    };
  }

  async removeItem(userId: string, listId: string, productId: string) {
    const listExists = await this.listsRepository.listExistsForUser(
      listId,
      userId,
    );
    if (!listExists) {
      throw new NotFoundException('Lista não encontrada');
    }

    const deleted = await this.listsRepository.removeItem(listId, productId);
    if (!deleted) {
      throw new NotFoundException('Produto não encontrado nesta lista');
    }

    return this.getListById(userId, listId);
  }

  async addListToCart(userId: string, listId: string) {
    const listExists = await this.listsRepository.listExistsForUser(
      listId,
      userId,
    );
    if (!listExists) {
      throw new NotFoundException('Lista não encontrada');
    }

    const outcome = await this.listsRepository.addListItemsToCart(
      userId,
      listId,
    );
    if (outcome.status === 'empty') {
      throw new BadRequestException('Esta lista não possui produtos');
    }
    if (outcome.status === 'product_not_found') {
      throw new NotFoundException('Um dos produtos da lista não existe mais');
    }
    if (outcome.status === 'insufficient_stock') {
      throw new BadRequestException(
        outcome.availableStock === 0
          ? `O produto "${outcome.title}" está sem estoque disponível`
          : `Estoque insuficiente para "${outcome.title}". Disponível: ${outcome.availableStock} unidade(s)`,
      );
    }

    const cart = await this.usersService.getCart(userId);
    return {
      message: 'Itens da lista adicionados ao carrinho com sucesso',
      cart,
    };
  }
}
