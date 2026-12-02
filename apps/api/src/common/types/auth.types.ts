import type { OAuthProvider, UserRole } from '../../users/users.schema.js';

export interface JwtUserPayload {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface OAuthUserProfile {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}

export interface AuthenticatedRequest {
  headers: {
    authorization?: string;
    [key: string]: string | string[] | undefined;
  };
  user?: JwtUserPayload;
}

export interface UploadedFile {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}
