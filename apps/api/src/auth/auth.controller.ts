import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RateLimit } from '../common/decorators/rate-limit.decorator.js';
import { AuthGuard } from '../common/guards/auth.guard.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import { AuthService } from './auth.service.js';
import {
  EmailDto,
  LoginDto,
  OAuthExchangeDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyCodeDto,
  VerifyMagicLinkDto,
} from './dto/auth.dto.js';
import { GithubOAuthGuard } from './guards/github-oauth.guard.js';
import { GoogleOAuthGuard } from './guards/google-oauth.guard.js';
import {
  OAuthSecurityService,
  type RequestWithOAuthContext,
} from './oauth-security.service.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly oauthSecurityService: OAuthSecurityService,
  ) {}

  @ApiOperation({
    summary:
      'Cria uma nova conta (com senha ou passwordless) e envia Magic Link + código de validação',
  })
  @RateLimit({ limit: 5, ttlSeconds: 300, keyPrefix: 'auth:register' })
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @ApiOperation({
    summary:
      'Autentica usuário com email e senha (retorna JWT, com bloqueio progressivo no Redis após erros)',
  })
  @RateLimit({ limit: 15, ttlSeconds: 60, keyPrefix: 'auth:login' })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @ApiOperation({
    summary: 'Reenvia o Magic Link e código de 6 dígitos para validar a conta',
  })
  @RateLimit({
    limit: 3,
    ttlSeconds: 120,
    keyPrefix: 'auth:resend-verification',
    includeEmailFromBody: true,
  })
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  resendVerification(@Body() dto: EmailDto) {
    return this.authService.resendVerificationEmail(dto.email);
  }

  @ApiOperation({
    summary: 'Valida a conta pelo token do Magic Link (GET)',
  })
  @RateLimit({ limit: 10, ttlSeconds: 300, keyPrefix: 'auth:verify-email' })
  @Get('verify-email')
  verifyEmailByToken(@Query('token') token: string) {
    return this.authService.verifyMagicLinkOrCode({ token });
  }

  @ApiOperation({
    summary: 'Valida a conta via token do Magic Link ou email + código',
  })
  @RateLimit({ limit: 10, ttlSeconds: 300, keyPrefix: 'auth:verify-email' })
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  verifyEmail(@Body() dto: VerifyMagicLinkDto) {
    return this.authService.verifyMagicLinkOrCode(dto);
  }

  @ApiOperation({
    summary: 'Solicita um Magic Link com código para login sem senha',
  })
  @RateLimit({
    limit: 3,
    ttlSeconds: 120,
    keyPrefix: 'auth:magic-link-request',
    includeEmailFromBody: true,
  })
  @Post('magic-link/request')
  @HttpCode(HttpStatus.OK)
  requestMagicLink(@Body() dto: EmailDto) {
    return this.authService.requestMagicLinkLogin(dto.email);
  }

  @ApiOperation({
    summary:
      'Consome o token do Magic Link (GET) e realiza a autenticação retornando JWT',
  })
  @RateLimit({
    limit: 10,
    ttlSeconds: 300,
    keyPrefix: 'auth:magic-link-verify',
  })
  @Get('magic-link/verify')
  verifyMagicLinkByGet(@Query('token') token: string) {
    return this.authService.verifyMagicLinkOrCode({ token });
  }

  @ApiOperation({
    summary:
      'Consome o Magic Link (token) ou código de 6 dígitos (email + code) e autentica retornando JWT',
  })
  @RateLimit({
    limit: 10,
    ttlSeconds: 300,
    keyPrefix: 'auth:magic-link-verify',
  })
  @Post('magic-link/verify')
  @HttpCode(HttpStatus.OK)
  verifyMagicLink(@Body() dto: VerifyMagicLinkDto) {
    return this.authService.verifyMagicLinkOrCode(dto);
  }

  @ApiOperation({ summary: 'Encerra a sessão atual (limpa o token nas docs)' })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout() {
    return { message: 'Logout realizado com sucesso' };
  }

  @ApiOperation({
    summary: 'Inicia autenticação via Google OAuth 2.0 com state CSRF e allowlist de redirect',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'auth:oauth' })
  @Get('google')
  @UseGuards(GoogleOAuthGuard)
  googleAuth() {}

  @ApiOperation({
    summary:
      'Callback de autenticação via Google OAuth 2.0 (valida state e emite código único sem expor JWT na URL)',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'auth:oauth' })
  @Get('google/callback')
  @UseGuards(GoogleOAuthGuard)
  googleAuthCallback(
    @CurrentUser() user: JwtUserPayload,
    @Req() req: RequestWithOAuthContext,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    return this.handleOAuthCallback(user, req, res);
  }

  @ApiOperation({
    summary: 'Inicia autenticação via GitHub OAuth com state CSRF e allowlist de redirect',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'auth:oauth' })
  @Get('github')
  @UseGuards(GithubOAuthGuard)
  githubAuth() {}

  @ApiOperation({
    summary:
      'Callback de autenticação via GitHub OAuth (valida state e emite código único sem expor JWT na URL)',
  })
  @RateLimit({ limit: 20, ttlSeconds: 60, keyPrefix: 'auth:oauth' })
  @Get('github/callback')
  @UseGuards(GithubOAuthGuard)
  githubAuthCallback(
    @CurrentUser() user: JwtUserPayload,
    @Req() req: RequestWithOAuthContext,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    return this.handleOAuthCallback(user, req, res);
  }

  @ApiOperation({
    summary: 'Troca o código único temporário do callback OAuth por um JWT de sessão',
  })
  @RateLimit({ limit: 10, ttlSeconds: 60, keyPrefix: 'auth:oauth-exchange' })
  @Post('oauth/exchange')
  @HttpCode(HttpStatus.OK)
  exchangeOAuthCode(@Body() dto: OAuthExchangeDto) {
    return this.authService.exchangeOAuthCode(dto.code);
  }

  private async handleOAuthCallback(
    user: JwtUserPayload,
    req: RequestWithOAuthContext,
    res: NodeResponse,
  ) {
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
    res.set('Referrer-Policy', 'no-referrer');

    const redirectBase =
      req.oauthRedirectTarget ?? this.oauthSecurityService.getDefaultRedirectUrl();

    if (redirectBase) {
      const exchangeCode = await this.authService.createOAuthExchangeCode(
        user.id,
      );
      const url = new URL(redirectBase);
      url.searchParams.set('code', exchangeCode);
      res.redirect(url.toString());
      return;
    }

    return this.authService.issueOAuthLogin(user);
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
  @RateLimit({ limit: 10, ttlSeconds: 60, keyPrefix: 'auth:check-email' })
  @Post('check-email')
  @HttpCode(HttpStatus.OK)
  checkEmail(@Body() dto: EmailDto) {
    return this.authService.checkEmail(dto.email);
  }

  @ApiOperation({ summary: 'Envia código de redefinição de senha por email' })
  @RateLimit({
    limit: 3,
    ttlSeconds: 300,
    keyPrefix: 'auth:forgot-password',
    includeEmailFromBody: true,
  })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(@Body() dto: EmailDto) {
    return this.authService.sendForgotPasswordEmail(dto.email);
  }

  @ApiOperation({ summary: 'Valida o código de 6 dígitos enviado por email' })
  @RateLimit({
    limit: 5,
    ttlSeconds: 300,
    keyPrefix: 'auth:verify-code',
    includeEmailFromBody: true,
  })
  @Post('verify-code')
  @HttpCode(HttpStatus.OK)
  verifyCode(@Body() dto: VerifyCodeDto) {
    return this.authService.verifyCode(dto);
  }

  @ApiOperation({ summary: 'Redefine a senha usando código de verificação' })
  @RateLimit({
    limit: 5,
    ttlSeconds: 300,
    keyPrefix: 'auth:reset-password',
    includeEmailFromBody: true,
  })
  @Patch('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }
}
