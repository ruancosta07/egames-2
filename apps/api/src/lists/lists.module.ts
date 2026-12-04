import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { ListsController } from './lists.controller.js';
import { ListsRepository } from './lists.repository.js';
import { ListsService } from './lists.service.js';

@Module({
  imports: [UsersModule],
  controllers: [ListsController],
  providers: [ListsRepository, ListsService],
  exports: [ListsService, ListsRepository],
})
export class ListsModule {}
