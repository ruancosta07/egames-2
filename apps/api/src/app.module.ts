import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AuthModule } from './auth/auth.module.js';
import { BannersModule } from './banners/banners.module.js';
import { CommonModule } from './common/common.module.js';
import { CouponsModule } from './coupons/coupons.module.js';
import { RateLimitGuard } from './common/guards/rate-limit.guard.js';
import { relations } from './database/schema.js';
import { HealthModule } from './health/health.module.js';
import { ListsModule } from './lists/lists.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ProductsModule } from './products/products.module.js';
import { ShippingModule } from './shipping/shipping.module.js';
import { UsersModule } from './users/users.module.js';

const isTestEnv =
  process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';

@Module({
  imports: [
    DrizzleModule.forRoot({
      drizzle,
      connection: process.env.DATABASE_URL!,
      relations,
    }),
    ...(isTestEnv
      ? []
      : [
          BullModule.forRootAsync({
            useFactory: () => ({
              connection: {
                url: process.env.REDIS_URL ?? 'redis://localhost:6379',
                maxRetriesPerRequest: null,
              },
            }),
          }),
        ]),
    CommonModule,
    HealthModule,
    AuthModule,
    BannersModule,
    CouponsModule,
    ShippingModule,
    UsersModule,
    ListsModule,
    ProductsModule,
    OrdersModule,
    PaymentsModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class AppModule {}
