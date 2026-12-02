import { Heading, Section, Text } from 'react-email';
import { EmailLayout } from './components/email-layout.js';

export interface PasswordResetEmailProps {
  code: string;
  name?: string;
  expiresInMinutes?: number;
}

export function PasswordResetEmail({
  code,
  name,
  expiresInMinutes = 15,
}: PasswordResetEmailProps) {
  return (
    <EmailLayout preview={`Seu código de verificação Egames: ${code}`}>
      <Heading className="m-0 mb-3 text-2xl font-bold text-white">
        Código de recuperação de senha
      </Heading>
      <Text className="m-0 mb-4 text-sm leading-6 text-[#A1A1AA]">
        {name ? `Olá, ${name}! ` : 'Olá! '}
        Você está recebendo este email porque solicitou a redefinição da sua
        senha na Egames. Use o código abaixo para continuar:
      </Text>

      <Section className="my-6 rounded-lg border border-[#3F3F46] bg-[#0F0F12] py-5 text-center">
        <Text className="m-0 font-mono text-3xl font-bold tracking-[0.35em] text-[#A855F7]">
          {code}
        </Text>
      </Section>

      <Text className="m-0 mb-2 text-sm leading-6 text-[#A1A1AA]">
        Este código é válido por{' '}
        <strong className="text-white">{expiresInMinutes} minutos</strong>.
      </Text>
      <Text className="m-0 text-xs leading-5 text-[#71717A]">
        Se você não solicitou a recuperação de senha, ignore este email com
        segurança.
      </Text>
    </EmailLayout>
  );
}

PasswordResetEmail.PreviewProps = {
  code: '482910',
  name: 'Ruan',
  expiresInMinutes: 15,
} satisfies PasswordResetEmailProps;

export default PasswordResetEmail;
