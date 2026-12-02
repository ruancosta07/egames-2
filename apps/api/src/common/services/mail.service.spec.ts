import { createElement } from 'react';
import { render } from 'react-email';
import { OrderConfirmationEmail } from '../../emails/order-confirmation-email.js';
import { PasswordResetEmail } from '../../emails/password-reset-email.js';
import { WelcomeEmail } from '../../emails/welcome-email.js';

describe('React Email templates', () => {
  it('renders PasswordResetEmail with the verification code', async () => {
    const html = await render(
      createElement(PasswordResetEmail, {
        code: '482910',
        name: 'Ruan',
      }),
    );

    expect(html).toContain('482910');
    expect(html).toContain('Código de recuperação de senha');
  });

  it('renders WelcomeEmail with the user name', async () => {
    const html = await render(
      createElement(WelcomeEmail, {
        name: 'Ruan',
      }),
    );

    expect(html).toContain('Bem-vindo à Egames, Ruan!');
  });

  it('renders OrderConfirmationEmail with items and total', async () => {
    const html = await render(
      createElement(OrderConfirmationEmail, {
        customerName: 'Ruan',
        orderId: '550e8400-e29b-41d4-a716-446655440000',
        paymentMethod: 'PIX',
        items: [{ title: 'Mouse Gamer', quantity: 2, price: '150.00' }],
        total: '300.00',
      }),
    );

    expect(html).toContain('Mouse Gamer');
    expect(html).toContain('300.00');
    expect(html).toContain('PIX');
  });
});
