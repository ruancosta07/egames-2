import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { and, eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { MailService } from '../common/services/mail.service.js';
import type {
  JwtUserPayload,
  OAuthUserProfile,
} from '../common/types/auth.types.js';
import {
  carts,
  type Database,
  oauthAccounts,
  users,
} from '../database/schema.js';
import { UsersService } from '../users/users.service.js';
import {
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyCodeDto,
} from './dto/auth.dto.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly jwtService: JwtService,
  ) {}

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
    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, dto.email))
      .limit(1);

    if (existing) {
      throw new ConflictException('Esse email já está cadastrado');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 12);

    const created = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          name: dto.name,
          email: dto.email,
          password: hashedPassword,
          role: 'client',
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
        });

      await tx.insert(carts).values({ userId: user.id });

      return user;
    });

    await this.mailService.sendWelcomeEmail(created.email, created.name);

    return {
      message: 'Usuário criado com sucesso',
      user: created,
    };
  }

  async login(dto: LoginDto) {
    const [foundUser] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, dto.email))
      .limit(1);

    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    if (!foundUser.password) {
      throw new UnauthorizedException(
        'Esta conta utiliza login via OAuth; entre com Google/GitHub ou defina uma senha',
      );
    }

    const matches = await bcrypt.compare(dto.password, foundUser.password);
    if (!matches) {
      throw new UnauthorizedException('Email ou senha inválidos');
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

  async validateOAuthUser(profile: OAuthUserProfile): Promise<JwtUserPayload> {
    const [existingLink] = await this.db
      .select({
        userId: oauthAccounts.userId,
      })
      .from(oauthAccounts)
      .where(
        and(
          eq(oauthAccounts.provider, profile.provider),
          eq(oauthAccounts.providerAccountId, profile.providerAccountId),
        ),
      )
      .limit(1);

    if (existingLink) {
      const [linkedUser] = await this.db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, existingLink.userId))
        .limit(1);

      if (linkedUser) {
        if (!linkedUser.avatarUrl && profile.avatarUrl) {
          await this.db
            .update(users)
            .set({ avatarUrl: profile.avatarUrl })
            .where(eq(users.id, linkedUser.id));
        }

        return {
          id: linkedUser.id,
          email: linkedUser.email,
          name: linkedUser.name,
          role: linkedUser.role,
        };
      }
    }

    const normalizedEmail = profile.email.trim().toLowerCase();
    let isNewUser = false;

    const userPayload = await this.db.transaction(async (tx) => {
      const [existingByEmail] = await tx
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (existingByEmail) {
        await tx
          .insert(oauthAccounts)
          .values({
            userId: existingByEmail.id,
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
          })
          .onConflictDoNothing();

        if (!existingByEmail.avatarUrl && profile.avatarUrl) {
          await tx
            .update(users)
            .set({ avatarUrl: profile.avatarUrl })
            .where(eq(users.id, existingByEmail.id));
        }

        return {
          id: existingByEmail.id,
          email: existingByEmail.email,
          name: existingByEmail.name,
          role: existingByEmail.role,
        };
      }

      isNewUser = true;
      const [createdUser] = await tx
        .insert(users)
        .values({
          name: profile.name,
          email: normalizedEmail,
          avatarUrl: profile.avatarUrl ?? null,
          role: 'client',
        })
        .returning({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
        });

      await tx.insert(oauthAccounts).values({
        userId: createdUser.id,
        provider: profile.provider,
        providerAccountId: profile.providerAccountId,
      });

      await tx.insert(carts).values({
        userId: createdUser.id,
      });

      return createdUser;
    });

    if (isNewUser) {
      await this.mailService
        .sendWelcomeEmail(userPayload.email, userPayload.name)
        .catch(() => undefined);
    }

    return userPayload;
  }

  async issueOAuthLogin(user: JwtUserPayload) {
    const [foundUser] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        twoStepsAuth: users.twoStepsAuth,
      })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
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
      'Login OAuth realizado com sucesso',
    );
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
        hasPassword: account.hasPassword,
        oauthProviders: account.oauthProviders,
        adress: account.adress,
      },
      cart: account.cart,
      favorites: account.favorites,
      orders: account.orders,
      preferences: account.preferences,
    };
  }

  async checkEmail(email: string) {
    const [foundUser] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!foundUser) {
      throw new BadRequestException('Nenhum usuário com esse email');
    }

    return { message: 'Email confirmado com sucesso' };
  }

  async sendForgotPasswordEmail(email: string) {
    const [foundUser] = await this.db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!foundUser) {
      throw new NotFoundException('Usuário não encontrado');
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.db
      .update(users)
      .set({
        loginToken: code,
        loginTokenExpiresAt: expiresAt,
      })
      .where(eq(users.id, foundUser.id));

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
    const [foundUser] = await this.db
      .select({
        loginToken: users.loginToken,
        loginTokenExpiresAt: users.loginTokenExpiresAt,
      })
      .from(users)
      .where(eq(users.email, dto.email))
      .limit(1);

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
    const [foundUser] = await this.db
      .select({
        id: users.id,
        loginToken: users.loginToken,
        loginTokenExpiresAt: users.loginTokenExpiresAt,
      })
      .from(users)
      .where(eq(users.email, dto.email))
      .limit(1);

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

    await this.db
      .update(users)
      .set({
        password: hashedPassword,
        loginToken: null,
        loginTokenExpiresAt: null,
      })
      .where(eq(users.id, foundUser.id));

    return { message: 'Senha alterada com sucesso' };
  }
}
