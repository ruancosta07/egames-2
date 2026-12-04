import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module.js';
import { setupApiDocs } from './docs/openapi.setup.js';

function resolveCorsOrigin() {
  const raw = process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_URL;
  if (!raw || process.env.NODE_ENV !== 'production') {
    return '*';
  }
  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return origins.length > 0 ? origins : '*';
}

async function bootstrap() {
  const app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
    { rawBody: true },
  );

  app.enableCors({
    origin: resolveCorsOrigin(),
    methods: '*',
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  setupApiDocs(app);

  await app.listen(process.env.PORT ?? 8080);
}

await bootstrap();
