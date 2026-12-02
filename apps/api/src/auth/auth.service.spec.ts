import { UnauthorizedException } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { JwtService } from '@nestjs/jwt';
import { NodeAdapter } from '@nestjs/platform-node';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { AppModule } from '../app.module.js';
import { MailService } from '../common/services/mail.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';

function createChainableSelectMock(resultsQueue: unknown[][]) {
  return vi.fn(() => {
    const rows = resultsQueue.shift() ?? [];
    return {
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => rows),
        })),
      })),
    };
  });
}

describe('AuthService', () => {
  let service: AuthService;
  let mailServiceMock: {
    sendPasswordResetCode: ReturnType<typeof vi.fn>;
    sendWelcomeEmail: ReturnType<typeof vi.fn>;
  };
  let usersServiceMock: {
    getCart: ReturnType<typeof vi.fn>;
    getFavorites: ReturnType<typeof vi.fn>;
    getAccount: ReturnType<typeof vi.fn>;
  };
  let jwtServiceMock: {
    signAsync: ReturnType<typeof vi.fn>;
  };
  let dbMock: Record<string, any>;

  beforeEach(async () => {
    mailServiceMock = {
      sendPasswordResetCode: vi.fn().mockResolvedValue(undefined),
      sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
    };
    usersServiceMock = {
      getCart: vi.fn().mockResolvedValue([]),
      getFavorites: vi.fn().mockResolvedValue([]),
      getAccount: vi.fn(),
    };
    jwtServiceMock = {
      signAsync: vi.fn().mockResolvedValue('signed-jwt-token'),
    };
    dbMock = {};

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getDrizzleToken(), useValue: dbMock },
        { provide: UsersService, useValue: usersServiceMock },
        { provide: MailService, useValue: mailServiceMock },
        { provide: JwtService, useValue: jwtServiceMock },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should create user and initial cart in a transaction on register', async () => {
    dbMock.select = createChainableSelectMock([[]]);

    const insertedValues: unknown[] = [];
    let insertCall = 0;
    const txMock = {
      insert: vi.fn(() => ({
        values: vi.fn((vals: unknown) => {
          insertedValues.push(vals);
          insertCall += 1;
          if (insertCall === 1) {
            return {
              returning: vi.fn().mockResolvedValue([
                {
                  id: 'user-reg-1',
                  name: 'Ruan',
                  email: 'ruan@example.com',
                  role: 'client',
                },
              ]),
            };
          }
          return Promise.resolve(undefined);
        }),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await service.register({
      name: 'Ruan',
      email: 'ruan@example.com',
      password: 'Password123',
    });

    expect(txMock.insert).toHaveBeenCalledTimes(2);
    expect(insertedValues[1]).toEqual({ userId: 'user-reg-1' });
    expect(mailServiceMock.sendWelcomeEmail).toHaveBeenCalledWith(
      'ruan@example.com',
      'Ruan',
    );
    expect(result).toEqual({
      message: 'Usuário criado com sucesso',
      user: {
        id: 'user-reg-1',
        name: 'Ruan',
        email: 'ruan@example.com',
        role: 'client',
      },
    });
  });

  it('should log in with email and password via JwtService', async () => {
    const hashedPassword = await bcrypt.hash('senha1234', 4);
    dbMock.select = createChainableSelectMock([
      [
        {
          id: 'user-1',
          email: 'ruan@example.com',
          name: 'Ruan',
          password: hashedPassword,
          role: 'client',
          twoStepsAuth: false,
        },
      ],
    ]);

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
    dbMock.select = createChainableSelectMock([
      [
        {
          id: 'user-oauth',
          email: 'oauth@example.com',
          name: 'OAuth User',
          password: null,
          role: 'client',
          twoStepsAuth: false,
        },
      ],
    ]);

    await expect(
      service.login({ email: 'oauth@example.com', password: 'any-password' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should reuse an already linked OAuth account and backfill avatarUrl', async () => {
    dbMock.select = createChainableSelectMock([
      [{ userId: 'user-1' }],
      [
        {
          id: 'user-1',
          email: 'ruan@example.com',
          name: 'Ruan',
          role: 'client',
          avatarUrl: null,
        },
      ],
    ]);
    const whereMock = vi.fn().mockResolvedValue(undefined);
    const setMock = vi.fn(() => ({ where: whereMock }));
    dbMock.update = vi.fn(() => ({ set: setMock }));

    const result = await service.validateOAuthUser({
      provider: 'google',
      providerAccountId: 'google-123',
      email: 'ruan@example.com',
      name: 'Ruan',
      avatarUrl: 'https://example.com/avatar.png',
    });

    expect(dbMock.update).toHaveBeenCalledTimes(1);
    expect(setMock).toHaveBeenCalledWith({
      avatarUrl: 'https://example.com/avatar.png',
    });
    expect(result).toEqual({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      role: 'client',
    });
    expect(mailServiceMock.sendWelcomeEmail).not.toHaveBeenCalled();
  });

  it('should link OAuth provider to existing user found by email', async () => {
    dbMock.select = createChainableSelectMock([[]]);

    const txInsertValues = vi.fn(() => ({
      onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
    }));
    const txMock = {
      select: createChainableSelectMock([
        [
          {
            id: 'user-existing',
            email: 'ruan@example.com',
            name: 'Ruan',
            role: 'client',
            avatarUrl: 'https://example.com/existing.png',
          },
        ],
      ]),
      insert: vi.fn(() => ({ values: txInsertValues })),
      update: vi.fn(),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await service.validateOAuthUser({
      provider: 'github',
      providerAccountId: 'gh-456',
      email: 'Ruan@Example.COM',
      name: 'Ruan',
      avatarUrl: 'https://example.com/new.png',
    });

    expect(txMock.insert).toHaveBeenCalledTimes(1);
    expect(txInsertValues).toHaveBeenCalledWith({
      userId: 'user-existing',
      provider: 'github',
      providerAccountId: 'gh-456',
    });
    expect(result.id).toBe('user-existing');
    expect(mailServiceMock.sendWelcomeEmail).not.toHaveBeenCalled();
  });

  it('should create new user, OAuth account, and cart and send welcome email', async () => {
    dbMock.select = createChainableSelectMock([[]]);

    const insertedValues: unknown[] = [];
    let insertCall = 0;
    const txMock = {
      select: createChainableSelectMock([[]]),
      insert: vi.fn(() => ({
        values: vi.fn((vals: unknown) => {
          insertedValues.push(vals);
          insertCall += 1;
          if (insertCall === 1) {
            return {
              returning: vi.fn().mockResolvedValue([
                {
                  id: 'user-new',
                  email: 'new@example.com',
                  name: 'New Gamer',
                  role: 'client',
                },
              ]),
            };
          }
          return Promise.resolve(undefined);
        }),
      })),
    };
    dbMock.transaction = vi.fn(async (cb: (tx: typeof txMock) => unknown) =>
      cb(txMock),
    );

    const result = await service.validateOAuthUser({
      provider: 'google',
      providerAccountId: 'google-999',
      email: 'New@Example.com',
      name: 'New Gamer',
      avatarUrl: null,
    });

    expect(txMock.insert).toHaveBeenCalledTimes(3);
    expect(insertedValues[2]).toEqual({ userId: 'user-new' });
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

  it('should issue OAuth login session matching password login payload', async () => {
    dbMock.select = createChainableSelectMock([
      [
        {
          id: 'user-1',
          email: 'ruan@example.com',
          name: 'Ruan',
          role: 'client',
          twoStepsAuth: true,
        },
      ],
    ]);

    const result = await service.issueOAuthLogin({
      id: 'user-1',
      email: 'ruan@example.com',
      name: 'Ruan',
      role: 'client',
    });

    expect(result).toEqual({
      token: 'signed-jwt-token',
      message: 'Login OAuth realizado com sucesso',
      user: {
        id: 'user-1',
        email: 'ruan@example.com',
        name: 'Ruan',
        role: 'client',
      },
      cart: [],
      favorites: [],
      preferences: { twoStepsAuth: true },
    });
  });
});

describe('Auth OAuth Boot & Guard Integration', () => {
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

  it('redirects to Google OAuth consent URL on /auth/google when configured', async () => {
    const prevGoogleId = process.env.GOOGLE_CLIENT_ID;
    const prevGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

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
      const response = await adapter.inject({
        method: 'GET',
        url: '/auth/google',
      });
      expect(response.statusCode).toBe(302);
      expect(response.headers.location).toContain(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(response.headers.location).toContain(
        'client_id=test-google-client-id',
      );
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
    }
  });
});
