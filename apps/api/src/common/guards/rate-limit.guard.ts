import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import {
  RATE_LIMIT_KEY,
  type RateLimitOptions,
} from '../decorators/rate-limit.decorator.js';
import { RedisService } from '../services/redis.service.js';

const DEFAULT_RATE_LIMIT: RateLimitOptions = {
  limit: 120,
  ttlSeconds: 60,
  keyPrefix: 'global',
};

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redisService: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<NodeRequest>();
    const res = http.getResponse<NodeResponse>();

    const options =
      this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? DEFAULT_RATE_LIMIT;

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const prefix = options.keyPrefix ?? `${req.method}:${req.path}`;

    const parts = [`rl`, prefix, `ip:${ip}`];
    if (
      options.includeEmailFromBody &&
      req.body &&
      typeof req.body === 'object' &&
      'email' in req.body &&
      typeof (req.body as Record<string, unknown>).email === 'string'
    ) {
      const normalizedEmail = (req.body as { email: string }).email
        .trim()
        .toLowerCase();
      if (normalizedEmail) {
        parts.push(`email:${normalizedEmail}`);
      }
    }

    const key = parts.join(':');
    const { count, ttlSeconds } = await this.redisService.incrWithTtl(
      key,
      options.ttlSeconds,
    );

    const remaining = Math.max(0, options.limit - count);
    const resetEpoch = Math.floor(Date.now() / 1000) + ttlSeconds;

    res.set('X-RateLimit-Limit', String(options.limit));
    res.set('X-RateLimit-Remaining', String(remaining));
    res.set('X-RateLimit-Reset', String(resetEpoch));

    if (count > options.limit) {
      res.set('Retry-After', String(ttlSeconds));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          message: `Muitas requisições em pouco tempo. Tente novamente em ${ttlSeconds} segundos.`,
          retryAfterSeconds: ttlSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
