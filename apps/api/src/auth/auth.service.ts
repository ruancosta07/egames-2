import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { MailService } from '../common/services/mail.service.js';
import { RedisService } from '../common/services/redis.service.js';
import type {
  JwtUserPayload,
  OAuthUserProfile,
} from '../common/types/auth.types.js';
import type { MagicLinkPurpose } from '../emails/magic-link-email.js';
import { UsersService } from '../users/users.service.js';
import { AuthRepository } from './auth.repository.js';
import {
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyCodeDto,
  VerifyMagicLinkDto,
} from './dto/auth.dto.js';
import { OAuthSecurityService } from './oauth-security.service.js';

const FIRST_LOCKOUT_ATTEMPTS = 3;
const FIRST_LOCKOUT_SECONDS = 5 * 60; // 5 minutos
const SECOND_LOCKOUT_SECONDS = 15 * 60; // 15 minutos
const THIRD_LOCKOUT_SECONDS = 30 * 60; // 30 minutos
const FAILURE_WINDOW_SECONDS = 2 * 60 * 60; // 2 horas
const MAGIC_LINK_TTL_SECONDS = 15 * 60; // 15 minutos
const MAGIC_CODE_MAX_ATTEMPTS = 5;

interface MagicTokenRecord {
  userId: string;
  email: string;
  purpose: MagicLinkPurpose;
  codeHash: string;
  tokenHash: string;
}

interface MagicCodeRecord extends MagicTokenRecord {
  attempts: number;
}

interface LockoutRecord {
  tier: number;
  lockoutSeconds: number;
  lockedUntil: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly authRepository: AuthRepository,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly oauthSecurityService: OAuthSecurityService,
  ) {}

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private sha256(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  private safeHashEqual(hexA: string, hexB: string): boolean {
    const bufA = Buffer.from(hexA, 'hex');
    const bufB = Buffer.from(hexB, 'hex');
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  }

  private passwordLockKey(email: string): string {
    return `auth:pwd:lock:${email}`;
  }

  private passwordFailKey(email: string): string {
    return `auth:pwd:fail:${email}`;
  }

  private passwordTierKey(email: string): string {
    return `auth:pwd:tier:${email}`;
  }

  private magicTokenKey(tokenHash: string): string {
    return `auth:magic:token:${tokenHash}`;
  }

  private magicCodeKey(email: string): string {
    return `auth:magic:code:${email}`;
  }

  private buildMagicLinkUrl(rawToken: string): string {
    const base =
      process.env.MAGIC_LINK_URL?.trim() ||
      (process.env.API_URL?.trim()
        ? `${process.env.API_URL.trim().replace(/\/+$/, '')}/auth/magic-link/verify`
        : `http://localhost:${process.env.PORT ?? 3000}/auth/magic-link/verify`);

    const url = new URL(base);
    url.searchParams.set('token', rawToken);
    return url.toString();
  }

  private async ensureNotPasswordLocked(email: string): Promise<void> {
    const lockKey = this.passwordLockKey(email);
    const lockRaw = await this.redisService.get(lockKey);
    if (!lockRaw) {
      return;
    }

    const ttl = await this.redisService.ttl(lockKey);
    let parsed: Partial<LockoutRecord> = {};
    try {
      parsed = JSON.parse(lockRaw) as Partial<LockoutRecord>;
    } catch {
      // ignore malformed payload
    }

    const remainingSeconds =
      ttl > 0
        ? ttl
        : parsed.lockedUntil
          ? Math.max(1, Math.ceil((parsed.lockedUntil - Date.now()) / 1000))
          : FIRST_LOCKOUT_SECONDS;
    const remainingMinutes = Math.max(1, Math.ceil(remainingSeconds / 60));

    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: `Conta temporariamente bloqueada por excesso de senhas incorretas. Tente novamente em ${remainingMinutes} minuto(s) ou entre usando Magic Link.`,
        retryAfterSeconds: remainingSeconds,
        lockoutTier: parsed.tier ?? 1,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async recordFailedPasswordAttempt(email: string): Promise<never> {
    const tierRaw = await this.redisService.get(this.passwordTierKey(email));
    const currentTier = Number.parseInt(tierRaw ?? '0', 10) || 0;
    const { count: fails } = await this.redisService.incrWithTtl(
      this.passwordFailKey(email),
      FAILURE_WINDOW_SECONDS,
    );

    if (currentTier === 0 && fails < FIRST_LOCKOUT_ATTEMPTS) {
      const remainingAttempts = FIRST_LOCKOUT_ATTEMPTS - fails;
      throw new UnauthorizedException({
        statusCode: HttpStatus.UNAUTHORIZED,
        error: 'Unauthorized',
        message: `Email ou senha inválidos. Você tem mais ${remainingAttempts} tentativa(s) antes do bloqueio de 5 minutos.`,
        remainingAttempts,
      });
    }

    const nextTier = currentTier + 1;
    const lockoutSeconds =
      nextTier === 1
        ? FIRST_LOCKOUT_SECONDS
        : nextTier === 2
          ? SECOND_LOCKOUT_SECONDS
          : THIRD_LOCKOUT_SECONDS;

    const lockoutPayload: LockoutRecord = {
      tier: nextTier,
      lockoutSeconds,
      lockedUntil: Date.now() + lockoutSeconds * 1000,
    };

    await Promise.all([
      this.redisService.set(
        this.passwordLockKey(email),
        JSON.stringify(lockoutPayload),
        lockoutSeconds,
      ),
      this.redisService.set(
        this.passwordTierKey(email),
        String(nextTier),
        FAILURE_WINDOW_SECONDS,
      ),
      this.redisService.del(this.passwordFailKey(email)),
    ]);

    const lockoutMinutes = Math.ceil(lockoutSeconds / 60);
    throw new HttpException(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: `Senha incorreta. Acesso bloqueado por ${lockoutMinutes} minutos.`,
        retryAfterSeconds: lockoutSeconds,
        lockoutTier: nextTier,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async clearPasswordFailures(email: string): Promise<void> {
    await this.redisService.del(
      this.passwordLockKey(email),
      this.passwordFailKey(email),
      this.passwordTierKey(email),
    );
  }

  private async issueMagicLink(
    user: { id: string; email: string; name: string },
    purpose: MagicLinkPurpose,
  ): Promise<void> {
    const normalizedEmail = this.normalizeEmail(user.email);

    // Invalidar eventual magic link anterior do mesmo usuário
    const prevRaw = await this.redisService.get(
      this.magicCodeKey(normalizedEmail),
    );
    if (prevRaw) {
      try {
        const prev = JSON.parse(prevRaw) as Partial<MagicCodeRecord>;
        if (prev.tokenHash) {
          await this.redisService.del(this.magicTokenKey(prev.tokenHash));
        }
      } catch {
        // ignore stale entry
      }
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.sha256(rawToken);
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = this.sha256(`${normalizedEmail}:${code}`);

    const tokenRecord: MagicTokenRecord = {
      userId: user.id,
      email: normalizedEmail,
      purpose,
      codeHash,
      tokenHash,
    };

    const codeRecord: MagicCodeRecord = {
      ...tokenRecord,
      attempts: 0,
    };

    await Promise.all([
      this.redisService.set(
        this.magicTokenKey(tokenHash),
        JSON.stringify(tokenRecord),
        MAGIC_LINK_TTL_SECONDS,
      ),
      this.redisService.set(
        this.magicCodeKey(normalizedEmail),
        JSON.stringify(codeRecord),
        MAGIC_LINK_TTL_SECONDS,
      ),
    ]);

    const magicLinkUrl = this.buildMagicLinkUrl(rawToken);
    await this.mailService.sendMagicLinkEmail(normalizedEmail, {
      code,
      magicLinkUrl,
      name: user.name,
      purpose,
      expiresInMinutes: 15,
    });
  }

  private async buildAuthSession(
    payload: JwtUserPayload,
    twoStepsAuth: boolean,
    message: string,
  ) {
    const [token, cart, favorites] = await Promise.all([
      this.jwtService.signAsync(payload),
      this.usersService.getCart(payload.id),
      this.usersService.getFavorites(payload.id),
    ]);

    return {
      token,
      message,
      user: payload,
      cart,
      favorites,
      preferences: {
        twoStepsAuth,
      },
    };
  }

  async register(dto: RegisterDto) {
    const normalizedEmail = this.normalizeEmail(dto.email);
    const existingId =
      await this.authRepository.findUserIdByEmail(normalizedEmail);
    if (existingId) {
      throw new ConflictException('Esse email já está cadastrado');
    }

    const hashedPassword = dto.password
      ? await bcrypt.hash(dto.password, 12)
      : null;

    const created = await this.authRepository.createUserWithCartAndFavorites({
      name: dto.name,
      email: normalizedEmail,
      password: hashedPassword,
      role: 'client',
      ...(dto.cpf !== undefined && { cpf: dto.cpf }),
      ...(dto.phone !== undefined && { phone: dto.phone }),
    });

    await this.issueMagicLink(created, 'verify-account');

    return {
      message:
        'Usuário criado com sucesso. Enviamos um magic link e código de 6 dígitos para validar sua conta.',
      requiresVerification: true,
      user: created,
    };
  }

  async login(dto: LoginDto) {
    const normalizedEmail = this.normalizeEmail(dto.email);
    await this.ensureNotPasswordLocked(normalizedEmail);

    const foundUser =
      await this.authRepository.findLoginUserByEmail(normalizedEmail);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (!foundUser.password) {
      throw new UnauthorizedException(
        'Esta conta utiliza login sem senha (Magic Link ou OAuth). Solicite um Magic Link ou entre com Google/GitHub.',
      );
    }

    const matches = await bcrypt.compare(dto.password, foundUser.password);
    if (!matches) {
      return this.recordFailedPasswordAttempt(normalizedEmail);
    }

    await this.clearPasswordFailures(normalizedEmail);

    if (!foundUser.emailVerified) {
      throw new ForbiddenException(
        'Conta ainda não validada. Acesse o magic link ou código de 6 dígitos enviado para seu email (ou solicite um reenvio em /auth/resend-verification).',
      );
    }

    const payload: JwtUserPayload = {
      id: foundUser.id,
      email: foundUser.email,
      name: foundUser.name,
      role: foundUser.role,
    };

    return this.buildAuthSession(
      payload,
      foundUser.twoStepsAuth,
      'Usuário logado com sucesso',
    );
  }

  async resendVerificationEmail(email: string) {
    const normalizedEmail = this.normalizeEmail(email);
    const foundUser =
      await this.authRepository.findUserForMagicLinkByEmail(normalizedEmail);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (foundUser.emailVerified) {
      return { message: 'Esta conta já está validada' };
    }

    await this.issueMagicLink(foundUser, 'verify-account');
    return {
      message:
        'Magic link e código de validação reenviados para seu email com sucesso',
      email: foundUser.email,
    };
  }

  async requestMagicLinkLogin(email: string) {
    const normalizedEmail = this.normalizeEmail(email);
    const foundUser =
      await this.authRepository.findUserForMagicLinkByEmail(normalizedEmail);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const purpose: MagicLinkPurpose = foundUser.emailVerified
      ? 'passwordless-login'
      : 'verify-account';
    await this.issueMagicLink(foundUser, purpose);

    return {
      message: 'Magic link e código de acesso enviados para seu email',
      email: foundUser.email,
    };
  }

  async verifyMagicLinkOrCode(dto: VerifyMagicLinkDto) {
    let record: MagicTokenRecord | null = null;

    if (dto.token) {
      const tokenHash = this.sha256(dto.token.trim());
      const raw = await this.redisService.getDel(this.magicTokenKey(tokenHash));
      if (!raw) {
        throw new UnauthorizedException('Magic link inválido ou expirado');
      }

      try {
        record = JSON.parse(raw) as MagicTokenRecord;
      } catch {
        throw new UnauthorizedException('Magic link inválido ou expirado');
      }

      await this.redisService.del(this.magicCodeKey(record.email));
    } else if (dto.email && dto.code) {
      const normalizedEmail = this.normalizeEmail(dto.email);
      const codeKey = this.magicCodeKey(normalizedEmail);
      const raw = await this.redisService.get(codeKey);
      if (!raw) {
        throw new UnauthorizedException('Código inválido ou expirado');
      }

      let stored: MagicCodeRecord;
      try {
        stored = JSON.parse(raw) as MagicCodeRecord;
      } catch {
        throw new UnauthorizedException('Código inválido ou expirado');
      }

      const providedCodeHash = this.sha256(
        `${normalizedEmail}:${dto.code.trim()}`,
      );
      if (!this.safeHashEqual(stored.codeHash, providedCodeHash)) {
        const nextAttempts = (stored.attempts ?? 0) + 1;
        if (nextAttempts >= MAGIC_CODE_MAX_ATTEMPTS) {
          await this.redisService.del(
            codeKey,
            this.magicTokenKey(stored.tokenHash),
          );
          throw new UnauthorizedException(
            'Limite de tentativas do código atingido; solicite um novo magic link',
          );
        }

        const remainingTtl = await this.redisService.ttl(codeKey);
        await this.redisService.set(
          codeKey,
          JSON.stringify({ ...stored, attempts: nextAttempts }),
          remainingTtl > 0 ? remainingTtl : MAGIC_LINK_TTL_SECONDS,
        );
        throw new BadRequestException('Código incorreto');
      }

      await this.redisService.del(
        codeKey,
        this.magicTokenKey(stored.tokenHash),
      );
      record = stored;
    } else {
      throw new BadRequestException(
        'Informe o token do magic link ou email e código de 6 dígitos',
      );
    }

    const foundUser = await this.authRepository.findUserForMagicLinkById(
      record.userId,
    );
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const wasUnverified = !foundUser.emailVerified;
    if (wasUnverified) {
      await this.authRepository.markEmailVerified(foundUser.id);
      await this.mailService
        .sendWelcomeEmail(foundUser.email, foundUser.name)
        .catch(() => undefined);
    }

    await this.clearPasswordFailures(foundUser.email);

    const payload: JwtUserPayload = {
      id: foundUser.id,
      email: foundUser.email,
      name: foundUser.name,
      role: foundUser.role,
    };

    return this.buildAuthSession(
      payload,
      foundUser.twoStepsAuth,
      wasUnverified
        ? 'Conta validada e login realizado com sucesso'
        : 'Login via magic link realizado com sucesso',
    );
  }

  async validateOAuthUser(profile: OAuthUserProfile): Promise<JwtUserPayload> {
    const linkedUser = await this.authRepository.findOAuthLinkedUser(
      profile.provider,
      profile.providerAccountId,
    );

    if (linkedUser) {
      if (!linkedUser.avatarUrl && profile.avatarUrl) {
        await this.authRepository.updateAvatarUrl(
          linkedUser.id,
          profile.avatarUrl,
        );
      }

      return {
        id: linkedUser.id,
        email: linkedUser.email,
        name: linkedUser.name,
        role: linkedUser.role,
      };
    }

    const normalizedEmail = this.normalizeEmail(profile.email);
    const { user: userPayload, isNewUser } =
      await this.authRepository.linkOrCreateOAuthUser({
        ...profile,
        normalizedEmail,
      });

    if (isNewUser) {
      await this.mailService
        .sendWelcomeEmail(userPayload.email, userPayload.name)
        .catch(() => undefined);
    }

    return userPayload;
  }

  async issueOAuthLogin(user: JwtUserPayload) {
    const foundUser = await this.authRepository.findSessionUserById(user.id);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    await this.clearPasswordFailures(foundUser.email);

    const payload: JwtUserPayload = {
      id: foundUser.id,
      email: foundUser.email,
      name: foundUser.name,
      role: foundUser.role,
    };

    return this.buildAuthSession(
      payload,
      foundUser.twoStepsAuth,
      'Login OAuth realizado com sucesso',
    );
  }

  async createOAuthExchangeCode(userId: string): Promise<string> {
    return this.oauthSecurityService.createExchangeCode(userId);
  }

  async exchangeOAuthCode(code: string) {
    const { userId } = await this.oauthSecurityService.consumeExchangeCode(code);
    const foundUser = await this.authRepository.findSessionUserById(userId);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    return this.issueOAuthLogin({
      id: foundUser.id,
      email: foundUser.email,
      name: foundUser.name,
      role: foundUser.role,
    });
  }

  async validateToken(user: JwtUserPayload) {
    const account = await this.usersService.getAccount(user.id);

    return {
      user: {
        id: account.id,
        email: account.email,
        name: account.name,
        avatarUrl: account.avatarUrl,
        role: account.role,
        emailVerified: account.emailVerified,
        hasPassword: account.hasPassword,
        oauthProviders: account.oauthProviders,
        adress: account.adress,
      },
      cart: account.cart,
      favorites: account.favorites,
      lists: account.lists,
      orders: account.orders,
      preferences: account.preferences,
    };
  }

  async checkEmail(email: string) {
    const existingId = await this.authRepository.findUserIdByEmail(email);
    if (!existingId) {
      throw new BadRequestException('Nenhum usuário com esse email');
    }

    return { message: 'Email confirmado com sucesso' };
  }

  async sendForgotPasswordEmail(email: string) {
    const normalizedEmail = this.normalizeEmail(email);
    const foundUser =
      await this.authRepository.findForgotPasswordUserByEmail(normalizedEmail);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.authRepository.saveLoginResetCode(foundUser.id, code, expiresAt);

    await this.mailService.sendPasswordResetCode(
      foundUser.email,
      code,
      foundUser.name,
    );

    return {
      message: 'Email enviado com sucesso',
      email: foundUser.email,
    };
  }

  async verifyCode(dto: VerifyCodeDto) {
    const foundUser = await this.authRepository.findResetCodeUserByEmail(
      dto.email,
    );
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (!foundUser.loginToken || foundUser.loginToken !== dto.code) {
      throw new BadRequestException('Código incorreto');
    }

    if (
      foundUser.loginTokenExpiresAt &&
      foundUser.loginTokenExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Código expirado');
    }

    return { message: 'Código confirmado' };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const normalizedEmail = this.normalizeEmail(dto.email);
    const foundUser =
      await this.authRepository.findResetCodeUserByEmail(normalizedEmail);
    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (!foundUser.loginToken || foundUser.loginToken !== dto.code) {
      throw new BadRequestException('Código incorreto');
    }

    if (
      foundUser.loginTokenExpiresAt &&
      foundUser.loginTokenExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Código expirado');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 12);
    await this.authRepository.updatePasswordAndClearResetCode(
      foundUser.id,
      hashedPassword,
    );
    await this.clearPasswordFailures(normalizedEmail);

    return { message: 'Senha alterada com sucesso' };
  }
}
