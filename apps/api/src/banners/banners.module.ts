import { Module } from '@nestjs/common';
import { BannersController } from './banners.controller.js';
import { BannersRepository } from './banners.repository.js';
import { BannersService } from './banners.service.js';

@Module({
  controllers: [BannersController],
  providers: [BannersRepository, BannersService],
  exports: [BannersService],
})
export class BannersModule {}
