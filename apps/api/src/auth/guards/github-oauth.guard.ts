import {
  type ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import { AuthGuard } from '@nestjs/passport';
import { isOAuthConfigured } from '../auth.constants.js';
import {
  OAUTH_STATE_COOKIE,
  OAuthSecurityService,
  type RequestWithOAuthContext,
} from '../oauth-security.service.js';

@Injectable()
export class GithubOAuthGuard extends AuthGuard('github') {
  constructor(private readonly oauthSecurityService: OAuthSecurityService) {
    super();
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!isOAuthConfigured('github')) {
      throw new ServiceUnavailableException(
        'Login com GitHub OAuth não configurado no servidor',
      );
    }

    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithOAuthContext>();
    const res = http.getResponse<NodeResponse>();

    const isCallback =
      req.path.endsWith('/callback') ||
      Boolean(req.query?.code || req.query?.state || req.query?.error);

    if (isCallback) {
      const state =
        typeof req.query?.state === 'string' ? req.query.state : undefined;
      const bindingToken = this.oauthSecurityService.readCookie(
        req,
        OAUTH_STATE_COOKIE,
      );

      this.oauthSecurityService.clearStateCookie(req, res);

      if (typeof req.query?.error === 'string') {
        if (state) {
          await this.oauthSecurityService
            .consumeOAuthChallenge('github', state, bindingToken)
            .catch(() => undefined);
        }
        throw new UnauthorizedException(
          'Autenticação com GitHub OAuth cancelada ou negada',
        );
      }

      const { redirectTarget } =
        await this.oauthSecurityService.consumeOAuthChallenge(
          'github',
          state,
          bindingToken,
        );
      req.oauthRedirectTarget = redirectTarget;

      return (await super.canActivate(context)) as boolean;
    }

    const requestedRedirect =
      typeof req.query?.redirect === 'string' ? req.query.redirect : undefined;
    const { state, bindingToken } =
      await this.oauthSecurityService.createOAuthChallenge(
        'github',
        requestedRedirect,
      );

    req.oauthState = state;
    this.oauthSecurityService.attachStateCookie(req, res, bindingToken);

    return (await super.canActivate(context)) as boolean;
  }

  override getAuthenticateOptions(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<RequestWithOAuthContext>();
    return req.oauthState ? { state: req.oauthState } : undefined;
  }
}
