import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard as PassportAuthGuard } from '@nestjs/passport';
import type { JwtUserPayload } from '../types/auth.types.js';

@Injectable()
export class AuthGuard extends PassportAuthGuard('jwt') {
  override handleRequest<TUser = JwtUserPayload>(
    err: unknown,
    user: TUser | false,
    info: unknown,
  ): TUser {
    if (err) {
      throw err;
    }

    if (!user) {
      const message =
        info instanceof Error && info.message === 'No auth token'
          ? 'Token não encontrado'
          : 'Token inválido';
      throw new UnauthorizedException(message);
    }

    return user;
  }
}
