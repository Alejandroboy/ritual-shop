import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AssetsService } from './assets.service';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { OrdersItemsService } from '../orders/orders-items/orders-items.service';
import { EmailService } from '../email/email.service';
import { TelegramService } from '../notifications/telegram/telegram.service';
import { MaxService } from '../notifications/max/max.service';
import { PhotoAiService } from '../integrations/photo-ai/photo-ai.service';

describe('AssetsService.startPhotoAi', () => {
  let prisma: {
    orderItem: { findFirst: jest.Mock };
    orderItemAsset: { findFirst: jest.Mock };
  };
  let photoAi: { enqueueOriginalPhoto: jest.Mock };
  let service: AssetsService;

  beforeEach(() => {
    prisma = {
      orderItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'item-1' }),
      },
      orderItemAsset: {
        findFirst: jest.fn(),
      },
    };
    photoAi = {
      enqueueOriginalPhoto: jest.fn().mockResolvedValue({
        enqueued: true,
        jobId: 'photo-ai-asset-1',
      }),
    };

    service = new AssetsService(
      prisma as unknown as PrismaService,
      {} as S3Service,
      {} as OrdersItemsService,
      {} as EmailService,
      {} as TelegramService,
      {} as MaxService,
      photoAi as unknown as PhotoAiService,
    );
  });

  it('throws NotFound when item does not belong to order', async () => {
    prisma.orderItem.findFirst.mockResolvedValue(null);

    await expect(
      service.startPhotoAi('order-1', 'item-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(photoAi.enqueueOriginalPhoto).not.toHaveBeenCalled();
  });

  it('throws NotFound when ORIGINAL photo is missing', async () => {
    prisma.orderItemAsset.findFirst.mockResolvedValue(null);

    await expect(service.startPhotoAi('order-1', 'item-1')).rejects.toThrow(
      'ORIGINAL photo not found for this item',
    );
    expect(photoAi.enqueueOriginalPhoto).not.toHaveBeenCalled();
  });

  it('throws BadRequest when ORIGINAL is not an image', async () => {
    prisma.orderItemAsset.findFirst.mockResolvedValue({
      id: 'asset-1',
      contentType: 'application/pdf',
    });

    await expect(
      service.startPhotoAi('order-1', 'item-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(photoAi.enqueueOriginalPhoto).not.toHaveBeenCalled();
  });

  it('enqueues with trimmed promptHint and force=true', async () => {
    prisma.orderItemAsset.findFirst.mockResolvedValue({
      id: 'asset-1',
      contentType: 'image/jpeg',
    });

    const result = await service.startPhotoAi('order-1', 'item-1', {
      promptHint: '  убери пятна  ',
    });

    expect(photoAi.enqueueOriginalPhoto).toHaveBeenCalledWith({
      assetId: 'asset-1',
      orderId: 'order-1',
      itemId: 'item-1',
      promptHint: 'убери пятна',
      force: true,
    });
    expect(result).toEqual({
      ok: true,
      assetId: 'asset-1',
      enqueued: true,
      jobId: 'photo-ai-asset-1',
    });
  });

  it('passes null promptHint when blank', async () => {
    prisma.orderItemAsset.findFirst.mockResolvedValue({
      id: 'asset-1',
      contentType: 'image/png',
    });

    await service.startPhotoAi('order-1', 'item-1', { promptHint: '   ' });

    expect(photoAi.enqueueOriginalPhoto).toHaveBeenCalledWith(
      expect.objectContaining({ promptHint: null, force: true }),
    );
  });
});
