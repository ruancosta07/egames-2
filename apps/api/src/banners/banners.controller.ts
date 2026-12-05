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
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../common/guards/admin.guard.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { UploadedFile } from '../common/types/auth.types.js';
import { BannersService } from './banners.service.js';
import { CreateBannerDto } from './dto/create-banner.dto.js';
import { ReorderBannersDto } from './dto/reorder-banners.dto.js';
import { UpdateBannerDto } from './dto/update-banner.dto.js';

@ApiTags('Banners')
@Controller('banners')
export class BannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Get()
  listPublic(@Query('slot') slot?: string) {
    return this.bannersService.listPublic(slot);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, AdminGuard)
  @Get('admin')
  listAdmin() {
    return this.bannersService.listAdmin();
  }

  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @UseGuards(AuthGuard, AdminGuard)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'image', maxCount: 1 },
      { name: 'mobileImage', maxCount: 1 },
    ]),
  )
  @Post()
  create(
    @Body() dto: CreateBannerDto,
    @UploadedFiles()
    files?: { image?: UploadedFile[]; mobileImage?: UploadedFile[] },
  ) {
    return this.bannersService.create(dto, files);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, AdminGuard)
  @Patch('reorder')
  reorder(@Body() dto: ReorderBannersDto) {
    return this.bannersService.reorder(dto);
  }

  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @UseGuards(AuthGuard, AdminGuard)
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'image', maxCount: 1 },
      { name: 'mobileImage', maxCount: 1 },
    ]),
  )
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBannerDto,
    @UploadedFiles()
    files?: { image?: UploadedFile[]; mobileImage?: UploadedFile[] },
  ) {
    return this.bannersService.update(id, dto, files);
  }

  @ApiBearerAuth()
  @UseGuards(AuthGuard, AdminGuard)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.bannersService.remove(id);
  }
}
