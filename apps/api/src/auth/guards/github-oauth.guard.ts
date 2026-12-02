import {
  type ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { isOAuthConfigured } from '../auth.constants.js';

@Injectable()
export class GithubOAuthGuard extends AuthGuard('github') {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!isOAuthConfigured('github')) {
      throw new ServiceUnavailableException(
        'Login com GitHub OAuth não configurado no servidor',
      );
    }

    return (await super.canActivate(context)) as boolean;
  }
}
