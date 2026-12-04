import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '../users/users.module.js';
import { getJwtSecret } from './auth.constants.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { GithubOAuthGuard } from './guards/github-oauth.guard.js';
import { GoogleOAuthGuard } from './guards/google-oauth.guard.js';
import { OAuthSecurityService } from './oauth-security.service.js';
import { GithubStrategy } from './strategies/github.strategy.js';
import { GoogleStrategy } from './strategies/google.strategy.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';

@Module({
  imports: [
    UsersModule,
    PassportModule.register({ defaultStrategy: 'jwt', session: false }),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        secret: getJwtSecret(),
        signOptions: { expiresIn: '100d' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthRepository,
    AuthService,
    OAuthSecurityService,
    JwtStrategy,
    GoogleStrategy,
    GithubStrategy,
    GoogleOAuthGuard,
    GithubOAuthGuard,
  ],
  exports: [PassportModule, JwtModule, AuthService],
})
export class AuthModule {}
