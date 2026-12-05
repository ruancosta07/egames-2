import { vi } from 'vitest';
import { BannersController } from './banners.controller.js';

describe('BannersController', () => {
  it('delegates public, admin, create, reorder, update and remove to BannersService', async () => {
    const serviceMock = {
      listPublic: vi.fn().mockResolvedValue([]),
      listAdmin: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({ id: 'b-1' }),
      reorder: vi.fn().mockResolvedValue({ message: 'ok' }),
      update: vi.fn().mockResolvedValue({ id: 'b-1' }),
      remove: vi.fn().mockResolvedValue({ message: 'ok' }),
    };

    const controller = new BannersController(serviceMock as never);

    await controller.listPublic('home_hero');
    expect(serviceMock.listPublic).toHaveBeenCalledWith('home_hero');

    await controller.listAdmin();
    expect(serviceMock.listAdmin).toHaveBeenCalledTimes(1);

    await controller.create({ title: 'Hero', imageUrl: 'https://x.com/a.png' });
    expect(serviceMock.create).toHaveBeenCalledTimes(1);

    await controller.reorder({ items: [{ id: 'b-1', displayOrder: 0 }] });
    expect(serviceMock.reorder).toHaveBeenCalledTimes(1);

    await controller.update('b-1', { title: 'Updated' });
    expect(serviceMock.update).toHaveBeenCalledWith('b-1', { title: 'Updated' }, undefined);

    await controller.remove('b-1');
    expect(serviceMock.remove).toHaveBeenCalledWith('b-1');
  });
});
