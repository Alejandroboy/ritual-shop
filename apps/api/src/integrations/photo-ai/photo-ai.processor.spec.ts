import { PhotoAiProcessor } from './photo-ai.processor';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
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
      create: jest.Mock;
      update: jest.Mock;
    };
  };
  let s3: {
    getObject: jest.Mock;
    makeKey: jest.Mock;
    putObject: jest.Mock;
    generateThumb: jest.Mock;
  };
  let speshu: {
    enabled: boolean;
    uploadFile: jest.Mock;
    writeEnhancementPrompt: jest.Mock;
    enhanceWithGrok: jest.Mock;
    upscaleImage: jest.Mock;
    downloadFile: jest.Mock;
  };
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

    prisma = {
      orderItemAsset: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    s3 = {
      getObject: jest.fn().mockResolvedValue(Buffer.from('original-bytes')),
      makeKey: jest.fn().mockReturnValue('orders/processed-key.png'),
      putObject: jest.fn().mockResolvedValue('orders/processed-key.png'),
      generateThumb: jest
        .fn()
        .mockResolvedValue('orders/processed-key_thumb.png'),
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
      downloadFile: jest.fn().mockResolvedValue({
        buffer: Buffer.from('processed-bytes'),
        contentType: 'image/png',
      }),
    };

    processor = new PhotoAiProcessor(
      prisma as unknown as PrismaService,
      s3 as unknown as S3Service,
      speshu as unknown as SpeshuService,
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

  it('skips when PROCESSED derivative already exists', async () => {
    prisma.orderItemAsset.findFirst.mockResolvedValueOnce({
      id: 'processed-1',
    });

    await processor.process(job());

    expect(prisma.orderItemAsset.findFirst).toHaveBeenCalledTimes(1);
    expect(speshu.uploadFile).not.toHaveBeenCalled();
  });

  it('skips non-ORIGINAL assets', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...sourceAsset, stage: 'RETOUCHED' });

    await processor.process(job());

    expect(speshu.uploadFile).not.toHaveBeenCalled();
  });

  it('skips non-image assets', async () => {
    prisma.orderItemAsset.findFirst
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
      .mockResolvedValueOnce(null);

    await expect(processor.process(job())).rejects.toThrow(
      'Source asset asset-1 not found',
    );
  });

  it('runs Claude → Grok → upscale and stores PROCESSED asset on S3', async () => {
    prisma.orderItemAsset.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(sourceAsset);
    prisma.orderItemAsset.create.mockResolvedValue({ id: 'processed-1' });
    prisma.orderItemAsset.update.mockResolvedValue({ id: 'processed-1' });

    await processor.process(job());

    expect(s3.getObject).toHaveBeenCalledWith(sourceAsset.key);
    expect(speshu.uploadFile).toHaveBeenCalledWith(
      Buffer.from('original-bytes'),
      'photo.jpg',
      'image/jpeg',
    );
    expect(speshu.writeEnhancementPrompt).toHaveBeenCalledWith(
      Buffer.from('original-bytes'),
      'image/jpeg',
    );
    expect(speshu.enhanceWithGrok).toHaveBeenCalledWith(
      'https://cdn.speshu/original.jpg',
      'enhance face details naturally',
    );
    expect(speshu.upscaleImage).toHaveBeenCalledWith(
      'https://cdn.speshu/enhanced.png',
    );
    expect(speshu.downloadFile).toHaveBeenCalledWith(
      'https://cdn.speshu/upscaled.png',
    );
    expect(s3.putObject).toHaveBeenCalledWith(
      'orders/processed-key.png',
      Buffer.from('processed-bytes'),
      'image/png',
    );
    expect(prisma.orderItemAsset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderItemId: 'item-1',
        stage: 'PROCESSED',
        derivedFromId: 'asset-1',
        bucket: 'test-bucket',
        key: 'orders/processed-key.png',
        fileName: 'ZO66-20261208-0001-processed.png',
      }),
    });
  });
});
