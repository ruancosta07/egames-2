import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import crypto from 'node:crypto';
import { RedisService } from '../common/services/redis.service.js';
import type { OAuthProvider } from '../users/users.schema.js';

export const OAUTH_STATE_COOKIE = 'egames_oauth_state';
const OAUTH_STATE_TTL_SECONDS = 600;
const OAUTH_EXCHANGE_TTL_SECONDS = 60;

interface StoredOAuthState {
  provider: OAuthProvider;
  redirectTarget: string | null;
  bindingHash: string;
}

export interface RequestWithOAuthContext extends NodeRequest {
  oauthState?: string;
  oauthRedirectTarget?: string | null;
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

@Injectable()
export class OAuthSecurityService {
  constructor(private readonly redisService: RedisService) {}

  private hashValue(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  private getAllowedOrigins(): {
    origins: Set<string>;
    primaryOrigin: string | null;
  } {
    const candidates = [
      process.env.OAUTH_REDIRECT_URL,
      process.env.FRONTEND_URL,
      ...(process.env.ALLOWED_OAUTH_REDIRECT_ORIGINS?.split(',') ?? []),
    ]
      .map((entry) => entry?.trim())
      .filter((entry): entry is string => Boolean(entry));

    const origins = new Set<string>();
    let primaryOrigin: string | null = null;

    for (const candidate of candidates) {
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          origins.add(parsed.origin);
          if (!primaryOrigin) {
            primaryOrigin = parsed.origin;
          }
        }
      } catch {
        // Ignore malformed env entries
      }
    }

    return { origins, primaryOrigin };
  }

  getDefaultRedirectUrl(): string | null {
    const raw =
      process.env.OAUTH_REDIRECT_URL?.trim() ||
      process.env.FRONTEND_URL?.trim();
    if (!raw) {
      return null;
    }

    const base = this.validateRedirectTarget(raw);
    const parsed = new URL(base);
    if (parsed.pathname === '/' || parsed.pathname === '') {
      parsed.pathname = '/auth/callback';
    }
    return parsed.toString();
  }

  validateRedirectTarget(rawTarget: string): string {
    const trimmed = rawTarget.trim();
    if (!trimmed || trimmed.includes('\\') || hasControlChars(trimmed)) {
      throw new BadRequestException(
        'URL de redirecionamento OAuth não permitida',
      );
    }

    const { origins, primaryOrigin } = this.getAllowedOrigins();

    let parsed: URL;
    if (trimmed.startsWith('/')) {
      if (trimmed.startsWith('//') || !primaryOrigin) {
        throw new BadRequestException(
          'URL de redirecionamento OAuth não permitida',
        );
      }
      parsed = new URL(trimmed, primaryOrigin);
    } else {
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new BadRequestException(
          'URL de redirecionamento OAuth não permitida',
        );
      }
    }

    if (parsed.username || parsed.password) {
      throw new BadRequestException(
        'URL de redirecionamento OAuth não permitida',
      );
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new BadRequestException(
        'URL de redirecionamento OAuth não permitida',
      );
    }

    if (
      parsed.protocol === 'http:' &&
      !origins.has(parsed.origin) &&
      !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
    ) {
      throw new BadRequestException(
        'URL de redirecionamento OAuth não permitida',
      );
    }

    if (!origins.has(parsed.origin)) {
      throw new BadRequestException(
        'URL de redirecionamento OAuth não permitida',
      );
    }

    return parsed.toString();
  }

  readCookie(req: NodeRequest, cookieName: string): string | undefined {
    const rawCookieHeader = req.headers.cookie;
    const cookieHeader = Array.isArray(rawCookieHeader)
      ? rawCookieHeader.join('; ')
      : rawCookieHeader;

    if (!cookieHeader) {
      return undefined;
    }

    for (const part of cookieHeader.split(';')) {
      const separatorIdx = part.indexOf('=');
      if (separatorIdx <= 0) {
        continue;
      }
      const key = part.slice(0, separatorIdx).trim();
      if (key === cookieName) {
        try {
          return decodeURIComponent(part.slice(separatorIdx + 1).trim());
        } catch {
          return undefined;
        }
      }
    }

    return undefined;
  }

  attachStateCookie(
    req: NodeRequest,
    res: NodeResponse,
    bindingToken: string,
  ): void {
    res.cookie(OAUTH_STATE_COOKIE, bindingToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      path: '/auth',
      maxAge: OAUTH_STATE_TTL_SECONDS * 1000,
    });
  }

  clearStateCookie(req: NodeRequest, res: NodeResponse): void {
    res.clearCookie(OAUTH_STATE_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      path: '/auth',
    });
  }

  async createOAuthChallenge(
    provider: OAuthProvider,
    requestedRedirect?: string,
  ): Promise<{ state: string; bindingToken: string }> {
    const redirectTarget = requestedRedirect
      ? this.validateRedirectTarget(requestedRedirect)
      : null;

    const state = crypto.randomBytes(32).toString('base64url');
    const bindingToken = crypto.randomBytes(24).toString('base64url');
    const payload: StoredOAuthState = {
      provider,
      redirectTarget,
      bindingHash: this.hashValue(bindingToken),
    };

    await this.redisService.set(
      `auth:oauth:state:${state}`,
      JSON.stringify(payload),
      OAUTH_STATE_TTL_SECONDS,
    );

    return { state, bindingToken };
  }

  async consumeOAuthChallenge(
    provider: OAuthProvider,
    state: string | undefined,
    bindingToken: string | undefined,
  ): Promise<{ redirectTarget: string | null }> {
    if (!state || state.length < 16 || !bindingToken) {
      throw new UnauthorizedException(
        'Parâmetro state OAuth ausente ou inválido',
      );
    }

    const raw = await this.redisService.getDel(`auth:oauth:state:${state}`);
    if (!raw) {
      throw new UnauthorizedException(
        'Parâmetro state OAuth inválido ou expirado',
      );
    }

    let parsed: StoredOAuthState;
    try {
      parsed = JSON.parse(raw) as StoredOAuthState;
    } catch {
      throw new UnauthorizedException('Estado OAuth corrompido');
    }

    if (parsed.provider !== provider) {
      throw new UnauthorizedException('Provedor OAuth incompatível com o state');
    }

    const expectedBuf = Buffer.from(parsed.bindingHash, 'hex');
    const providedBuf = Buffer.from(this.hashValue(bindingToken), 'hex');
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedException('Sessão OAuth inválida (falha CSRF)');
    }

    return { redirectTarget: parsed.redirectTarget };
  }

  async createExchangeCode(userId: string): Promise<string> {
    const code = crypto.randomBytes(32).toString('base64url');
    await this.redisService.set(
      `auth:oauth:exchange:${code}`,
      JSON.stringify({ userId }),
      OAUTH_EXCHANGE_TTL_SECONDS,
    );
    return code;
  }

  async consumeExchangeCode(code: string): Promise<{ userId: string }> {
    const trimmed = code.trim();
    if (!trimmed) {
      throw new UnauthorizedException(
        'Código de troca OAuth inválido ou expirado',
      );
    }

    const raw = await this.redisService.getDel(`auth:oauth:exchange:${trimmed}`);
    if (!raw) {
      throw new UnauthorizedException(
        'Código de troca OAuth inválido ou expirado',
      );
    }

    try {
      const parsed = JSON.parse(raw) as { userId?: string };
      if (!parsed.userId) {
        throw new Error('missing userId');
      }
      return { userId: parsed.userId };
    } catch {
      throw new UnauthorizedException(
        'Código de troca OAuth inválido ou expirado',
      );
    }
  }
}
