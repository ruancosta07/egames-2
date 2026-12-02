import {
  type ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { isOAuthConfigured } from '../auth.constants.js';

@Injectable()
export class GoogleOAuthGuard extends AuthGuard('google') {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!isOAuthConfigured('google')) {
      throw new ServiceUnavailableException(
        'Login com Google OAuth não configurado no servidor',
      );
    }

    return (await super.canActivate(context)) as boolean;
  }
}
