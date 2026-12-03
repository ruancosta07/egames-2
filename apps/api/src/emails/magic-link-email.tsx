import { Button, Heading, Section, Text } from 'react-email';
import { EmailLayout } from './components/email-layout.js';

export type MagicLinkPurpose = 'verify-account' | 'passwordless-login';

export interface MagicLinkEmailProps {
  code: string;
  magicLinkUrl: string;
  name?: string;
  purpose: MagicLinkPurpose;
  expiresInMinutes?: number;
}

export function MagicLinkEmail({
  code,
  magicLinkUrl,
  name,
  purpose,
  expiresInMinutes = 15,
}: MagicLinkEmailProps) {
  const isAccountVerification = purpose === 'verify-account';
  const heading = isAccountVerification
    ? 'Confirme sua conta na Egames'
    : 'Seu link mágico de acesso';
  const intro = isAccountVerification
    ? 'Para validar seu primeiro acesso e ativar sua conta na Egames, clique no botão abaixo ou informe o código de verificação:'
    : 'Você solicitou entrar sem senha na Egames. Clique no botão abaixo para acessar instantaneamente ou informe o código único:';
  const buttonLabel = isAccountVerification
    ? 'Validar conta e entrar'
    : 'Entrar com Magic Link';

  return (
    <EmailLayout
      preview={`Egames: ${isAccountVerification ? 'Valide sua conta' : 'Link mágico de acesso'} — código ${code}`}
    >
      <Heading className="m-0 mb-3 text-2xl font-bold text-white">
        {heading}
      </Heading>
      <Text className="m-0 mb-4 text-sm leading-6 text-[#A1A1AA]">
        {name ? `Olá, ${name}! ` : 'Olá! '}
        {intro}
      </Text>

      <Section className="my-6 text-center">
        <Button
          href={magicLinkUrl}
          className="rounded-lg bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white no-underline"
        >
          {buttonLabel}
        </Button>
      </Section>

      <Text className="m-0 mb-2 text-center text-xs uppercase tracking-wider text-[#71717A]">
        Ou use o código de 6 dígitos
      </Text>

      <Section className="mb-6 rounded-lg border border-[#3F3F46] bg-[#0F0F12] py-5 text-center">
        <Text className="m-0 font-mono text-3xl font-bold tracking-[0.35em] text-[#A855F7]">
          {code}
        </Text>
      </Section>

      <Text className="m-0 mb-2 text-sm leading-6 text-[#A1A1AA]">
        Este link e código são de uso único e expiram em{' '}
        <strong className="text-white">{expiresInMinutes} minutos</strong>.
      </Text>
      <Text className="m-0 text-xs leading-5 text-[#71717A]">
        Se você não solicitou este acesso, ignore este email com segurança.
      </Text>
    </EmailLayout>
  );
}

MagicLinkEmail.PreviewProps = {
  code: '918273',
  magicLinkUrl: 'http://localhost:3000/auth/magic-link/verify?token=exemplo',
  name: 'Ruan',
  purpose: 'verify-account',
  expiresInMinutes: 15,
} satisfies MagicLinkEmailProps;

export default MagicLinkEmail;
