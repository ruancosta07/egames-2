import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { JwtUserPayload } from '../../common/types/auth.types.js';
import { getJwtSecret } from '../auth.constants.js';
import { AuthRepository } from '../auth.repository.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly authRepository: AuthRepository) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKeyProvider: (_req, _rawJwtToken, done) => {
        done(null, getJwtSecret());
      },
    });
  }

  async validate(payload: JwtUserPayload): Promise<JwtUserPayload> {
    if (!payload?.id && !payload?.email) {
      throw new UnauthorizedException('Token inválido');
    }

    const foundUser = await this.authRepository.findJwtUser(
      payload.id,
      payload.email,
    );

    if (!foundUser) {
      throw new UnauthorizedException('Usuário não encontrado');
    }

    return foundUser;
  }
}
