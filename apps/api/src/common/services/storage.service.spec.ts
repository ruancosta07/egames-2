import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sendMock = vi.fn().mockResolvedValue({});

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    send = sendMock;
  },
  PutObjectCommand: class {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  },
  DeleteObjectCommand: class {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  },
}));

import { InternalServerErrorException } from '@nestjs/common';
import { StorageService } from './storage.service.js';

describe('StorageService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      R2_ACCOUNT_ID: 'acc_123',
      R2_ACCESS_KEY_ID: 'key_123',
      R2_SECRET_ACCESS_KEY: 'secret_123',
      R2_BUCKET_NAME: 'egames',
      R2_PUBLIC_URL: 'https://cdn.egames.dev',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('throws InternalServerErrorException when R2 env vars are missing', async () => {
    delete process.env.R2_ACCOUNT_ID;
    const service = new StorageService();

    await expect(
      service.uploadProductImages([
        {
          originalname: 'mouse.png',
          mimetype: 'image/png',
          buffer: Buffer.from('img'),
        },
      ]),
    ).rejects.toThrow(InternalServerErrorException);
  });

  it('uploads product images to R2 and returns public URLs', async () => {
    const service = new StorageService();
    const urls = await service.uploadProductImages([
      {
        originalname: 'mouse.png',
        mimetype: 'image/png',
        buffer: Buffer.from('img'),
      },
    ]);

    expect(sendMock).toHaveBeenCalledTimes(1);
    const cmd = sendMock.mock.calls[0][0] as {
      input: { Bucket: string; Key: string; ContentType: string };
    };
    expect(cmd.input.Bucket).toBe('egames');
    expect(cmd.input.Key).toMatch(/^products\/\d+-mouse\.png$/);
    expect(cmd.input.ContentType).toBe('image/png');
    expect(urls[0]).toMatch(/^https:\/\/cdn\.egames\.dev\/products\/\d+-mouse\.png$/);
  });

  it('deletes an image from R2 when URL matches R2_PUBLIC_URL', async () => {
    const service = new StorageService();
    await service.deleteImageByUrl('https://cdn.egames.dev/banners/hero.webp');

    expect(sendMock).toHaveBeenCalledTimes(1);
    const cmd = sendMock.mock.calls[0][0] as {
      input: { Bucket: string; Key: string };
    };
    expect(cmd.input).toEqual({
      Bucket: 'egames',
      Key: 'banners/hero.webp',
    });
  });

  it('ignores deleteImageByUrl when URL does not match R2_PUBLIC_URL', async () => {
    const service = new StorageService();
    await service.deleteImageByUrl('https://other.domain.com/banners/hero.webp');

    expect(sendMock).not.toHaveBeenCalled();
  });
});
