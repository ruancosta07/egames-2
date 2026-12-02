import type { ReactNode } from 'react';
import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Img,
  Preview,
  Section,
  Tailwind,
  Text,
  pixelBasedPreset,
} from 'react-email';

interface EmailLayoutProps {
  preview: string;
  children: ReactNode;
}

const LOGO_URL =
  'https://dpvbxbfpfnahmtbhcadf.supabase.co/storage/v1/object/public/products_images/game-controller%20(1).svg';

export function EmailLayout({ preview, children }: EmailLayoutProps) {
  return (
    <Html lang="pt-BR">
      <Head />
      <Preview>{preview}</Preview>
      <Tailwind config={{ presets: [pixelBasedPreset] }}>
        <Body className="bg-[#0F0F12] font-sans text-[#E4E4E7] m-0 py-10 px-4">
          <Container className="mx-auto max-w-[560px]">
            <Section className="mb-6 text-center">
              <Img
                src={LOGO_URL}
                alt="Egames"
                width={44}
                height={44}
                className="mx-auto"
              />
              <Text className="m-0 mt-2 text-lg font-bold tracking-wide text-white">
                EGAMES
              </Text>
            </Section>

            <Section className="rounded-xl border border-[#27272A] bg-[#18181B] p-8">
              {children}
              <Hr className="my-6 border-[#27272A]" />
              <Text className="m-0 text-xs leading-5 text-[#71717A]">
                Egames Ecommerce Gamer — Este é um email automático, por favor
                não responda diretamente.
              </Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}
