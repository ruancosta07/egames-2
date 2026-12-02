import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import type { UploadedFile } from '../types/auth.types.js';

@Injectable()
export class StorageService {
  private readonly bucketName = 'products_images';
  private client: SupabaseClient | null = null;

  private getClient(): SupabaseClient {
    if (this.client) {
      return this.client;
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      throw new InternalServerErrorException(
        'SUPABASE_URL e SUPABASE_SERVICE_KEY devem estar configuradas',
      );
    }

    this.client = createClient(supabaseUrl, supabaseKey);
    return this.client;
  }

  async uploadProductImages(
    files: UploadedFile[],
    compressToWebp = false,
  ): Promise<string[]> {
    if (!files || files.length === 0) {
      return [];
    }

    const supabase = this.getClient();
    const imageUrls: string[] = [];

    for (const file of files) {
      let buffer = file.buffer;
      let originalname = file.originalname;
      let contentType = file.mimetype;

      if (compressToWebp) {
        buffer = await sharp(file.buffer).webp({ quality: 60 }).toBuffer();
        originalname = originalname.replace(/\.[^/.]+$/, '.webp');
        contentType = 'image/webp';
      }

      const fileName = `${Date.now()}-${originalname}`;
      const arrayBufferImage = Uint8Array.from(buffer).buffer;

      const { error: uploadError } = await supabase.storage
        .from(this.bucketName)
        .upload(fileName, arrayBufferImage, {
          contentType,
          upsert: false,
        });

      if (uploadError) {
        throw new InternalServerErrorException(uploadError.message);
      }

      const { data: imageUrl } = supabase.storage
        .from(this.bucketName)
        .getPublicUrl(fileName);

      imageUrls.push(imageUrl.publicUrl);
    }

    return imageUrls;
  }
}
