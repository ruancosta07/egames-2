import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { PassportStrategy } from '@nestjs/passport';
import { eq } from 'drizzle-orm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { JwtUserPayload } from '../../common/types/auth.types.js';
import { type Database, users } from '../../database/schema.js';
import { getJwtSecret } from '../auth.constants.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(@InjectDrizzle() private readonly db: Database) {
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

    const [foundUser] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
      })
      .from(users)
      .where(payload.id ? eq(users.id, payload.id) : eq(users.email, payload.email))
      .limit(1);

    if (!foundUser) {
      throw new UnauthorizedException('Usuário não encontrado');
    }

    return foundUser;
  }
}
