import { Module } from '@nestjs/common';
import { CouponsModule } from '../coupons/coupons.module.js';
import { ShippingModule } from '../shipping/shipping.module.js';
import { UsersModule } from '../users/users.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';
import { StripeService } from './stripe.service.js';
import { WebhooksController } from './webhooks.controller.js';

@Module({
  imports: [UsersModule, CouponsModule, ShippingModule],
  controllers: [PaymentsController, WebhooksController],
  providers: [StripeService, PaymentsRepository, PaymentsService],
  exports: [StripeService, PaymentsService, PaymentsRepository],
})
export class PaymentsModule {}
