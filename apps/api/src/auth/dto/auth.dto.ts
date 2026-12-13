import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  MinLength,
} from 'class-validator';
import {
  IsCpf,
  IsPhone,
  normalizeDigits,
} from '../../common/validators/brazilian-documents.validator.js';

export class RegisterDto {
  @ApiProperty({ example: 'Ruan Costa' })
  @IsString()
  @MinLength(3)
  name: string;

  @ApiProperty({ example: 'ruan@example.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({
    example: 'senhaSegura123',
    description:
      'Opcional: omita para criar conta 100% passwordless (acesso via Magic Link/código)',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  @ApiPropertyOptional({ example: '12345678909' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeDigits(value) : value,
  )
  @IsCpf()
  cpf?: string;

  @ApiPropertyOptional({ example: '11999998888' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizeDigits(value) : value,
  )
  @IsPhone()
  phone?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'ruan@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'senhaSegura123' })
  @IsString()
  password: string;
}

export class EmailDto {
  @ApiProperty({ example: 'ruan@example.com' })
  @IsEmail()
  email: string;
}

export class VerifyCodeDto {
  @ApiProperty({ example: 'ruan@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code: string;
}

export class VerifyMagicLinkDto {
  @ApiPropertyOptional({
    example: 'opaque-magic-token-here',
    description: 'Token recebido no Magic Link por email',
  })
  @IsOptional()
  @IsString()
  @MinLength(16)
  token?: string;

  @ApiPropertyOptional({
    example: 'ruan@example.com',
    description: 'Email do usuário (obrigatório quando validar pelo código)',
  })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({
    example: '123456',
    description: 'Código de 6 dígitos enviado junto do Magic Link',
  })
  @IsOptional()
  @IsString()
  @Length(6, 6)
  code?: string;
}

export class OAuthExchangeDto {
  @ApiProperty({
    example: 'one-time-exchange-code',
    description: 'Código único temporário retornado no redirect do OAuth',
  })
  @IsString()
  @MinLength(16)
  code: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'ruan@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code: string;

  @ApiProperty({ example: 'novaSenha123' })
  @IsString()
  @MinLength(8)
  password: string;
}
