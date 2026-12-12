import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-node/multer/index.js';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type {
  JwtUserPayload,
  UploadedFile,
} from '../common/types/auth.types.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreateProductDto } from './dto/create-product.dto.js';
import { ListProductsQueryDto } from './dto/list-products-query.dto.js';
import { UpdateProductDto } from './dto/update-product.dto.js';
import { ProductsService } from './products.service.js';

@ApiTags('Products')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @ApiOperation({
    summary: 'Lista produtos com paginação, filtros e ordenação',
  })
  @Get()
  findAll(@Query() query: ListProductsQueryDto) {
    return this.productsService.findAll(query);
  }

  @ApiOperation({ summary: 'Busca produtos por termo' })
  @Get('search')
  search(@Query('search') searchTerm: string) {
    return this.productsService.search(searchTerm);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lista vendas finalizadas (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Get('sales')
  getSales() {
    return this.productsService.getFinishedSales();
  }

  @ApiOperation({ summary: 'Obtém detalhes de um produto por ID e slug' })
  @Get(':id/:slug')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('slug') slug: string,
  ) {
    return this.productsService.findOneByIdAndSlug(id, slug);
  }

  @ApiOperation({ summary: 'Incrementa contador de visualizações do produto' })
  @Post(':id/:slug/views')
  incrementViews(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('slug') slug: string,
  ) {
    return this.productsService.incrementViews(id, slug);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cria um novo produto (admin)' })
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseGuards(AuthGuard, AdminGuard)
  @UseInterceptors(FilesInterceptor('image'))
  @Post()
  create(
    @Body() dto: CreateProductDto,
    @UploadedFiles() files?: UploadedFile[],
  ) {
    return this.productsService.create(dto, files);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Faz upload de imagens para o Supabase Storage (admin)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        image: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
      },
    },
  })
  @UseGuards(AuthGuard, AdminGuard)
  @UseInterceptors(FilesInterceptor('image'))
  @Post('images')
  uploadImages(@UploadedFiles() files: UploadedFile[]) {
    return this.productsService.uploadImages(files);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Atualiza um produto existente (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.productsService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove um produto (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.remove(id);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Adiciona avaliação/comentário a um produto' })
  @UseGuards(AuthGuard)
  @Post(':id/comments')
  addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtUserPayload,
    @Body() dto: CreateCommentDto,
  ) {
    return this.productsService.addComment(id, user, dto);
  }
}
