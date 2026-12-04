import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import {
  AddListItemDto,
  CreateListDto,
  UpdateListDto,
  UpdateListItemDto,
} from './dto/lists.dto.js';
import { ListsService } from './lists.service.js';

@ApiTags('Lists')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('lists')
export class ListsController {
  constructor(private readonly listsService: ListsService) {}

  @ApiOperation({
    summary: 'Lista todas as listas personalizadas do usuário com seus itens',
  })
  @Get()
  getUserLists(@CurrentUser() user: JwtUserPayload) {
    return this.listsService.getUserLists(user.id);
  }

  @ApiOperation({ summary: 'Retorna uma lista personalizada pelo ID' })
  @Get(':listId')
  getListById(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
  ) {
    return this.listsService.getListById(user.id, listId);
  }

  @ApiOperation({
    summary: 'Cria uma nova lista personalizada (ex.: Lista de PC, Desktop)',
  })
  @Post()
  createList(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: CreateListDto,
  ) {
    return this.listsService.createList(user.id, dto);
  }

  @ApiOperation({ summary: 'Atualiza nome ou descrição de uma lista' })
  @Patch(':listId')
  updateList(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() dto: UpdateListDto,
  ) {
    return this.listsService.updateList(user.id, listId, dto);
  }

  @ApiOperation({ summary: 'Exclui uma lista personalizada' })
  @Delete(':listId')
  deleteList(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
  ) {
    return this.listsService.deleteList(user.id, listId);
  }

  @ApiOperation({ summary: 'Adiciona um produto à lista personalizada' })
  @Post(':listId/items')
  @HttpCode(HttpStatus.OK)
  addItem(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Body() dto: AddListItemDto,
  ) {
    return this.listsService.addItem(user.id, listId, dto);
  }

  @ApiOperation({ summary: 'Atualiza quantidade ou nota de um item na lista' })
  @Patch(':listId/items/:productId')
  updateItem(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateListItemDto,
  ) {
    return this.listsService.updateItem(user.id, listId, productId, dto);
  }

  @ApiOperation({ summary: 'Remove um produto da lista personalizada' })
  @Delete(':listId/items/:productId')
  removeItem(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.listsService.removeItem(user.id, listId, productId);
  }

  @ApiOperation({
    summary: 'Adiciona os produtos da lista ao carrinho do usuário',
  })
  @Post(':listId/add-to-cart')
  @HttpCode(HttpStatus.OK)
  addListToCart(
    @CurrentUser() user: JwtUserPayload,
    @Param('listId', ParseUUIDPipe) listId: string,
  ) {
    return this.listsService.addListToCart(user.id, listId);
  }
}
