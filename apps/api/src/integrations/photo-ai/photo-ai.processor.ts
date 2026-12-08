import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
import { SpeshuService } from '../speshu/speshu.service';
import { PHOTO_AI_QUEUE, PhotoAiJobData } from './photo-ai.constants';
import * as path from 'path';

@Processor(PHOTO_AI_QUEUE, {
  // Claude + Grok + upscale routinely exceed BullMQ's default 30s lock.
  lockDuration: 20 * 60 * 1000,
})
export class PhotoAiProcessor extends WorkerHost {
  private readonly log = new Logger(PhotoAiProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly speshu: SpeshuService,
  ) {
    super();
  }

  async process(job: Job<PhotoAiJobData>) {
    const { assetId, orderId, itemId } = job.data;
    this.log.log(
      `process job id=${job.id} assetId=${assetId} orderId=${orderId}`,
    );

    if (!this.speshu.enabled) {
      this.log.warn('SpeShu disabled — skipping');
      return;
    }

    const existing = await this.prisma.orderItemAsset.findFirst({
      where: {
        derivedFromId: assetId,
        stage: 'PROCESSED',
      },
      select: { id: true },
    });
    if (existing) {
      this.log.log(
        `already processed assetId=${assetId} → ${existing.id}, skip`,
      );
      return;
    }

    const source = await this.prisma.orderItemAsset.findFirst({
      where: { id: assetId, orderItemId: itemId },
      include: {
        orderItem: {
          select: {
            order: { select: { id: true, orderNumber: true, createdAt: true } },
          },
        },
      },
    });

    if (!source) {
      throw new Error(`Source asset ${assetId} not found`);
    }
    if (source.orderItem.order.id !== orderId) {
      throw new Error(`Asset ${assetId} does not belong to order ${orderId}`);
    }
    if (source.stage !== 'ORIGINAL') {
      this.log.warn(`asset ${assetId} stage=${source.stage}, skip`);
      return;
    }
    if (!source.key) {
      throw new Error(`Asset ${assetId} has no S3 key`);
    }
    if (source.contentType && !source.contentType.startsWith('image/')) {
      this.log.warn(`asset ${assetId} is not an image, skip`);
      return;
    }

    const order = source.orderItem.order;
    const originalBuffer = await this.s3.getObject(source.key);
    const contentType = source.contentType || 'image/jpeg';
    const originalName =
      source.originalName || source.fileName || path.basename(source.key);

    const publicUrl = await this.speshu.uploadFile(
      originalBuffer,
      originalName,
      contentType,
    );
    this.log.log(`uploaded to SpeShu storage assetId=${assetId}`);

    const enhancementPrompt = await this.speshu.writeEnhancementPrompt(
      originalBuffer,
      contentType,
    );
    this.log.log(
      `claude prompt ready assetId=${assetId} len=${enhancementPrompt.length}`,
    );

    let resultUrl = await this.speshu.enhanceWithGrok(
      publicUrl,
      enhancementPrompt,
    );
    this.log.log(`grok enhance done assetId=${assetId}`);

    resultUrl = await this.speshu.upscaleImage(resultUrl);
    this.log.log(`upscale done assetId=${assetId}`);

    const downloaded = await this.speshu.downloadFile(resultUrl);
    const ext = this.extFromContentType(downloaded.contentType);
    const orderNumber = order.orderNumber || orderId;
    const fileName = `${orderNumber}-processed.${ext}`;
    const key = this.s3.makeKey({
      orderNumber,
      createdAt: order.createdAt,
      filename: fileName,
      itemId,
    });

    await this.s3.putObject(key, downloaded.buffer, downloaded.contentType);

    const processed = await this.prisma.orderItemAsset.create({
      data: {
        orderItemId: itemId,
        stage: 'PROCESSED',
        derivedFromId: assetId,
        kind: 'PHOTO',
        primary: false,
        storage: 's3',
        bucket: process.env.S3_BUCKET!,
        key,
        contentType: downloaded.contentType,
        size: downloaded.buffer.length,
        originalName: fileName,
        fileName,
      },
    });

    this.s3
      .generateThumb(key)
      .then((thumbKey) =>
        this.prisma.orderItemAsset.update({
          where: { id: processed.id },
          data: { thumbKey },
        }),
      )
      .catch((err) =>
        this.log.warn(
          `Thumbnail failed for processed asset ${processed.id}: ${err.message}`,
        ),
      );

    this.log.log(
      `saved processed asset ${processed.id} for original ${assetId}`,
    );
  }

  private extFromContentType(contentType: string): string {
    if (contentType.includes('jpeg') || contentType.includes('jpg'))
      return 'jpg';
    if (contentType.includes('webp')) return 'webp';
    if (contentType.includes('gif')) return 'gif';
    return 'png';
  }
}
