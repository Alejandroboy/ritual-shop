import { PhotoAiProcessor } from './photo-ai.processor';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
import { EmailService } from '../../email/email.service';
import { TelegramService } from '../../notifications/telegram/telegram.service';
import { SpeshuService } from '../speshu/speshu.service';

describe('PhotoAiProcessor', () => {
  const jobData = {
    assetId: 'asset-1',
    orderId: 'order-1',
    itemId: 'item-1',
  };

  let prisma: {
    orderItemAsset: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      deleteMany: jest.Mock;
    };
    orderItem: {
      update: jest.Mock;
    };
    discussComment: {
      findFirst: jest.Mock;
    };
    order: {
      findUnique: jest.Mock;
    };
  };
  let s3: {
    getObject: jest.Mock;
    makeKey: jest.Mock;
    putObject: jest.Mock;
    generateThumb: jest.Mock;
    deleteObject: jest.Mock;
  };
  let speshu: {
    enabled: boolean;
    uploadFile: jest.Mock;
    writeEnhancementPrompt: jest.Mock;
    enhanceWithGrok: jest.Mock;
    upscaleImage: jest.Mock;
    downloadFile: jest.Mock;
  };
  let email: { photoPreviewReady: jest.Mock };
  let telegram: { photoPreviewReady: jest.Mock };
  let max: { photoPreviewReady: jest.Mock };
  let processor: PhotoAiProcessor;

  const sourceAsset = {
    id: 'asset-1',
    orderItemId: 'item-1',
    stage: 'ORIGINAL',
    key: 'orders/2026-12/ZO66/items/item-1/photo.jpg',
    contentType: 'image/jpeg',
    originalName: 'photo.jpg',
    fileName: 'photo.jpg',
    orderItem: {
      order: {
        id: 'order-1',
        orderNumber: 'ZO66-20261208-0001',
        createdAt: new Date('2026-12-08T00:00:00.000Z'),
      },
    },
  };

  beforeEach(() => {
    process.env.S3_BUCKET = 'test-bucket';
    process.env.PUBLIC_WEB_URL = 'https://ritual.example';

    prisma = {
      orderItemAsset: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      orderItem: {
        update: jest.fn().mockResolvedValue({}),
      },
      discussComment: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          customerEmail: 'client@example.com',
          customer: {
            email: 'client@example.com',
            telegramChatId: 'tg-1',
            notifyChannel: 'TELEGRAM',
          },
        }),
      },
    };

    s3 = {
      getObject: jest.fn().mockResolvedValue(Buffer.from('original-bytes')),
      makeKey: jest
        .fn()
        .mockReturnValueOnce('orders/preview-key.png')
        .mockReturnValueOnce('orders/upscaled-key.png'),
      putObject: jest.fn().mockResolvedValue(undefined),
      generateThumb: jest.fn().mockResolvedValue('orders/thumb.png'),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    };

    speshu = {
      enabled: true,
      uploadFile: jest
        .fn()
        .mockResolvedValue('https://cdn.speshu/original.jpg'),
      writeEnhancementPrompt: jest
        .fn()
        .mockResolvedValue('enhance face details naturally'),
      enhanceWithGrok: jest
        .fn()
        .mockResolvedValue('https://cdn.speshu/enhanced.png'),
      upscaleImage: jest
        .fn()
        .mockResolvedValue('https://cdn.speshu/upscaled.png'),
      downloadFile: jest
        .fn()
        .mockResolvedValueOnce({
          buffer: Buffer.from('preview-bytes'),
          contentType: 'image/png',
        })
        .mockResolvedValueOnce({
          buffer: Buffer.from('upscaled-bytes'),
          contentType: 'image/png',
        }),
    };

    email = {
      photoPreviewReady: jest.fn().mockResolvedValue(undefined),
    };
    telegram = {
      photoPreviewReady: jest.fn().mockResolvedValue(undefined),
    };
    max = {
      photoPreviewReady: jest.fn().mockResolvedValue(undefined),
    };

    processor = new PhotoAiProcessor(
      prisma as unknown as PrismaService,
      s3 as unknown as S3Service,
      speshu as unknown as SpeshuService,
      email as unknown as EmailService,
      telegram as unknown as TelegramService,
      max as any,
    );
  });

  function job(data = jobData) {
    return { id: 'job-1', data } as any;
  }

  it('skips when SpeShu is disabled', async () => {
    speshu.enabled = false;

    await processor.process(job());

    expect(prisma.orderItemAsset.findFirst).not.toHaveBeenCalled();
  });

  it('skips processing when PROCESSED and UPSCALED already exist but ensures discuss message', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce({ id: 'processed-1', key: 'p.png' })
      .mockResolvedValueOnce({ id: 'upscaled-1' });

    await processor.process(job());

    expect(prisma.orderItemAsset.findFirst).toHaveBeenCalledTimes(2);
    expect(speshu.uploadFile).not.toHaveBeenCalled();
    expect(prisma.orderItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          discussComments: {
            create: {
              text: 'Превью фото готово',
              userName: 'Администратор',
            },
          },
        }),
      }),
    );
    expect(email.photoPreviewReady).not.toHaveBeenCalled();
  });

  it('skips non-ORIGINAL assets', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...sourceAsset, stage: 'RETOUCHED' });

    await processor.process(job());

    expect(speshu.uploadFile).not.toHaveBeenCalled();
  });

  it('skips non-image assets', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...sourceAsset,
        contentType: 'application/pdf',
      });

    await processor.process(job());

    expect(speshu.uploadFile).not.toHaveBeenCalled();
  });

  it('throws when source asset is missing', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    await expect(processor.process(job())).rejects.toThrow(
      'Source asset asset-1 not found',
    );
  });

  it('passes manager prompt hint to Claude and force-clears old derivatives', async () => {
    prisma.orderItemAsset.findMany.mockResolvedValue([
      {
        id: 'old-p',
        bucket: 'test-bucket',
        key: 'old-preview.png',
        thumbKey: null,
      },
    ]);
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sourceAsset);
    prisma.orderItemAsset.create
      .mockResolvedValueOnce({ id: 'processed-1' })
      .mockResolvedValueOnce({ id: 'upscaled-1' });
    prisma.orderItemAsset.update.mockResolvedValue({});

    await processor.process(
      job({
        ...jobData,
        force: true,
        promptHint: 'убери пятна на лице',
      }),
    );

    expect(prisma.orderItemAsset.deleteMany).toHaveBeenCalled();
    expect(s3.deleteObject).toHaveBeenCalledWith(
      'test-bucket',
      'old-preview.png',
    );
    expect(speshu.writeEnhancementPrompt).toHaveBeenCalledWith(
      Buffer.from('original-bytes'),
      'image/jpeg',
      'убери пятна на лице',
    );
  });

  it('saves Grok preview as PROCESSED and upscale as UPSCALED', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sourceAsset);
    prisma.orderItemAsset.create
      .mockResolvedValueOnce({ id: 'processed-1' })
      .mockResolvedValueOnce({ id: 'upscaled-1' });
    prisma.orderItemAsset.update.mockResolvedValue({});

    await processor.process(job());

    expect(speshu.writeEnhancementPrompt).toHaveBeenCalledWith(
      Buffer.from('original-bytes'),
      'image/jpeg',
      undefined,
    );
    expect(speshu.enhanceWithGrok).toHaveBeenCalledWith(
      'https://cdn.speshu/original.jpg',
      'enhance face details naturally',
    );
    expect(speshu.downloadFile).toHaveBeenNthCalledWith(
      1,
      'https://cdn.speshu/enhanced.png',
    );
    expect(speshu.upscaleImage).toHaveBeenCalledWith(
      'https://cdn.speshu/enhanced.png',
    );
    expect(speshu.downloadFile).toHaveBeenNthCalledWith(
      2,
      'https://cdn.speshu/upscaled.png',
    );

    expect(prisma.orderItemAsset.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        stage: 'PROCESSED',
        derivedFromId: 'asset-1',
        fileName: 'ZO66-20261208-0001-preview.png',
        key: 'orders/preview-key.png',
      }),
    });
    expect(prisma.orderItemAsset.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        stage: 'UPSCALED',
        derivedFromId: 'asset-1',
        fileName: 'ZO66-20261208-0001-upscaled.png',
        key: 'orders/upscaled-key.png',
      }),
    });
    expect(prisma.discussComment.findFirst).toHaveBeenCalledWith({
      where: {
        orderItemId: 'item-1',
        text: {
          in: ['Превью фото готово', 'Новое превью фото готово'],
        },
      },
      select: { id: true },
    });
    expect(prisma.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'item-1', orderId: 'order-1' },
      data: {
        userActionNeeded: true,
        managerActionNeeded: false,
        discussComments: {
          create: {
            text: 'Превью фото готово',
            userName: 'Администратор',
          },
        },
      },
    });
    expect(email.photoPreviewReady).toHaveBeenCalledWith(
      'client@example.com',
      'ZO66-20261208-0001',
      'https://ritual.example/account/order-1/items/item-1',
    );
    expect(telegram.photoPreviewReady).toHaveBeenCalledWith(
      'tg-1',
      'ZO66-20261208-0001',
      'https://ritual.example/account/order-1/items/item-1',
    );
  });

  it('posts a new preview-ready chat message when reprocessing with a hint', async () => {
    prisma.orderItemAsset.findMany.mockResolvedValue([
      {
        id: 'old-p',
        bucket: 'test-bucket',
        key: 'old-preview.png',
        thumbKey: null,
      },
    ]);
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sourceAsset);
    prisma.orderItemAsset.create
      .mockResolvedValueOnce({ id: 'processed-2' })
      .mockResolvedValueOnce({ id: 'upscaled-2' });
    prisma.orderItemAsset.update.mockResolvedValue({});
    prisma.discussComment.findFirst.mockResolvedValue({ id: 'comment-1' });

    await processor.process(
      job({
        ...jobData,
        force: true,
        promptHint: 'убери пятна на лице',
      }),
    );

    expect(prisma.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'item-1', orderId: 'order-1' },
      data: {
        userActionNeeded: true,
        managerActionNeeded: false,
        discussComments: {
          create: {
            text: 'Новое превью фото готово',
            userName: 'Администратор',
          },
        },
      },
    });
    expect(email.photoPreviewReady).toHaveBeenCalled();
  });

  it('only upscales when PROCESSED already exists', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce({
        id: 'processed-1',
        key: 'orders/preview-key.png',
        contentType: 'image/png',
        fileName: 'ZO66-20261208-0001-preview.png',
        originalName: 'ZO66-20261208-0001-preview.png',
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sourceAsset);
    s3.getObject.mockResolvedValue(Buffer.from('preview-bytes'));
    s3.makeKey.mockReset().mockReturnValue('orders/upscaled-key.png');
    speshu.uploadFile.mockResolvedValue('https://cdn.speshu/preview.png');
    speshu.downloadFile.mockReset().mockResolvedValue({
      buffer: Buffer.from('upscaled-bytes'),
      contentType: 'image/png',
    });
    prisma.orderItemAsset.create.mockResolvedValue({ id: 'upscaled-1' });

    await processor.process(job());

    expect(speshu.enhanceWithGrok).not.toHaveBeenCalled();
    expect(speshu.uploadFile).toHaveBeenCalledWith(
      Buffer.from('preview-bytes'),
      'ZO66-20261208-0001-preview.png',
      'image/png',
    );
    expect(speshu.upscaleImage).toHaveBeenCalledWith(
      'https://cdn.speshu/preview.png',
    );
    expect(prisma.orderItemAsset.create).toHaveBeenCalledTimes(1);
    expect(prisma.orderItemAsset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ stage: 'UPSCALED' }),
    });
    expect(prisma.orderItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          discussComments: {
            create: {
              text: 'Превью фото готово',
              userName: 'Администратор',
            },
          },
        }),
      }),
    );
    expect(email.photoPreviewReady).toHaveBeenCalled();
    expect(telegram.photoPreviewReady).toHaveBeenCalled();
    expect(max.photoPreviewReady).not.toHaveBeenCalled();
  });

  it('notifies Max when notifyChannel is MAX', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sourceAsset);
    prisma.orderItemAsset.create
      .mockResolvedValueOnce({ id: 'processed-1' })
      .mockResolvedValueOnce({ id: 'upscaled-1' });
    prisma.order.findUnique.mockResolvedValue({
      customerEmail: 'client@example.com',
      customer: {
        email: 'client@example.com',
        telegramChatId: 'tg-1',
        maxUserId: 'max-user-1',
        notifyChannel: 'MAX',
      },
    });

    await processor.process(job());

    expect(email.photoPreviewReady).toHaveBeenCalled();
    expect(telegram.photoPreviewReady).not.toHaveBeenCalled();
    expect(max.photoPreviewReady).toHaveBeenCalledWith(
      'max-user-1',
      'ZO66-20261208-0001',
      'https://ritual.example/account/order-1/items/item-1',
    );
  });
});
