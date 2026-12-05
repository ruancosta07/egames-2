import type { Job } from 'bullmq';
import { vi } from 'vitest';
import { EmailProcessor } from './email.processor.js';
import type { EmailJobName, EmailJobPayload } from './email.queue.js';

describe('EmailProcessor', () => {
  const createSenderMock = () => ({
    sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
    sendPasswordResetCode: vi.fn().mockResolvedValue(undefined),
    sendMagicLinkEmail: vi.fn().mockResolvedValue(undefined),
    sendOrderConfirmationEmail: vi.fn().mockResolvedValue(undefined),
    sendOrderStatusEmail: vi.fn().mockResolvedValue(undefined),
  });

  it('processes welcome, password_reset, magic_link, order_confirmation and order_status jobs', async () => {
    const senderMock = createSenderMock();
    const processor = new EmailProcessor(senderMock as never);

    await processor.process({
      id: '1',
      name: 'welcome',
      data: { email: 'a@b.com', name: 'Ruan' },
    } as Job<EmailJobPayload, void, EmailJobName>);
    expect(senderMock.sendWelcomeEmail).toHaveBeenCalledWith('a@b.com', 'Ruan');

    await processor.process({
      id: '2',
      name: 'password_reset',
      data: { email: 'a@b.com', code: '999999', name: 'Ruan' },
    } as Job<EmailJobPayload, void, EmailJobName>);
    expect(senderMock.sendPasswordResetCode).toHaveBeenCalledWith(
      'a@b.com',
      '999999',
      'Ruan',
    );

    await processor.process({
      id: '3',
      name: 'magic_link',
      data: {
        email: 'a@b.com',
        code: '123456',
        magicLinkUrl: 'https://egames.com/verify',
        purpose: 'verify-account',
      },
    } as Job<EmailJobPayload, void, EmailJobName>);
    expect(senderMock.sendMagicLinkEmail).toHaveBeenCalledWith('a@b.com', {
      code: '123456',
      magicLinkUrl: 'https://egames.com/verify',
      name: undefined,
      purpose: 'verify-account',
      expiresInMinutes: undefined,
    });

    await processor.process({
      id: '4',
      name: 'order_confirmation',
      data: {
        email: 'a@b.com',
        props: {
          customerName: 'Ruan',
          orderId: 'order-1',
          paymentMethod: 'PIX',
          items: [{ title: 'Mouse', quantity: 1, price: '100.00' }],
          total: '100.00',
        },
      },
    } as Job<EmailJobPayload, void, EmailJobName>);
    expect(senderMock.sendOrderConfirmationEmail).toHaveBeenCalledTimes(1);

    await processor.process({
      id: '5',
      name: 'order_status',
      data: {
        email: 'a@b.com',
        props: {
          customerName: 'Ruan',
          orderId: 'order-1',
          kind: 'shipped',
        },
      },
    } as Job<EmailJobPayload, void, EmailJobName>);
    expect(senderMock.sendOrderStatusEmail).toHaveBeenCalledTimes(1);
  });
});
