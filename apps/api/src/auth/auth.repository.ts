import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type {
  JwtUserPayload,
  OAuthUserProfile,
} from '../common/types/auth.types.js';
import {
  carts,
  type Database,
  favorites,
  oauthAccounts,
  type OAuthProvider,
  users,
} from '../database/schema.js';

@Injectable()
export class AuthRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  async findJwtUser(
    id?: string,
    email?: string,
  ): Promise<JwtUserPayload | null> {
    const condition = id
      ? eq(users.id, id)
      : email
        ? eq(users.email, this.normalizeEmail(email))
        : undefined;

    if (!condition) {
      return null;
    }

    const [foundUser] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
      })
      .from(users)
      .where(condition)
      .limit(1);

    return foundUser ?? null;
  }

  async findUserIdByEmail(email: string): Promise<string | null> {
    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, this.normalizeEmail(email)))
      .limit(1);

    return existing?.id ?? null;
  }

  async findLoginUserByEmail(email: string) {
    const [foundUser] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, this.normalizeEmail(email)))
      .limit(1);

    return foundUser ?? null;
  }

  async createUserWithCartAndFavorites(data: {
    name: string;
    email: string;
    password: string | null;
    role: 'client' | 'admin';
    cpf?: string;
    phone?: string;
  }): Promise<JwtUserPayload & { emailVerified: boolean }> {
    const normalizedEmail = this.normalizeEmail(data.email);

    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          name: data.name,
          email: normalizedEmail,
          password: data.password,
          role: data.role,
          ...(data.cpf !== undefined && { cpf: data.cpf }),
          ...(data.phone !== undefined && { phone: data.phone }),
          emailVerified: false,
          emailVerifiedAt: null,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          emailVerified: users.emailVerified,
        });

      await tx.insert(carts).values({ userId: user.id });
      await tx.insert(favorites).values({ userId: user.id });

      return user;
    });
  }

  async findUserForMagicLinkByEmail(email: string) {
    const [foundUser] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        twoStepsAuth: users.twoStepsAuth,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.email, this.normalizeEmail(email)))
      .limit(1);

    return foundUser ?? null;
  }

  async findUserForMagicLinkById(userId: string) {
    const [foundUser] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        twoStepsAuth: users.twoStepsAuth,
        emailVerified: users.emailVerified,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return foundUser ?? null;
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({
        emailVerified: true,
        emailVerifiedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }

  async findOAuthLinkedUser(
    provider: OAuthProvider,
    providerAccountId: string,
  ) {
    const [existingLink] = await this.db
      .select({ userId: oauthAccounts.userId })
      .from(oauthAccounts)
      .where(
        and(
          eq(oauthAccounts.provider, provider),
          eq(oauthAccounts.providerAccountId, providerAccountId),
        ),
      )
      .limit(1);

    if (!existingLink) {
      return null;
    }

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

    return linkedUser ?? null;
  }

  async updateAvatarUrl(userId: string, avatarUrl: string): Promise<void> {
    await this.db.update(users).set({ avatarUrl }).where(eq(users.id, userId));
  }

  async linkOrCreateOAuthUser(
    profile: OAuthUserProfile & { normalizedEmail: string },
  ): Promise<{ user: JwtUserPayload; isNewUser: boolean }> {
    let isNewUser = false;

    const user = await this.db.transaction(async (tx) => {
      const [existingByEmail] = await tx
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          avatarUrl: users.avatarUrl,
          emailVerified: users.emailVerified,
        })
        .from(users)
        .where(eq(users.email, profile.normalizedEmail))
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

        const updates: {
          avatarUrl?: string;
          emailVerified?: boolean;
          emailVerifiedAt?: Date;
        } = {};
        if (!existingByEmail.avatarUrl && profile.avatarUrl) {
          updates.avatarUrl = profile.avatarUrl;
        }
        if (!existingByEmail.emailVerified) {
          updates.emailVerified = true;
          updates.emailVerifiedAt = new Date();
        }
        if (Object.keys(updates).length > 0) {
          await tx
            .update(users)
            .set(updates)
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
          email: profile.normalizedEmail,
          avatarUrl: profile.avatarUrl ?? null,
          role: 'client',
          emailVerified: true,
          emailVerifiedAt: new Date(),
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

      await tx.insert(favorites).values({
        userId: createdUser.id,
      });

      return createdUser;
    });

    return { user, isNewUser };
  }

  async findSessionUserById(userId: string) {
    const [foundUser] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        twoStepsAuth: users.twoStepsAuth,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return foundUser ?? null;
  }

  async findForgotPasswordUserByEmail(email: string) {
    const [foundUser] = await this.db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.email, this.normalizeEmail(email)))
      .limit(1);

    return foundUser ?? null;
  }

  async saveLoginResetCode(
    userId: string,
    code: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.db
      .update(users)
      .set({
        loginToken: code,
        loginTokenExpiresAt: expiresAt,
      })
      .where(eq(users.id, userId));
  }

  async findResetCodeUserByEmail(email: string) {
    const [foundUser] = await this.db
      .select({
        id: users.id,
        loginToken: users.loginToken,
        loginTokenExpiresAt: users.loginTokenExpiresAt,
      })
      .from(users)
      .where(eq(users.email, this.normalizeEmail(email)))
      .limit(1);

    return foundUser ?? null;
  }

  async updatePasswordAndClearResetCode(
    userId: string,
    hashedPassword: string,
  ): Promise<void> {
    await this.db
      .update(users)
      .set({
        password: hashedPassword,
        loginToken: null,
        loginTokenExpiresAt: null,
      })
      .where(eq(users.id, userId));
  }
}
