import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import {
  type Profile,
  Strategy,
  type VerifyCallback,
} from 'passport-google-oauth20';
import { AuthService } from '../auth.service.js';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(private readonly authService: AuthService) {
    super({
      clientID: process.env.GOOGLE_CLIENT_ID || 'not-configured',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'not-configured',
      callbackURL:
        process.env.GOOGLE_CALLBACK_URL ||
        'http://localhost:3000/auth/google/callback',
      scope: ['email', 'profile'],
    });
  }

  async validate(
    _accessToken: string,
    _refreshToken: string,
    profile: Profile,
    done: VerifyCallback,
  ): Promise<void> {
    try {
      const primaryEmail = profile.emails?.[0];
      const email = primaryEmail?.value;
      const isEmailVerified =
        primaryEmail?.verified !== false &&
        profile._json?.email_verified !== false;

      if (!email || !isEmailVerified) {
        done(
          new UnauthorizedException(
            'A conta Google não retornou um email verificado',
          ),
          false,
        );
        return;
      }

      const name =
        profile.displayName ||
        [profile.name?.givenName, profile.name?.familyName]
          .filter(Boolean)
          .join(' ') ||
        email.split('@')[0];

      const user = await this.authService.validateOAuthUser({
        provider: 'google',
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
