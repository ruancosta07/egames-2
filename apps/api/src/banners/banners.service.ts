import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StorageService } from '../common/services/storage.service.js';
import type { UploadedFile } from '../common/types/auth.types.js';
import { BannersRepository } from './banners.repository.js';
import type { CreateBannerDto } from './dto/create-banner.dto.js';
import type { ReorderBannersDto } from './dto/reorder-banners.dto.js';
import type { UpdateBannerDto } from './dto/update-banner.dto.js';

@Injectable()
export class BannersService {
  constructor(
    private readonly bannersRepository: BannersRepository,
    private readonly storageService: StorageService,
  ) {}

  async listPublic(slot?: string) {
    return this.bannersRepository.findActive(slot);
  }

  async listAdmin() {
    return this.bannersRepository.findAllAdmin();
  }

  async create(
    dto: CreateBannerDto,
    files?: { image?: UploadedFile[]; mobileImage?: UploadedFile[] },
  ) {
    let imageUrl = dto.imageUrl;
    if (files?.image?.[0]) {
      imageUrl = await this.storageService.uploadBannerImage(files.image[0]);
    }

    if (!imageUrl) {
      throw new BadRequestException(
        'É necessário informar imageUrl ou enviar o arquivo image',
      );
    }

    let mobileImageUrl = dto.mobileImageUrl;
    if (files?.mobileImage?.[0]) {
      mobileImageUrl = await this.storageService.uploadBannerImage(
        files.mobileImage[0],
      );
    }

    return this.bannersRepository.create({
      title: dto.title,
      subtitle: dto.subtitle ?? null,
      imageUrl,
      mobileImageUrl: mobileImageUrl ?? null,
      linkUrl: dto.linkUrl ?? null,
      slot: dto.slot ?? 'home_hero',
      displayOrder: dto.displayOrder ?? 0,
      isActive: dto.isActive ?? true,
      startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
    });
  }

  async update(
    id: string,
    dto: UpdateBannerDto,
    files?: { image?: UploadedFile[]; mobileImage?: UploadedFile[] },
  ) {
    const existing = await this.bannersRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Banner não encontrado');
    }

    let imageUrl = dto.imageUrl;
    if (files?.image?.[0]) {
      imageUrl = await this.storageService.uploadBannerImage(files.image[0]);
    }

    let mobileImageUrl = dto.mobileImageUrl;
    if (files?.mobileImage?.[0]) {
      mobileImageUrl = await this.storageService.uploadBannerImage(
        files.mobileImage[0],
      );
    }

    return this.bannersRepository.update(id, {
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.subtitle !== undefined ? { subtitle: dto.subtitle } : {}),
      ...(imageUrl !== undefined ? { imageUrl } : {}),
      ...(mobileImageUrl !== undefined ? { mobileImageUrl } : {}),
      ...(dto.linkUrl !== undefined ? { linkUrl: dto.linkUrl } : {}),
      ...(dto.slot !== undefined ? { slot: dto.slot } : {}),
      ...(dto.displayOrder !== undefined
        ? { displayOrder: dto.displayOrder }
        : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      ...(dto.startsAt !== undefined
        ? { startsAt: dto.startsAt ? new Date(dto.startsAt) : null }
        : {}),
      ...(dto.endsAt !== undefined
        ? { endsAt: dto.endsAt ? new Date(dto.endsAt) : null }
        : {}),
    });
  }

  async reorder(dto: ReorderBannersDto) {
    await this.bannersRepository.reorder(dto.items);
    return { message: 'Ordem dos banners atualizada com sucesso' };
  }

  async remove(id: string) {
    const deleted = await this.bannersRepository.delete(id);
    if (!deleted) {
      throw new NotFoundException('Banner não encontrado');
    }

    await Promise.allSettled([
      this.storageService.deleteImageByUrl(deleted.imageUrl),
      deleted.mobileImageUrl
        ? this.storageService.deleteImageByUrl(deleted.mobileImageUrl)
        : Promise.resolve(),
    ]);

    return { message: 'Banner removido com sucesso' };
  }
}
