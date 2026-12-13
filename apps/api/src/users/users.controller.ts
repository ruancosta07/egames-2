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
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import {
  AddToCartDto,
  CreateUserAddressDto,
  DeleteAccountDto,
  PasswordDto,
  ProductRefDto,
  UpdateAccountDto,
  UpdateCartItemDto,
  UpdateUserAddressDto,
} from './dto/users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @ApiOperation({ summary: 'Retorna total de usuários cadastrados (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Get('count')
  getUserCount() {
    return this.usersService.getUserCount();
  }

  @ApiOperation({
    summary: 'Retorna perfil, endereço, carrinho, favoritos e pedidos da conta',
  })
  @UseGuards(AuthGuard)
  @Get('me')
  getAccount(@CurrentUser() user: JwtUserPayload) {
    return this.usersService.getAccount(user.id);
  }

  @ApiOperation({ summary: 'Atualiza dados da conta, preferências e endereço' })
  @UseGuards(AuthGuard)
  @Patch('me')
  updateAccount(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.usersService.updateAccount(user.id, dto);
  }

  @ApiOperation({ summary: 'Lista todos os endereços salvos do usuário' })
  @UseGuards(AuthGuard)
  @Get('me/addresses')
  getAddresses(@CurrentUser() user: JwtUserPayload) {
    return this.usersService.getAddresses(user.id);
  }

  @ApiOperation({ summary: 'Adiciona um novo endereço salvo' })
  @UseGuards(AuthGuard)
  @Post('me/addresses')
  createAddress(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: CreateUserAddressDto,
  ) {
    return this.usersService.createAddress(user.id, dto);
  }

  @ApiOperation({ summary: 'Atualiza um endereço salvo' })
  @UseGuards(AuthGuard)
  @Patch('me/addresses/:id')
  updateAddress(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserAddressDto,
  ) {
    return this.usersService.updateAddress(user.id, id, dto);
  }

  @ApiOperation({ summary: 'Define um endereço salvo como principal' })
  @UseGuards(AuthGuard)
  @Patch('me/addresses/:id/default')
  setDefaultAddress(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.setDefaultAddress(user.id, id);
  }

  @ApiOperation({ summary: 'Remove um endereço salvo' })
  @UseGuards(AuthGuard)
  @Delete('me/addresses/:id')
  deleteAddress(
    @CurrentUser() user: JwtUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.deleteAddress(user.id, id);
  }

  @ApiOperation({ summary: 'Confirma a senha atual do usuário' })
  @UseGuards(AuthGuard)
  @Post('me/confirm-password')
  @HttpCode(HttpStatus.OK)
  confirmPassword(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: PasswordDto,
  ) {
    return this.usersService.confirmPassword(user.id, dto.password);
  }

  @ApiOperation({ summary: 'Altera ou define a senha do usuário' })
  @UseGuards(AuthGuard)
  @Post('me/change-password')
  @HttpCode(HttpStatus.OK)
  changePassword(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: PasswordDto,
  ) {
    return this.usersService.changePassword(user.id, dto.password);
  }

  @ApiOperation({ summary: 'Exclui a conta do usuário autenticado' })
  @UseGuards(AuthGuard)
  @Delete('me')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteAccount(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: DeleteAccountDto,
  ) {
    return this.usersService.deleteAccount(user.id, dto);
  }

  @ApiOperation({ summary: 'Lista os itens do carrinho' })
  @UseGuards(AuthGuard)
  @Get('me/cart')
  getCart(@CurrentUser() user: JwtUserPayload) {
    return this.usersService.getCart(user.id);
  }

  @ApiOperation({
    summary:
      'Adiciona um produto ao carrinho de forma transacional validando estoque disponível',
  })
  @UseGuards(AuthGuard)
  @Post('me/cart')
  @HttpCode(HttpStatus.OK)
  addToCart(@CurrentUser() user: JwtUserPayload, @Body() dto: AddToCartDto) {
    return this.usersService.addToCart(user.id, dto.productId, dto.quantity);
  }

  @ApiOperation({
    summary:
      'Atualiza a quantidade de um item no carrinho de forma transacional validando estoque',
  })
  @UseGuards(AuthGuard)
  @Patch('me/cart')
  updateCartItem(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.usersService.updateCartItem(user.id, dto);
  }

  @ApiOperation({ summary: 'Remove um produto do carrinho' })
  @UseGuards(AuthGuard)
  @Delete('me/cart/:productId')
  removeFromCart(
    @CurrentUser() user: JwtUserPayload,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.usersService.removeFromCart(user.id, productId);
  }

  @ApiOperation({ summary: 'Lista os produtos favoritos' })
  @UseGuards(AuthGuard)
  @Get('me/favorites')
  getFavorites(@CurrentUser() user: JwtUserPayload) {
    return this.usersService.getFavorites(user.id);
  }

  @ApiOperation({ summary: 'Adiciona um produto aos favoritos' })
  @UseGuards(AuthGuard)
  @Post('me/favorites')
  @HttpCode(HttpStatus.OK)
  addToFavorites(
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: ProductRefDto,
  ) {
    return this.usersService.addToFavorites(user.id, dto.productId);
  }

  @ApiOperation({ summary: 'Remove um produto dos favoritos' })
  @UseGuards(AuthGuard)
  @Delete('me/favorites/:productId')
  removeFromFavorites(
    @CurrentUser() user: JwtUserPayload,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.usersService.removeFromFavorites(user.id, productId);
  }

  @ApiOperation({
    summary:
      'Move um produto dos favoritos para o carrinho validando estoque em transação',
  })
  @UseGuards(AuthGuard)
  @Post('me/favorites/:productId/move-to-cart')
  @HttpCode(HttpStatus.OK)
  moveFavoriteToCart(
    @CurrentUser() user: JwtUserPayload,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.usersService.moveFavoriteToCart(user.id, productId);
  }
}
