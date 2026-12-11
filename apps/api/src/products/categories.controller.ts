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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import { CategoriesService } from './categories.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { ListCategoriesQueryDto } from './dto/list-categories-query.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @ApiOperation({ summary: 'Lista categorias e marcas ativas' })
  @ApiQuery({ name: 'type', required: false, enum: ['department', 'brand'] })
  @Get()
  listPublic(@Query() query: ListCategoriesQueryDto) {
    return this.categoriesService.listPublic(query.type);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lista todas as categorias (admin)' })
  @ApiQuery({ name: 'type', required: false, enum: ['department', 'brand'] })
  @UseGuards(AuthGuard, AdminGuard)
  @Get('admin')
  listAdmin(@Query() query: ListCategoriesQueryDto) {
    return this.categoriesService.listAdmin(query.type);
  }

  @ApiOperation({ summary: 'Obtém categoria por slug' })
  @Get(':slug')
  findBySlug(@Param('slug') slug: string) {
    return this.categoriesService.findBySlug(slug);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cria categoria ou marca (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Post()
  create(@Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(dto);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Atualiza categoria ou marca (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(id, dto);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove categoria ou marca (admin)' })
  @UseGuards(AuthGuard, AdminGuard)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoriesService.remove(id);
  }
}
