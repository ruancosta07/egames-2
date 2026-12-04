import { Heading, Section, Text } from 'react-email';
import { EmailLayout } from './components/email-layout.js';

export type OrderStatusEmailKind = 'payment_failed' | 'refunded' | 'shipped';

export interface OrderStatusEmailProps {
  customerName: string;
  orderId: string;
  kind: OrderStatusEmailKind;
  reason?: string;
  refundedAmount?: string;
  trackingCode?: string;
}

const STATUS_COPY: Record<
  OrderStatusEmailKind,
  { preview: string; heading: string; message: string }
> = {
  payment_failed: {
    preview: 'Pagamento não concluído na Egames',
    heading: 'Pagamento não concluído',
    message:
      'Não foi possível concluir o pagamento do seu pedido e os itens reservados retornaram ao estoque.',
  },
  refunded: {
    preview: 'Reembolso processado na Egames',
    heading: 'Reembolso processado',
    message: 'O reembolso referente ao seu pedido foi processado via Stripe.',
  },
  shipped: {
    preview: 'Seu pedido foi enviado - Egames',
    heading: 'Pedido enviado!',
    message: 'Seu pedido já foi despachado e está a caminho.',
  },
};

export function OrderStatusEmail({
  customerName,
  orderId,
  kind,
  reason,
  refundedAmount,
  trackingCode,
}: OrderStatusEmailProps) {
  const copy = STATUS_COPY[kind];

  return (
    <EmailLayout preview={`${copy.preview} (#${orderId.slice(0, 8)})`}>
      <Heading className="m-0 mb-2 text-2xl font-bold text-white">
        {copy.heading}
      </Heading>
      <Text className="m-0 mb-4 text-sm leading-6 text-[#A1A1AA]">
        Olá, <strong className="text-white">{customerName}</strong>!{' '}
        {copy.message} Pedido:{' '}
        <span className="font-mono text-[#A855F7]">
          #{orderId.slice(0, 8)}
        </span>
        .
      </Text>

      {reason || refundedAmount || trackingCode ? (
        <Section className="mb-4 rounded-lg border border-[#27272A] bg-[#0F0F12] p-4">
          {refundedAmount ? (
            <Text className="m-0 mb-1 text-sm text-[#E4E4E7]">
              Valor reembolsado:{' '}
              <strong className="text-[#A855F7]">
                R$ {Number(refundedAmount).toFixed(2)}
              </strong>
            </Text>
          ) : null}
          {trackingCode ? (
            <Text className="m-0 mb-1 text-sm text-[#E4E4E7]">
              Código de rastreio:{' '}
              <strong className="font-mono text-[#A855F7]">
                {trackingCode}
              </strong>
            </Text>
          ) : null}
          {reason ? (
            <Text className="m-0 text-xs text-[#A1A1AA]">Motivo: {reason}</Text>
          ) : null}
        </Section>
      ) : null}
    </EmailLayout>
  );
}

OrderStatusEmail.PreviewProps = {
  customerName: 'Ruan',
  orderId: '550e8400-e29b-41d4-a716-446655440000',
  kind: 'shipped',
  trackingCode: 'BR123456789SP',
} satisfies OrderStatusEmailProps;

export default OrderStatusEmail;
