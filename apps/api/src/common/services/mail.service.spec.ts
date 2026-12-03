import { createElement } from 'react';
import { render } from 'react-email';
import { MagicLinkEmail } from '../../emails/magic-link-email.js';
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

  it('renders MagicLinkEmail for account verification and passwordless login', async () => {
    const verifyHtml = await render(
      createElement(MagicLinkEmail, {
        code: '918273',
        magicLinkUrl: 'http://localhost:3000/auth/magic-link/verify?token=abc',
        name: 'Ruan',
        purpose: 'verify-account',
      }),
    );
    expect(verifyHtml).toContain('Confirme sua conta na Egames');
    expect(verifyHtml).toContain('918273');
    expect(verifyHtml).toContain(
      'http://localhost:3000/auth/magic-link/verify?token=abc',
    );

    const loginHtml = await render(
      createElement(MagicLinkEmail, {
        code: '112233',
        magicLinkUrl: 'http://localhost:3000/auth/magic-link/verify?token=xyz',
        name: 'Ruan',
        purpose: 'passwordless-login',
      }),
    );
    expect(loginHtml).toContain('Seu link mágico de acesso');
    expect(loginHtml).toContain('112233');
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
