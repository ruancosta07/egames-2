/**
 * Railway Infrastructure-as-Code (IaC) configuration for the Egames backend.
 *
 * Defines the production topology on Railway:
 *  - `egames-api` (NestJS 12 + Bun, built from `apps/api/Dockerfile`)
 *  - `postgres` (PostgreSQL 17 managed plugin -> `DATABASE_URL`)
 *  - `redis` (Redis 7 managed plugin -> `REDIS_URL` for cache, rate limit & BullMQ)
 */

export interface RailwayServiceConfig {
  name: string;
  builder?: 'DOCKERFILE' | 'NIXPACKS';
  dockerfilePath?: string;
  startCommand?: string;
  healthcheckPath?: string;
  restartPolicyType?: 'ON_FAILURE' | 'ALWAYS' | 'NEVER';
  restartPolicyMaxRetries?: number;
  requiredEnvVars: readonly string[];
}

export const railwayConfig = {
  project: 'egames',
  environment: 'production',
  services: {
    api: {
      name: 'egames-api',
      builder: 'DOCKERFILE',
      dockerfilePath: 'apps/api/Dockerfile',
      startCommand: 'bun dist/main.js',
      healthcheckPath: '/docs',
      restartPolicyType: 'ON_FAILURE',
      restartPolicyMaxRetries: 5,
      requiredEnvVars: [
        'PORT',
        'API_URL',
        'FRONTEND_URL',
        'ALLOWED_ORIGINS',
        'ALLOWED_OAUTH_REDIRECT_ORIGINS',
        'DATABASE_URL',
        'REDIS_URL',
        'JWT_KEY',
        'R2_ACCOUNT_ID',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_BUCKET_NAME',
        'R2_PUBLIC_URL',
        'AWS_REGION',
        'AWS_ACCESS_KEY_ID',
        'AWS_SECRET_ACCESS_KEY',
        'EMAIL_FROM',
        'STRIPE_SECRET_KEY',
        'STRIPE_PUBLIC_KEY',
        'STRIPE_WEBHOOK_SECRET',
        'STRIPE_CURRENCY',
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
        'GOOGLE_CALLBACK_URL',
        'GITHUB_CLIENT_ID',
        'GITHUB_CLIENT_SECRET',
        'GITHUB_CALLBACK_URL',
      ],
    } satisfies RailwayServiceConfig,
    plugins: ['postgresql', 'redis'] as const,
  },
} as const;

export default railwayConfig;
