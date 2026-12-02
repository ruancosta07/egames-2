import { Button, Heading, Section, Text } from 'react-email';
import { EmailLayout } from './components/email-layout.js';

export interface WelcomeEmailProps {
  name: string;
  storeUrl?: string;
}

export function WelcomeEmail({
  name,
  storeUrl = 'https://ruancosta-egames-2.vercel.app',
}: WelcomeEmailProps) {
  return (
    <EmailLayout preview={`Bem-vindo à Egames, ${name}!`}>
      <Heading className="m-0 mb-3 text-2xl font-bold text-white">
        Bem-vindo à Egames, {name}!
      </Heading>
      <Text className="m-0 mb-4 text-sm leading-6 text-[#A1A1AA]">
        Sua conta foi criada com sucesso. Agora você pode explorar periféricos,
        hardwares e setups gamers, salvar seus favoritos e acompanhar seus
        pedidos em um só lugar.
      </Text>

      <Section className="my-6 text-center">
        <Button
          href={storeUrl}
          className="rounded-lg bg-[#7C3AED] px-6 py-3 text-sm font-semibold text-white no-underline"
        >
          Explorar a loja
        </Button>
      </Section>

      <Text className="m-0 text-xs leading-5 text-[#71717A]">
        Bons jogos e boas compras!
      </Text>
    </EmailLayout>
  );
}

WelcomeEmail.PreviewProps = {
  name: 'Ruan',
  storeUrl: 'https://ruancosta-egames-2.vercel.app',
} satisfies WelcomeEmailProps;

export default WelcomeEmail;
