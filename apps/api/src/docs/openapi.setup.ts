import type { NestNodeApplication } from '@nestjs/platform-node';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';

interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface SwaggerWindowUiLike {
  ui?: {
    preauthorizeApiKey?: (key: string, value: string) => void;
    authActions?: {
      logout?: (keys: string[]) => void;
    };
  };
  localStorage?: BrowserStorageLike;
}

interface SwaggerClientResponseLike {
  url?: string;
  ok?: boolean;
  text?: string;
  obj?: Record<string, unknown>;
}

const AUTH_SESSION_URL_PATTERN =
  /\/auth\/(?:login|verify-email|magic-link\/verify|oauth\/exchange|(?:google|github)\/callback)(?:$|\?)/;

export function setupApiDocs(app: NestNodeApplication): void {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Egames API')
    .setDescription(
      'Documentação da API Egames (NestJS 12 + Drizzle ORM + Redis + Bun) para catálogo gamer, autenticação (JWT, Magic Link + código, bloqueio progressivo, rate limit e Google/GitHub OAuth seguro), carrinho, favoritos, listas personalizadas e pedidos.\n\n' +
        '**Autenticação automática na documentação:** ao executar `POST /auth/login`, `POST /auth/magic-link/verify`, `POST /auth/verify-email` ou `POST /auth/oauth/exchange` aqui pelo Swagger UI ou pelo Scalar, o JWT retornado é aplicado automaticamente nas rotas protegidas. Para encerrar a sessão, execute `POST /auth/logout` (ou use o botão **Authorize / Logout**).',
    )
    .setVersion('2.0.0')
    .addServer('/', 'Servidor atual')
    .addTag(
      'Auth',
      'Registro, validação por Magic Link/código, login, bloqueio Redis, recuperação de senha e OAuth 2.0 seguro',
    )
    .addTag('Users', 'Perfil, endereço, carrinho e favoritos')
    .addTag('Lists', 'Listas personalizadas de desejos e montagens')
    .addTag('Products', 'Catálogo, busca, vendas, imagens e avaliações')
    .addTag('Orders', 'Pedidos e checkout')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        in: 'header',
        name: 'Authorization',
        description:
          'Informe o token JWT manualmente ou faça login em POST /auth/login (ou Magic Link) para autorização automática',
      },
      'bearer',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);

  SwaggerModule.setup('api-docs', app, document, {
    jsonDocumentUrl: '/openapi.json',
    yamlDocumentUrl: '/openapi.yaml',
    customSiteTitle: 'Egames API — Swagger UI',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      docExpansion: 'list',
      filter: true,
      responseInterceptor: (res: SwaggerClientResponseLike) => {
        const win = globalThis as unknown as SwaggerWindowUiLike;
        const url = res?.url ?? '';

        if (res?.ok && AUTH_SESSION_URL_PATTERN.test(url)) {
          let data = res.obj;
          if (!data && typeof res.text === 'string') {
            try {
              data = JSON.parse(res.text) as Record<string, unknown>;
            } catch {
              data = undefined;
            }
          }
          const token =
            data && typeof data.token === 'string' ? data.token : null;
          if (token) {
            win.localStorage?.setItem('egames_docs_jwt', token);
            win.ui?.preauthorizeApiKey?.('bearer', token);
          }
        } else if (res?.ok && /\/auth\/logout(?:$|\?)/.test(url)) {
          win.localStorage?.removeItem('egames_docs_jwt');
          win.ui?.authActions?.logout?.(['bearer']);
        }

        return res;
      },
    },
  });

  const scalarHandler = apiReference({
    content: document,
    pageTitle: 'Egames API — Scalar Reference',
    theme: 'kepler',
    layout: 'modern',
    persistAuth: true,
    authentication: {
      preferredSecurityScheme: 'bearer',
    },
    defaultHttpClient: {
      targetKey: 'js',
      clientKey: 'fetch',
    },
    onResponseReceived: async ({ response, request }) => {
      const storage = (globalThis as unknown as SwaggerWindowUiLike)
        .localStorage;
      if (!storage || !response?.ok) {
        return;
      }

      const url = request?.url ?? '';
      if (AUTH_SESSION_URL_PATTERN.test(url)) {
        try {
          const data = (await response.json()) as Record<string, unknown>;
          if (data && typeof data.token === 'string') {
            storage.setItem('egames_docs_jwt', data.token);
          }
        } catch {
          // ignore non-JSON responses
        }
      } else if (/\/auth\/logout(?:$|\?)/.test(url)) {
        storage.removeItem('egames_docs_jwt');
      }
    },
    onRequestBuilt: ({ request }) => {
      const storage = (globalThis as unknown as SwaggerWindowUiLike)
        .localStorage;
      if (!storage || request.headers.has('Authorization')) {
        return;
      }

      const token = storage.getItem('egames_docs_jwt');
      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`);
      }
    },
  }) as unknown as (req: unknown, res: unknown) => void;

  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get('/docs', scalarHandler);
  httpAdapter.get('/docs/', scalarHandler);
}
