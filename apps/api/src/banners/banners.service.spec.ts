import { BadRequestException, NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import { BannersService } from './banners.service.js';

describe('BannersService', () => {
  const createMocks = () => {
    const repo = {
      findActive: vi.fn(),
      findAllAdmin: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      reorder: vi.fn(),
      delete: vi.fn(),
    };
    const storage = {
      uploadBannerImage: vi.fn(),
      deleteImageByUrl: vi.fn().mockResolvedValue(undefined),
    };
    const service = new BannersService(repo as never, storage as never);
    return { repo, storage, service };
  };

  it('lists active banners filtered by slot', async () => {
    const { repo, service } = createMocks();
    repo.findActive.mockResolvedValue([{ id: 'b-1', title: 'Promo' }]);

    const result = await service.listPublic('home_hero');
    expect(repo.findActive).toHaveBeenCalledWith('home_hero');
    expect(result).toHaveLength(1);
  });

  it('creates banner uploading image to StorageService', async () => {
    const { repo, storage, service } = createMocks();
    storage.uploadBannerImage.mockResolvedValue('https://cdn.example.com/b.webp');
    repo.create.mockResolvedValue({ id: 'b-1', title: 'Black Friday' });

    const result = await service.create(
      { title: 'Black Friday', slot: 'home_hero' },
      { image: [{ buffer: Buffer.from('img'), originalname: 'b.png', mimetype: 'image/png' } as never] },
    );

    expect(storage.uploadBannerImage).toHaveBeenCalledTimes(1);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Black Friday',
        imageUrl: 'https://cdn.example.com/b.webp',
        slot: 'home_hero',
      }),
    );
    expect(result.id).toBe('b-1');
  });

  it('throws BadRequestException when neither imageUrl nor image file is provided', async () => {
    const { service } = createMocks();
    await expect(service.create({ title: 'No Image' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('throws NotFoundException when updating or deleting non-existent banner', async () => {
    const { repo, service } = createMocks();
    repo.findById.mockResolvedValue(undefined);
    repo.delete.mockResolvedValue(undefined);

    await expect(service.update('missing', { title: 'X' })).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.remove('missing')).rejects.toThrow(NotFoundException);
  });

  it('reorders banners via repository', async () => {
    const { repo, service } = createMocks();
    repo.reorder.mockResolvedValue(undefined);

    const res = await service.reorder({
      items: [
        { id: 'b-1', displayOrder: 0 },
        { id: 'b-2', displayOrder: 1 },
      ],
    });
    expect(repo.reorder).toHaveBeenCalledWith([
      { id: 'b-1', displayOrder: 0 },
      { id: 'b-2', displayOrder: 1 },
    ]);
    expect(res.message).toBeDefined();
  });
});
