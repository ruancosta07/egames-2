import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import sharp from 'sharp';
import type { UploadedFile } from '../types/auth.types.js';

@Injectable()
export class StorageService {
  private client: S3Client | null = null;

  private getConfig() {
    const accountId = process.env.R2_ACCOUNT_ID;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const bucketName = process.env.R2_BUCKET_NAME ?? 'egames';
    const publicUrl = process.env.R2_PUBLIC_URL?.replace(/\/+$/, '');

    if (!accountId || !accessKeyId || !secretAccessKey || !publicUrl) {
      throw new InternalServerErrorException(
        'R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_PUBLIC_URL devem estar configuradas',
      );
    }

    return { accountId, accessKeyId, secretAccessKey, bucketName, publicUrl };
  }

  private getClient(): S3Client {
    if (this.client) {
      return this.client;
    }

    const { accountId, accessKeyId, secretAccessKey } = this.getConfig();

    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });

    return this.client;
  }

  private async uploadFile(
    file: UploadedFile,
    keyPrefix: string,
    compressToWebp: boolean,
    quality: number,
  ): Promise<string> {
    const { bucketName, publicUrl } = this.getConfig();
    const client = this.getClient();

    let buffer = file.buffer;
    let originalname = file.originalname;
    let contentType = file.mimetype;

    if (compressToWebp) {
      buffer = await sharp(file.buffer).webp({ quality }).toBuffer();
      originalname = originalname.replace(/\.[^/.]+$/, '.webp');
      contentType = 'image/webp';
    }

    const key = `${keyPrefix}${Date.now()}-${originalname}`;

    await client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      }),
    );

    return `${publicUrl}/${key}`;
  }

  async uploadProductImages(
    files: UploadedFile[],
    compressToWebp = false,
  ): Promise<string[]> {
    if (!files || files.length === 0) {
      return [];
    }

    const imageUrls: string[] = [];
    for (const file of files) {
      const url = await this.uploadFile(file, 'products/', compressToWebp, 60);
      imageUrls.push(url);
    }

    return imageUrls;
  }

  async uploadBannerImage(
    file: UploadedFile,
    compressToWebp = true,
  ): Promise<string> {
    return this.uploadFile(file, 'banners/', compressToWebp, 80);
  }

  async deleteImageByUrl(fileUrl: string): Promise<void> {
    const { bucketName, publicUrl } = this.getConfig();
    const prefix = `${publicUrl}/`;

    if (!fileUrl.startsWith(prefix)) {
      return;
    }

    const key = fileUrl.slice(prefix.length);
    if (!key) {
      return;
    }

    await this.getClient().send(
      new DeleteObjectCommand({
        Bucket: bucketName,
        Key: key,
      }),
    );
  }
}
