import type { JobsOptions } from 'bullmq';
import type { MagicLinkPurpose } from '../../emails/magic-link-email.js';
import type { OrderConfirmationEmailProps } from '../../emails/order-confirmation-email.js';
import type { OrderStatusEmailProps } from '../../emails/order-status-email.js';

export const EMAIL_QUEUE = 'emails';

export const EMAIL_QUEUE_DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: {
    count: 100,
  },
  removeOnFail: {
    count: 500,
  },
};

export type EmailJobName =
  | 'welcome'
  | 'password_reset'
  | 'magic_link'
  | 'order_confirmation'
  | 'order_status';

export interface WelcomeEmailJobPayload {
  email: string;
  name: string;
}

export interface PasswordResetEmailJobPayload {
  email: string;
  code: string;
  name?: string;
}

export interface MagicLinkEmailJobPayload {
  email: string;
  code: string;
  magicLinkUrl: string;
  name?: string;
  purpose: MagicLinkPurpose;
  expiresInMinutes?: number;
}

export interface OrderConfirmationEmailJobPayload {
  email: string;
  props: OrderConfirmationEmailProps;
}

export interface OrderStatusEmailJobPayload {
  email: string;
  props: OrderStatusEmailProps;
}

export type EmailJobPayload =
  | WelcomeEmailJobPayload
  | PasswordResetEmailJobPayload
  | MagicLinkEmailJobPayload
  | OrderConfirmationEmailJobPayload
  | OrderStatusEmailJobPayload;
