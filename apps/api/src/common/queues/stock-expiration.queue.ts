import type { JobsOptions } from 'bullmq';

export const STOCK_EXPIRATION_QUEUE = 'stock-expiration';

export const STOCK_EXPIRATION_JOB = 'release-expired-reservations';

export const STOCK_EXPIRATION_INTERVAL_MS = 5 * 60 * 1000;

export const STOCK_EXPIRATION_DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 5_000,
  },
  removeOnComplete: 50,
  removeOnFail: 100,
};
