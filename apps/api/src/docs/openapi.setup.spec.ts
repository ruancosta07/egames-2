import vm from 'node:vm';
import { ValidationPipe } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { AppModule } from '../app.module.js';
import { setupApiDocs } from './openapi.setup.js';

describe('OpenAPI (Swagger + Scalar) & Docs Auth', () => {
  let adapter: NodeAdapter;
  let app: NestNodeApplication;
  let dbMock: Record<string, unknown>;

  beforeAll(async () => {
    dbMock = {};

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDrizzleToken())
      .useValue(dbMock)
      .compile();

    adapter = new NodeAdapter();
    app = moduleRef.createNestApplication<NestNodeApplication>(adapter);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    setupApiDocs(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves Scalar API Reference with Bearer & auto-auth hooks at /docs and /docs/', async () => {
    for (const url of ['/docs', '/docs/']) {
      const response = await adapter.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.body).toContain('Egames API — Scalar Reference');
      expect(response.body).toContain('@scalar/api-reference');
      expect(response.body).toContain('"persistAuth": true');
      expect(response.body).toContain('"preferredSecurityScheme": "bearer"');
      expect(response.body).toContain('onResponseReceived');
      expect(response.body).toContain('onRequestBuilt');
      expect(response.body).toContain('egames_docs_jwt');
    }
  });

  it('serves Swagger UI with valid JS init and auto-authorize responseInterceptor', async () => {
    const htmlRes = await adapter.inject({ method: 'GET', url: '/api-docs' });
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.headers['content-type']).toContain('text/html');
    expect(htmlRes.body).toContain('Egames API — Swagger UI');

    const initJsRes = await adapter.inject({
      method: 'GET',
      url: '/api-docs/swagger-ui-init.js',
    });
    expect(initJsRes.statusCode).toBe(200);
    expect(initJsRes.headers['content-type']).toContain(
      'application/javascript',
    );
    expect(initJsRes.body).toContain('responseInterceptor');
    expect(initJsRes.body).toContain('preauthorizeApiKey');
    expect(initJsRes.body).toContain('egames_docs_jwt');

    // Ensure generated swagger-ui-init.js is valid JavaScript syntax
    expect(() => new vm.Script(initJsRes.body)).not.toThrow();

    const cssRes = await adapter.inject({
      method: 'GET',
      url: '/api-docs/swagger-ui.css',
    });
    expect(cssRes.statusCode).toBe(200);
  });

  it('exposes OpenAPI spec with bearer security scheme on protected routes', async () => {
    const jsonRes = await adapter.inject({
      method: 'GET',
      url: '/openapi.json',
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');

    const spec = JSON.parse(jsonRes.body) as {
      info: { title: string; version: string };
      components?: { securitySchemes?: Record<string, Record<string, unknown>> };
      paths: Record<string, Record<string, { security?: unknown[] }>>;
    };
    expect(spec.info.title).toBe('Egames API');
    expect(spec.info.version).toBe('2.0.0');
    expect(spec.components?.securitySchemes?.bearer).toMatchObject({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });

    expect(spec.paths['/auth/login']).toBeDefined();
    expect(spec.paths['/auth/logout']).toBeDefined();
    expect(spec.paths['/auth/verify-email']).toBeDefined();
    expect(spec.paths['/auth/magic-link/request']).toBeDefined();
    expect(spec.paths['/auth/magic-link/verify']).toBeDefined();
    expect(spec.paths['/auth/oauth/exchange']).toBeDefined();
    expect(spec.paths['/auth/google']).toBeDefined();
    expect(spec.paths['/auth/github']).toBeDefined();
    expect(spec.paths['/auth/validate-token']?.post?.security).toEqual([
      { bearer: [] },
    ]);
    expect(spec.paths['/users/me']?.get?.security).toEqual([{ bearer: [] }]);
    expect(spec.paths['/lists']?.get?.security).toEqual([{ bearer: [] }]);
    expect(spec.paths['/orders']?.get?.security).toEqual([{ bearer: [] }]);

    const yamlRes = await adapter.inject({
      method: 'GET',
      url: '/openapi.yaml',
    });
    expect(yamlRes.statusCode).toBe(200);
    expect(yamlRes.headers['content-type']).toContain('text/yaml');
    expect(yamlRes.body).toContain('title: Egames API');
  });

  it('authenticates protected routes with JWT obtained from POST /auth/login and supports /auth/logout', async () => {
    const hashedPassword = await bcrypt.hash('senhaSegura123', 4);
    const userRow = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'ruan@example.com',
      name: 'Ruan Costa',
      password: hashedPassword,
      avatarUrl: null,
      role: 'client' as const,
      emailVerified: true,
      twoStepsAuth: false,
    };

    const createSelectMock = (rows: unknown[]) => ({
      from: vi.fn(() => {
        const query = {
          innerJoin: vi.fn(() => query),
          where: vi.fn(() =>
            Object.assign(Promise.resolve([]), {
              limit: vi.fn(async () => rows),
              orderBy: vi.fn(() =>
                Object.assign(Promise.resolve([]), {
                  limit: vi.fn(async () => rows),
                }),
              ),
            }),
          ),
          orderBy: vi.fn(async () => []),
          limit: vi.fn(async () => rows),
        };
        return query;
      }),
    });

    dbMock.select = vi
      .fn()
      .mockImplementationOnce(() => createSelectMock([userRow]))
      .mockImplementationOnce(() => createSelectMock([]))
      .mockImplementationOnce(() => createSelectMock([]))
      // JwtStrategy.validate -> foundUser
      .mockImplementationOnce(() => createSelectMock([userRow]))
      // UsersService.getAccount -> user + address/cart/favorites/lists/orders/oauth
      .mockImplementationOnce(() => createSelectMock([userRow]))
      .mockImplementation(() => createSelectMock([]));
    dbMock.query = {
      orders: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userLists: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    const loginRes = await adapter.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        email: 'ruan@example.com',
        password: 'senhaSegura123',
      }),
    });

    expect(loginRes.statusCode).toBe(200);
    const loginBody = JSON.parse(loginRes.body) as { token: string };
    expect(typeof loginBody.token).toBe('string');

    const unauthRes = await adapter.inject({
      method: 'GET',
      url: '/users/me',
    });
    expect(unauthRes.statusCode).toBe(401);

    const meRes = await adapter.inject({
      method: 'GET',
      url: '/users/me',
      headers: {
        authorization: `Bearer ${loginBody.token}`,
      },
    });
    expect(meRes.statusCode).toBe(200);
    const meBody = JSON.parse(meRes.body) as { email: string; id: string };
    expect(meBody.email).toBe('ruan@example.com');
    expect(meBody.id).toBe(userRow.id);

    const logoutRes = await adapter.inject({
      method: 'POST',
      url: '/auth/logout',
    });
    expect(logoutRes.statusCode).toBe(200);
  });
});
