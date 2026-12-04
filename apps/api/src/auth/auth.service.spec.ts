import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { JwtService } from '@nestjs/jwt';
import { NodeAdapter } from '@nestjs/platform-node';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { AppModule } from '../app.module.js';
import { MailService } from '../common/services/mail.service.js';
import { RedisService } from '../common/services/redis.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { OAuthSecurityService } from './oauth-security.service.js';

describe('AuthService', () => {
  let service: AuthService;
  let redisService: RedisService;
  let oauthSecurityService: OAuthSecurityService;
  let authRepositoryMock: Record<string, ReturnType<typeof vi.fn>>;
  let mailServiceMock: {
    sendPasswordResetCode: ReturnType<typeof vi.fn>;
    sendWelcomeEmail: ReturnType<typeof vi.fn>;
    sendMagicLinkEmail: ReturnType<typeof vi.fn>;
  };
  let usersServiceMock: {
    getCart: ReturnType<typeof vi.fn>;
    getFavorites: ReturnType<typeof vi.fn>;
    getAccount: ReturnType<typeof vi.fn>;
  };
  let jwtServiceMock: {
    signAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    authRepositoryMock = {
      findJwtUser: vi.fn(),
      findUserIdByEmail: vi.fn(),
      findLoginUserByEmail: vi.fn(),
      createUserWithCartAndFavorites: vi.fn(),
      findUserForMagicLinkByEmail: vi.fn(),
      findUserForMagicLinkById: vi.fn(),
      markEmailVerified: vi.fn().mockResolvedValue(undefined),
      findOAuthLinkedUser: vi.fn(),
      updateAvatarUrl: vi.fn(),
      linkOrCreateOAuthUser: vi.fn(),
      findSessionUserById: vi.fn(),
      findForgotPasswordUserByEmail: vi.fn(),
      saveLoginResetCode: vi.fn(),
      findResetCodeUserByEmail: vi.fn(),
      updatePasswordAndClearResetCode: vi.fn().mockResolvedValue(undefined),
    };
    mailServiceMock = {
      sendPasswordResetCode: vi.fn().mockResolvedValue(undefined),
      sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
      sendMagicLinkEmail: vi.fn().mockResolvedValue(undefined),
    };
    usersServiceMock = {
      getCart: vi.fn().mockResolvedValue([]),
      getFavorites: vi.fn().mockResolvedValue([]),
      getAccount: vi.fn(),
    };
    jwtServiceMock = {
      signAsync: vi.fn().mockResolvedValue('signed-jwt-token'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        RedisService,
        OAuthSecurityService,
        { provide: AuthRepository, useValue: authRepositoryMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: MailService, useValue: mailServiceMock },
        { provide: JwtService, useValue: jwtServiceMock },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    redisService = module.get<RedisService>(RedisService);
    oauthSecurityService =
      module.get<OAuthSecurityService>(OAuthSecurityService);
  });

  afterEach(async () => {
    await redisService.onModuleDestroy();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates unverified user with cart & favorites and sends first-access magic link + code', async () => {
    authRepositoryMock.findUserIdByEmail.mockResolvedValue(null);
    authRepositoryMock.createUserWithCartAndFavorites.mockResolvedValue({
      id: 'user-reg-1',
      name: 'Ruan',
      email: 'ruan@example.com',
      role: 'client',
      emailVerified: false,
    });

    const result = await service.register({
      name: 'Ruan',
      email: 'Ruan@Example.com',
      password: 'Password123',
    });

    expect(
      authRepositoryMock.createUserWithCartAndFavorites,
    ).toHaveBeenCalledWith({
      name: 'Ruan',
      email: 'ruan@example.com',
      password: expect.any(String),
      role: 'client',
    });
    expect(mailServiceMock.sendMagicLinkEmail).toHaveBeenCalledWith(
      'ruan@example.com',
      {
        code: expect.stringMatching(/^\d{6}$/),
        magicLinkUrl: expect.stringContaining('/auth/magic-link/verify?token='),
        name: 'Ruan',
        purpose: 'verify-account',
        expiresInMinutes: 15,
      },
    );
    expect(result).toEqual({
      message:
        'Usuário criado com sucesso. Enviamos um magic link e código de 6 dígitos para validar sua conta.',
      requiresVerification: true,
      user: {
        id: 'user-reg-1',
        name: 'Ruan',
        email: 'ruan@example.com',
        role: 'client',
        emailVerified: false,
      },
    });
  });

  it('supports passwordless registration and first-access validation via magic link token or 6-digit code', async () => {
    authRepositoryMock.findUserIdByEmail.mockResolvedValue(null);
    authRepositoryMock.createUserWithCartAndFavorites.mockResolvedValue({
      id: 'user-pwless-1',
      name: 'Gamer',
      email: 'gamer@example.com',
      role: 'client',
      emailVerified: false,
    });

    await service.register({
      name: 'Gamer',
      email: 'gamer@example.com',
    });

    expect(
      authRepositoryMock.createUserWithCartAndFavorites,
    ).toHaveBeenCalledWith({
      name: 'Gamer',
      email: 'gamer@example.com',
      password: null,
      role: 'client',
    });

    const [, mailOptions] = mailServiceMock.sendMagicLinkEmail.mock.calls[0] as [
      string,
      { code: string; magicLinkUrl: string },
    ];
    const token = new URL(mailOptions.magicLinkUrl).searchParams.get('token')!;

    authRepositoryMock.findUserForMagicLinkById.mockResolvedValue({
      id: 'user-pwless-1',
      name: 'Gamer',
      email: 'gamer@example.com',
      role: 'client',
      twoStepsAuth: false,
      emailVerified: false,
    });

    const verifiedSession = await service.verifyMagicLinkOrCode({ token });
    expect(authRepositoryMock.markEmailVerified).toHaveBeenCalledWith(
      'user-pwless-1',
    );
    expect(mailServiceMock.sendWelcomeEmail).toHaveBeenCalledWith(
      'gamer@example.com',
      'Gamer',
    );
    expect(verifiedSession.token).toBe('signed-jwt-token');
    expect(verifiedSession.message).toBe(
      'Conta validada e login realizado com sucesso',
    );

    // Replaying the same magic link token must fail (single-use GETDEL)
    await expect(service.verifyMagicLinkOrCode({ token })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('supports passwordless login via magic-link 6-digit code and revokes code after 5 wrong tries', async () => {
    authRepositoryMock.findUserForMagicLinkByEmail.mockResolvedValue({
      id: 'user-ml-1',
      name: 'Ruan',
      email: 'ruan@example.com',
      role: 'client',
      twoStepsAuth: false,
      emailVerified: true,
    });
    authRepositoryMock.findUserForMagicLinkById.mockResolvedValue({
      id: 'user-ml-1',
      name: 'Ruan',
      email: 'ruan@example.com',
      role: 'client',
      twoStepsAuth: false,
      emailVerified: true,
    });

    await service.requestMagicLinkLogin('ruan@example.com');
    const [, mailOptions] = mailServiceMock.sendMagicLinkEmail.mock.calls[0] as [
      string,
      { code: string; purpose: string },
    ];
    expect(mailOptions.purpose).toBe('passwordless-login');

    // Wrong code attempt fails cleanly before verifying with correct code
    const wrongCode = mailOptions.code === '000000' ? '111111' : '000000';
    await expect(
      service.verifyMagicLinkOrCode({
        email: 'ruan@example.com',
        code: wrongCode,
      }),
    ).rejects.toThrow(BadRequestException);

    const session = await service.verifyMagicLinkOrCode({
      email: 'ruan@example.com',
      code: mailOptions.code,
    });
    expect(session.token).toBe('signed-jwt-token');
    expect(session.message).toBe('Login via magic link realizado com sucesso');

    // Request another code and exhaust 5 bad attempts -> invalidates code
    await service.requestMagicLinkLogin('ruan@example.com');
    const [, secondMail] = mailServiceMock.sendMagicLinkEmail.mock.calls[1] as [
      string,
      { code: string },
    ];
    const invalidCode = secondMail.code === '999999' ? '888888' : '999999';

    for (let i = 0; i < 4; i++) {
      await expect(
        service.verifyMagicLinkOrCode({
          email: 'ruan@example.com',
          code: invalidCode,
        }),
      ).rejects.toThrow(BadRequestException);
    }
    await expect(
      service.verifyMagicLinkOrCode({
        email: 'ruan@example.com',
        code: invalidCode,
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects password login when account email is not yet verified', async () => {
    const hashedPassword = await bcrypt.hash('senha1234', 4);
    authRepositoryMock.findLoginUserByEmail.mockResolvedValue({
      id: 'user-unverified',
      email: 'unverified@example.com',
      name: 'Unverified',
      password: hashedPassword,
      role: 'client',
      twoStepsAuth: false,
      emailVerified: false,
    });

    await expect(
      service.login({
        email: 'unverified@example.com',
        password: 'senha1234',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('locks account for 5m after 3 wrong passwords and escalates to 15m on subsequent wrong attempt', async () => {
    const hashedPassword = await bcrypt.hash('correctPass123', 4);
    authRepositoryMock.findLoginUserByEmail.mockResolvedValue({
      id: 'user-lock',
      email: 'locked@example.com',
      name: 'Locked',
      password: hashedPassword,
      role: 'client',
      twoStepsAuth: false,
      emailVerified: true,
    });

    // Wrong attempts 1 & 2 -> 401
    for (const expectedRemaining of [2, 1]) {
      try {
        await service.login({
          email: 'locked@example.com',
          password: 'wrong',
        });
        expect.unreachable('should throw UnauthorizedException');
      } catch (err) {
        expect(err).toBeInstanceOf(UnauthorizedException);
        const response = (err as UnauthorizedException).getResponse() as {
          remainingAttempts: number;
        };
        expect(response.remainingAttempts).toBe(expectedRemaining);
      }
    }

    // Wrong attempt 3 -> 5 minute (300s) lockout
    try {
      await service.login({
        email: 'locked@example.com',
        password: 'wrong',
      });
      expect.unreachable('should throw 429 on 3rd failed attempt');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      const response = (err as HttpException).getResponse() as {
        retryAfterSeconds: number;
        lockoutTier: number;
      };
      expect(response.retryAfterSeconds).toBe(300);
      expect(response.lockoutTier).toBe(1);
    }

    // Attempting during active lockout -> blocked with 429 immediately
    await expect(
      service.login({
        email: 'locked@example.com',
        password: 'correctPass123',
      }),
    ).rejects.toThrow(HttpException);

    // Simulate 5-minute lock expiring; user tries wrong password again -> escalates to 15m (900s)
    await redisService.del('auth:pwd:lock:locked@example.com');
    try {
      await service.login({
        email: 'locked@example.com',
        password: 'wrong-again',
      });
      expect.unreachable('should escalate to 15m lockout');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      const response = (err as HttpException).getResponse() as {
        retryAfterSeconds: number;
        lockoutTier: number;
      };
      expect(response.retryAfterSeconds).toBe(900);
      expect(response.lockoutTier).toBe(2);
    }

    // After resetting password, lockout clears and valid login succeeds
    authRepositoryMock.findResetCodeUserByEmail.mockResolvedValue({
      id: 'user-lock',
      loginToken: '123456',
      loginTokenExpiresAt: new Date(Date.now() + 60_000),
    });
    await service.resetPassword({
      email: 'locked@example.com',
      code: '123456',
      password: 'correctPass123',
    });

    const okSession = await service.login({
      email: 'locked@example.com',
      password: 'correctPass123',
    });
    expect(okSession.token).toBe('signed-jwt-token');
  });

  it('should log in with email and password via JwtService when email is verified', async () => {
    const hashedPassword = await bcrypt.hash('senha1234', 4);
    authRepositoryMock.findLoginUserByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      password: hashedPassword,
      role: 'client',
      twoStepsAuth: false,
      emailVerified: true,
    });

    const result = await service.login({
      email: 'ruan@example.com',
      password: 'senha1234',
    });

    expect(jwtServiceMock.signAsync).toHaveBeenCalledWith({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      role: 'client',
    });
    expect(result).toEqual({
      token: 'signed-jwt-token',
      message: 'Usuário logado com sucesso',
      user: {
        id: 'user-1',
        email: 'ruan@example.com',
        name: 'Ruan',
        role: 'client',
      },
      cart: [],
      favorites: [],
      preferences: { twoStepsAuth: false },
    });
  });

  it('should reject password login for OAuth-only user without password', async () => {
    authRepositoryMock.findLoginUserByEmail.mockResolvedValue({
      id: 'user-oauth',
      email: 'oauth@example.com',
      name: 'OAuth User',
      password: null,
      role: 'client',
      twoStepsAuth: false,
      emailVerified: true,
    });

    await expect(
      service.login({ email: 'oauth@example.com', password: 'any-password' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should reuse an already linked OAuth account and backfill avatarUrl', async () => {
    authRepositoryMock.findOAuthLinkedUser.mockResolvedValue({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      role: 'client',
      avatarUrl: null,
    });

    const result = await service.validateOAuthUser({
      provider: 'google',
      providerAccountId: 'google-123',
      email: 'ruan@example.com',
      name: 'Ruan',
      avatarUrl: 'https://example.com/avatar.png',
    });

    expect(authRepositoryMock.updateAvatarUrl).toHaveBeenCalledWith(
      'user-1',
      'https://example.com/avatar.png',
    );
    expect(result).toEqual({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      role: 'client',
    });
    expect(mailServiceMock.sendWelcomeEmail).not.toHaveBeenCalled();
  });

  it('should link OAuth provider to existing user without sending welcome email', async () => {
    authRepositoryMock.findOAuthLinkedUser.mockResolvedValue(null);
    authRepositoryMock.linkOrCreateOAuthUser.mockResolvedValue({
      user: {
        id: 'user-existing',
        email: 'ruan@example.com',
        name: 'Ruan',
        role: 'client',
      },
      isNewUser: false,
    });

    const result = await service.validateOAuthUser({
      provider: 'github',
      providerAccountId: 'gh-456',
      email: 'Ruan@Example.COM',
      name: 'Ruan',
      avatarUrl: 'https://example.com/new.png',
    });

    expect(authRepositoryMock.linkOrCreateOAuthUser).toHaveBeenCalledWith({
      provider: 'github',
      providerAccountId: 'gh-456',
      email: 'Ruan@Example.COM',
      normalizedEmail: 'ruan@example.com',
      name: 'Ruan',
      avatarUrl: 'https://example.com/new.png',
    });
    expect(result.id).toBe('user-existing');
    expect(mailServiceMock.sendWelcomeEmail).not.toHaveBeenCalled();
  });

  it('should create new user via OAuth and send welcome email', async () => {
    authRepositoryMock.findOAuthLinkedUser.mockResolvedValue(null);
    authRepositoryMock.linkOrCreateOAuthUser.mockResolvedValue({
      user: {
        id: 'user-new',
        email: 'new@example.com',
        name: 'New Gamer',
        role: 'client',
      },
      isNewUser: true,
    });

    const result = await service.validateOAuthUser({
      provider: 'google',
      providerAccountId: 'google-999',
      email: 'New@Example.com',
      name: 'New Gamer',
      avatarUrl: null,
    });

    expect(result).toEqual({
      id: 'user-new',
      email: 'new@example.com',
      name: 'New Gamer',
      role: 'client',
    });
    expect(mailServiceMock.sendWelcomeEmail).toHaveBeenCalledWith(
      'new@example.com',
      'New Gamer',
    );
  });

  it('issues and exchanges one-time OAuth code once without exposing JWT in redirect URL', async () => {
    authRepositoryMock.findSessionUserById.mockResolvedValue({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      role: 'client',
      twoStepsAuth: true,
    });

    const code = await service.createOAuthExchangeCode('user-1');
    const session = await service.exchangeOAuthCode(code);
    expect(session.token).toBe('signed-jwt-token');
    expect(session.message).toBe('Login OAuth realizado com sucesso');

    // Replay attack must fail
    await expect(service.exchangeOAuthCode(code)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects open redirects, protocol-relative URLs, and forged OAuth CSRF states', async () => {
    const prevFrontend = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'http://localhost:3001';

    try {
      for (const maliciousUrl of [
        'https://evil.com/phish',
        '//evil.com',
        'javascript:alert(1)',
        'http://localhost:3001.evil.com',
        'https://user:pass@localhost:3001/auth/callback',
        '/\\evil.com',
      ]) {
        expect(() =>
          oauthSecurityService.validateRedirectTarget(maliciousUrl),
        ).toThrow(BadRequestException);
      }

      expect(
        oauthSecurityService.validateRedirectTarget(
          'http://localhost:3001/auth/callback',
        ),
      ).toBe('http://localhost:3001/auth/callback');

      const { state, bindingToken } =
        await oauthSecurityService.createOAuthChallenge(
          'google',
          '/dashboard',
        );

      // Missing/wrong cookie binding fails CSRF validation
      await expect(
        oauthSecurityService.consumeOAuthChallenge(
          'google',
          state,
          'wrong-cookie',
        ),
      ).rejects.toThrow(UnauthorizedException);

      // Since GETDEL consumed the state atomically, even a replay with valid cookie is rejected
      await expect(
        oauthSecurityService.consumeOAuthChallenge(
          'google',
          state,
          bindingToken,
        ),
      ).rejects.toThrow(UnauthorizedException);

      // Valid fresh flow succeeds with exact provider and cookie
      const fresh = await oauthSecurityService.createOAuthChallenge(
        'github',
        '/auth/callback',
      );
      const consumed = await oauthSecurityService.consumeOAuthChallenge(
        'github',
        fresh.state,
        fresh.bindingToken,
      );
      expect(consumed.redirectTarget).toBe(
        'http://localhost:3001/auth/callback',
      );
    } finally {
      if (prevFrontend !== undefined) {
        process.env.FRONTEND_URL = prevFrontend;
      } else {
        delete process.env.FRONTEND_URL;
      }
    }
  });
});

describe('Auth OAuth, Rate Limit & URL Security Integration', () => {
  it('boots AppModule with NodeAdapter when OAuth env vars are unset and returns 503 on /auth/google and 401 on /auth/validate-token', async () => {
    const prevGoogleId = process.env.GOOGLE_CLIENT_ID;
    const prevGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDrizzleToken())
      .useValue({})
      .compile();

    const adapter = new NodeAdapter();
    const app = moduleRef.createNestApplication(adapter);
    await app.init();

    try {
      const oauthRes = await adapter.inject({
        method: 'GET',
        url: '/auth/google',
      });
      expect(oauthRes.statusCode).toBe(503);

      const validateRes = await adapter.inject({
        method: 'POST',
        url: '/auth/validate-token',
      });
      expect(validateRes.statusCode).toBe(401);
    } finally {
      await app.close();
      if (prevGoogleId !== undefined) {
        process.env.GOOGLE_CLIENT_ID = prevGoogleId;
      }
      if (prevGoogleSecret !== undefined) {
        process.env.GOOGLE_CLIENT_SECRET = prevGoogleSecret;
      }
    }
  });

  it('redirects to Google OAuth with cryptographic state cookie, blocks open redirects, rejects forged callback state, and rate limits /auth/forgot-password', async () => {
    const prevGoogleId = process.env.GOOGLE_CLIENT_ID;
    const prevGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevFrontend = process.env.FRONTEND_URL;
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
    process.env.FRONTEND_URL = 'http://localhost:3001';

    const dbSelectNotFound = () => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => []),
        })),
      })),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDrizzleToken())
      .useValue({ select: vi.fn(dbSelectNotFound) })
      .compile();

    const adapter = new NodeAdapter();
    const app = moduleRef.createNestApplication(adapter);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    await app.init();

    try {
      // 1. Valid /auth/google sets state in redirect & HttpOnly CSRF cookie
      const response = await adapter.inject({
        method: 'GET',
        url: '/auth/google',
      });
      expect(response.statusCode).toBe(302);
      const locationUrl = new URL(String(response.headers.location));
      expect(locationUrl.origin + locationUrl.pathname).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(locationUrl.searchParams.get('client_id')).toBe(
        'test-google-client-id',
      );
      const issuedState = locationUrl.searchParams.get('state');
      expect(issuedState).toBeTruthy();
      expect(issuedState!.length).toBeGreaterThanOrEqual(32);

      const setCookieHeader = response.headers['set-cookie'];
      const rawCookies = Array.isArray(setCookieHeader)
        ? setCookieHeader.join('; ')
        : String(setCookieHeader ?? '');
      expect(rawCookies).toContain('egames_oauth_state=');
      expect(rawCookies).toContain('HttpOnly');

      // 2. Open redirect attempt rejected immediately with 400
      const openRedirectRes = await adapter.inject({
        method: 'GET',
        url: '/auth/google?redirect=https://evil.com/steal',
      });
      expect(openRedirectRes.statusCode).toBe(400);

      // 3. Callback with missing cookie or forged state rejected before calling Google
      const forgedCallbackRes = await adapter.inject({
        method: 'GET',
        url: `/auth/google/callback?code=fake-code&state=${issuedState}`,
      });
      expect(forgedCallbackRes.statusCode).toBe(401);

      // 4. Rate limit on /auth/forgot-password (limit 3 / 300s) -> 4th call returns 429 + Retry-After
      for (let i = 0; i < 3; i++) {
        const res = await adapter.inject({
          method: 'POST',
          url: '/auth/forgot-password',
          headers: { 'content-type': 'application/json' },
          payload: JSON.stringify({ email: 'alvo@example.com' }),
        });
        expect(res.statusCode).toBe(404);
        expect(res.headers['x-ratelimit-limit']).toBe('3');
      }

      const throttledRes = await adapter.inject({
        method: 'POST',
        url: '/auth/forgot-password',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ email: 'alvo@example.com' }),
      });
      expect(throttledRes.statusCode).toBe(429);
      expect(throttledRes.headers['retry-after']).toBeDefined();
    } finally {
      await app.close();
      if (prevGoogleId !== undefined) {
        process.env.GOOGLE_CLIENT_ID = prevGoogleId;
      } else {
        delete process.env.GOOGLE_CLIENT_ID;
      }
      if (prevGoogleSecret !== undefined) {
        process.env.GOOGLE_CLIENT_SECRET = prevGoogleSecret;
      } else {
        delete process.env.GOOGLE_CLIENT_SECRET;
      }
      if (prevFrontend !== undefined) {
        process.env.FRONTEND_URL = prevFrontend;
      } else {
        delete process.env.FRONTEND_URL;
      }
    }
  });
});
