import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { AuthService } from './auth.service.js';
import {
  EmailDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyCodeDto,
} from './dto/auth.dto.js';
import { GithubOAuthGuard } from './guards/github-oauth.guard.js';
import { GoogleOAuthGuard } from './guards/google-oauth.guard.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({ summary: 'Cria uma nova conta com email e senha' })
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @ApiOperation({ summary: 'Autentica usuário com email e senha (retorna JWT)' })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @ApiOperation({ summary: 'Encerra a sessão atual (limpa o token nas docs)' })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout() {
    return { message: 'Logout realizado com sucesso' };
  }

  @ApiOperation({ summary: 'Inicia autenticação via Google OAuth 2.0' })
  @Get('google')
  @UseGuards(GoogleOAuthGuard)
  googleAuth() {}

  @ApiOperation({ summary: 'Callback de autenticação via Google OAuth 2.0' })
  @Get('google/callback')
  @UseGuards(GoogleOAuthGuard)
  googleAuthCallback(
    @CurrentUser() user: JwtUserPayload,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    return this.handleOAuthCallback(user, res);
  }

  @ApiOperation({ summary: 'Inicia autenticação via GitHub OAuth' })
  @Get('github')
  @UseGuards(GithubOAuthGuard)
  githubAuth() {}

  @ApiOperation({ summary: 'Callback de autenticação via GitHub OAuth' })
  @Get('github/callback')
  @UseGuards(GithubOAuthGuard)
  githubAuthCallback(
    @CurrentUser() user: JwtUserPayload,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    return this.handleOAuthCallback(user, res);
  }

  private async handleOAuthCallback(
    user: JwtUserPayload,
    res: NodeResponse,
  ) {
    const result = await this.authService.issueOAuthLogin(user);
    const redirectBase =
      process.env.OAUTH_REDIRECT_URL || process.env.FRONTEND_URL;

    if (redirectBase) {
      const base = redirectBase.replace(/\/+$/, '');
      const url = new URL(`${base}/auth/callback`);
      url.searchParams.set('token', result.token);
      res.redirect(url.toString());
      return;
    }

    return result;
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'Valida o token JWT atual e retorna dados da conta' })
  @UseGuards(AuthGuard)
  @Post('validate-token')
  @HttpCode(HttpStatus.OK)
  validateToken(@CurrentUser() user: JwtUserPayload) {
    return this.authService.validateToken(user);
  }

  @ApiOperation({ summary: 'Verifica se um email já está cadastrado' })
  @Post('check-email')
  @HttpCode(HttpStatus.OK)
  checkEmail(@Body() dto: EmailDto) {
    return this.authService.checkEmail(dto.email);
  }

  @ApiOperation({ summary: 'Envia código de redefinição de senha por email' })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(@Body() dto: EmailDto) {
    return this.authService.sendForgotPasswordEmail(dto.email);
  }

  @ApiOperation({ summary: 'Valida o código de 6 dígitos enviado por email' })
  @Post('verify-code')
  @HttpCode(HttpStatus.OK)
  verifyCode(@Body() dto: VerifyCodeDto) {
    return this.authService.verifyCode(dto);
  }

  @ApiOperation({ summary: 'Redefine a senha usando código de verificação' })
  @Patch('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }
}
