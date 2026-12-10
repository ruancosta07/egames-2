import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sendMock = vi.fn().mockResolvedValue({ MessageId: 'ses-msg-1' });

vi.mock('@aws-sdk/client-ses', () => ({
  SESClient: class {
    send = sendMock;
  },
  SendEmailCommand: class {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  },
}));

import { EmailSenderService } from './email-sender.service.js';

describe('EmailSenderService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('skips sending when AWS SES credentials are not configured', async () => {
    delete process.env.AWS_ACCESS_KEY_ID;
    delete process.env.AWS_SECRET_ACCESS_KEY;

    const service = new EmailSenderService();
    await service.sendWelcomeEmail('user@example.com', 'Ruan');

    expect(sendMock).not.toHaveBeenCalled();
  });

  it('sends rendered React Email via AWS SES SendEmailCommand when configured', async () => {
    process.env.AWS_ACCESS_KEY_ID = 'test-key';
    process.env.AWS_SECRET_ACCESS_KEY = 'test-secret';
    process.env.AWS_REGION = 'us-east-1';
    process.env.EMAIL_FROM = 'noreply@egames.dev';

    const service = new EmailSenderService();
    await service.sendWelcomeEmail('user@example.com', 'Ruan');

    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0][0] as {
      input: {
        Source: string;
        Destination: { ToAddresses: string[] };
        Message: {
          Subject: { Data: string };
          Body: { Html: { Data: string }; Text: { Data: string } };
        };
      };
    };
    expect(command.input.Source).toBe('Egames <noreply@egames.dev>');
    expect(command.input.Destination.ToAddresses).toEqual(['user@example.com']);
    expect(command.input.Message.Subject.Data).toBe('Bem-vindo à Egames!');
    expect(command.input.Message.Body.Html.Data).toContain('Ruan');
    expect(command.input.Message.Body.Text.Data).toContain('RUAN');
  });
});
