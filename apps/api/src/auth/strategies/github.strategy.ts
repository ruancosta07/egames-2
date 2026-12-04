import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { type Profile, Strategy } from 'passport-github2';
import type { JwtUserPayload } from '../../common/types/auth.types.js';
import { AuthService } from '../auth.service.js';

type GithubVerifyCallback = (
  error: Error | null,
  user?: JwtUserPayload | false,
) => void;

@Injectable()
export class GithubStrategy extends PassportStrategy(Strategy, 'github') {
  constructor(private readonly authService: AuthService) {
    super({
      clientID: process.env.GITHUB_CLIENT_ID || 'not-configured',
      clientSecret: process.env.GITHUB_CLIENT_SECRET || 'not-configured',
      callbackURL:
        process.env.GITHUB_CALLBACK_URL ||
        'http://localhost:3000/auth/github/callback',
      scope: ['user:email'],
    });
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: GithubVerifyCallback,
  ): Promise<void> {
    try {
      const primaryEmail = profile.emails?.[0] as
        | { value?: string; verified?: boolean }
        | undefined;
      const email = primaryEmail?.value;
      if (!email || primaryEmail?.verified === false) {
        done(
          new UnauthorizedException(
            'A conta GitHub não retornou um email verificado',
          ),
          false,
        );
        return;
      }

      const name =
        profile.displayName || profile.username || email.split('@')[0];

      const user = await this.authService.validateOAuthUser({
        provider: 'github',
        providerAccountId: profile.id,
        email,
        name,
        avatarUrl: profile.photos?.[0]?.value ?? null,
      });

      done(null, user);
    } catch (error) {
      done(error as Error, false);
    }
  }
}
