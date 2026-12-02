import {
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../types/auth.types.js';
import { AuthGuard } from './auth.guard.js';

@Injectable()
export class AdminGuard extends AuthGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      await super.canActivate(context);
    }

    if (request.user?.role !== 'admin') {
      throw new ForbiddenException(
        'Usuário não tem permissão para realizar essa ação',
      );
    }

    return true;
  }
}
