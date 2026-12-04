import { Column, Heading, Hr, Row, Section, Text } from 'react-email';
import { EmailLayout } from './components/email-layout.js';

export interface OrderConfirmationItem {
  title: string;
  quantity: number;
  price: string;
}

export interface OrderConfirmationEmailProps {
  customerName: string;
  orderId: string;
  paymentMethod: string;
  orderDate?: string;
  items: OrderConfirmationItem[];
  total: string;
  shipTax?: string;
  installmentsCount?: number;
  installmentAmount?: string;
}

export function OrderConfirmationEmail({
  customerName,
  orderId,
  paymentMethod,
  orderDate,
  items,
  total,
  shipTax,
  installmentsCount,
  installmentAmount,
}: OrderConfirmationEmailProps) {
  return (
    <EmailLayout preview={`Pedido #${orderId.slice(0, 8)} confirmado na Egames`}>
      <Heading className="m-0 mb-2 text-2xl font-bold text-white">
        Pedido confirmado!
      </Heading>
      <Text className="m-0 mb-4 text-sm leading-6 text-[#A1A1AA]">
        Olá, <strong className="text-white">{customerName}</strong>! Recebemos
        a confirmação do seu pedido{' '}
        <span className="font-mono text-[#A855F7]">
          #{orderId.slice(0, 8)}
        </span>
        .
      </Text>

      <Section className="mb-4 rounded-lg border border-[#27272A] bg-[#0F0F12] p-4">
        <Text className="m-0 mb-1 text-xs uppercase tracking-wider text-[#71717A]">
          Resumo dos itens
        </Text>
        <Hr className="my-2 border-[#27272A]" />
        {items.map((item, idx) => (
          <Row key={`${item.title}-${idx}`} className="py-1.5">
            <Column className="text-sm text-[#E4E4E7]">
              {item.quantity}x {item.title}
            </Column>
            <Column className="text-right text-sm font-medium text-white">
              R$ {Number(item.price).toFixed(2)}
            </Column>
          </Row>
        ))}
        <Hr className="my-2 border-[#27272A]" />
        {shipTax ? (
          <Row className="py-1">
            <Column className="text-xs text-[#A1A1AA]">Frete</Column>
            <Column className="text-right text-xs text-[#A1A1AA]">
              R$ {Number(shipTax).toFixed(2)}
            </Column>
          </Row>
        ) : null}
        <Row className="py-1">
          <Column className="text-sm font-bold text-white">Total</Column>
          <Column className="text-right text-base font-bold text-[#A855F7]">
            R$ {Number(total).toFixed(2)}
          </Column>
        </Row>
      </Section>

      <Text className="m-0 text-xs leading-5 text-[#A1A1AA]">
        Forma de pagamento:{' '}
        <strong className="text-white">{paymentMethod}</strong>
        {installmentsCount && installmentsCount > 1 ? (
          <>
            {' '}
            (
            <strong className="text-white">
              {installmentsCount}x
              {installmentAmount
                ? ` de R$ ${Number(installmentAmount).toFixed(2)}`
                : ''}
            </strong>
            )
          </>
        ) : null}
        {orderDate ? (
          <>
            {' '}
            • Previsão de entrega:{' '}
            <strong className="text-white">{orderDate}</strong>
          </>
        ) : null}
      </Text>
    </EmailLayout>
  );
}

OrderConfirmationEmail.PreviewProps = {
  customerName: 'Ruan',
  orderId: '550e8400-e29b-41d4-a716-446655440000',
  paymentMethod: 'Cartão de Crédito',
  orderDate: '20/12/2026',
  items: [
    { title: 'Headset Gamer Redragon Zeus', quantity: 1, price: '249.90' },
    { title: 'Mousepad Speed XL', quantity: 2, price: '59.90' },
  ],
  shipTax: '15.00',
  total: '384.70',
} satisfies OrderConfirmationEmailProps;

export default OrderConfirmationEmail;
