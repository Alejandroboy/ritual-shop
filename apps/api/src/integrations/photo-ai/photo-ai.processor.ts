import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { S3Service } from '../../s3/s3.service';
import { EmailService } from '../../email/email.service';
import { TelegramService } from '../../notifications/telegram/telegram.service';
import { MaxService } from '../../notifications/max/max.service';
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
    private readonly email: EmailService,
    private readonly telegram: TelegramService,
    private readonly max: MaxService,
  ) {
    super();
  }

  async process(job: Job<PhotoAiJobData>) {
    const { assetId, orderId, itemId, promptHint, force } = job.data;
    this.log.log(
      `process job id=${job.id} assetId=${assetId} orderId=${orderId} force=${Boolean(force)} hint=${Boolean(promptHint)}`,
    );

    if (!this.speshu.enabled) {
      this.log.warn('SpeShu disabled — skipping');
      return;
    }

    if (force) {
      await this.removeDerivatives(assetId);
    }

    let existingProcessed = await this.prisma.orderItemAsset.findFirst({
      where: { derivedFromId: assetId, stage: 'PROCESSED' },
      select: {
        id: true,
        key: true,
        contentType: true,
        originalName: true,
        fileName: true,
      },
    });
    let existingUpscaled = await this.prisma.orderItemAsset.findFirst({
      where: { derivedFromId: assetId, stage: 'UPSCALED' },
      select: { id: true },
    });

    if (existingProcessed && existingUpscaled) {
      this.log.log(
        `already have preview=${existingProcessed.id} upscaled=${existingUpscaled.id}, ensure discuss message`,
      );
      await this.ensurePreviewDiscussComment({
        orderId,
        itemId,
      });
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
    const orderNumber = order.orderNumber || orderId;
    let grokResultUrl: string | null = null;

    if (!existingProcessed) {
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
        promptHint,
      );
      this.log.log(
        `claude prompt ready assetId=${assetId} len=${enhancementPrompt.length} hint=${Boolean(promptHint)}`,
      );

      grokResultUrl = await this.speshu.enhanceWithGrok(
        publicUrl,
        enhancementPrompt,
      );
      this.log.log(`grok enhance done assetId=${assetId}`);

      const preview = await this.persistDerivative({
        itemId,
        derivedFromId: assetId,
        stage: 'PROCESSED',
        orderNumber,
        createdAt: order.createdAt,
        sourceUrl: grokResultUrl,
        fileNameStem: `${orderNumber}-preview`,
      });
      this.log.log(`saved preview asset ${preview.id} for original ${assetId}`);

      // Unlock client approve/comment as soon as preview exists (before upscale).
      await this.notifyPreviewReady({
        orderId,
        itemId,
        orderNumber,
        isNewPreview: true,
      });
    }

    if (!existingUpscaled) {
      if (!grokResultUrl) {
        if (!existingProcessed?.key) {
          throw new Error(
            `Cannot upscale: missing PROCESSED asset for ${assetId}`,
          );
        }
        const previewBuffer = await this.s3.getObject(existingProcessed.key);
        const previewType = existingProcessed.contentType || 'image/png';
        const previewName =
          existingProcessed.fileName ||
          existingProcessed.originalName ||
          'preview.png';
        grokResultUrl = await this.speshu.uploadFile(
          previewBuffer,
          previewName,
          previewType,
        );
        this.log.log(
          `re-uploaded preview to SpeShu for upscale assetId=${assetId}`,
        );
      }

      const upscaledUrl = await this.speshu.upscaleImage(grokResultUrl);
      this.log.log(`upscale done assetId=${assetId}`);

      const upscaled = await this.persistDerivative({
        itemId,
        derivedFromId: assetId,
        stage: 'UPSCALED',
        orderNumber,
        createdAt: order.createdAt,
        sourceUrl: upscaledUrl,
        fileNameStem: `${orderNumber}-upscaled`,
      });
      this.log.log(
        `saved upscaled asset ${upscaled.id} for original ${assetId}`,
      );
    }

    // If preview already existed (upscale-only run), still ensure discuss/actions.
    if (existingProcessed) {
      await this.notifyPreviewReady({
        orderId,
        itemId,
        orderNumber,
      });
    }
  }

  private async removeDerivatives(assetId: string) {
    const derivatives = await this.prisma.orderItemAsset.findMany({
      where: {
        derivedFromId: assetId,
        stage: { in: ['PROCESSED', 'UPSCALED'] },
      },
      select: { id: true, bucket: true, key: true, thumbKey: true },
    });
    if (!derivatives.length) return;

    for (const d of derivatives) {
      if (d.key) {
        await this.s3
          .deleteObject(d.bucket, d.key)
          .catch((err) =>
            this.log.warn(`S3 delete failed for ${d.key}: ${err.message}`),
          );
      }
      if (d.thumbKey) {
        await this.s3
          .deleteObject(d.bucket, d.thumbKey)
          .catch((err) =>
            this.log.warn(
              `S3 delete failed for thumb ${d.thumbKey}: ${err.message}`,
            ),
          );
      }
    }

    await this.prisma.orderItemAsset.deleteMany({
      where: {
        derivedFromId: assetId,
        stage: { in: ['PROCESSED', 'UPSCALED'] },
      },
    });
    this.log.log(
      `removed ${derivatives.length} derivative(s) for original ${assetId}`,
    );
  }

  private static readonly PREVIEW_READY_TEXTS = [
    'Превью фото готово',
    'Новое превью фото готово',
  ] as const;

  private async ensurePreviewDiscussComment(params: {
    orderId: string;
    itemId: string;
    /** Post a chat message even if one already exists (reprocess). */
    isNewPreview?: boolean;
  }) {
    const existing = await this.prisma.discussComment.findFirst({
      where: {
        orderItemId: params.itemId,
        text: { in: [...PhotoAiProcessor.PREVIEW_READY_TEXTS] },
      },
      select: { id: true },
    });
    if (existing && !params.isNewPreview) return;

    const text = existing
      ? 'Новое превью фото готово'
      : 'Превью фото готово';

    await this.prisma.orderItem.update({
      where: { id: params.itemId, orderId: params.orderId },
      data: {
        userActionNeeded: true,
        managerActionNeeded: false,
        discussComments: {
          create: {
            text,
            userName: 'Администратор',
          },
        },
      },
    });
  }

  private async notifyPreviewReady(params: {
    orderId: string;
    itemId: string;
    orderNumber: string;
    isNewPreview?: boolean;
  }) {
    await this.ensurePreviewDiscussComment({
      orderId: params.orderId,
      itemId: params.itemId,
      isNewPreview: params.isNewPreview,
    });

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        customerEmail: true,
        customer: {
          select: {
            email: true,
            telegramChatId: true,
            maxUserId: true,
            notifyChannel: true,
          },
        },
      },
    });

    const webUrl = (
      process.env.PUBLIC_WEB_URL ||
      process.env.APP_URL ||
      ''
    ).replace(/\/$/, '');
    const previewUrl = webUrl
      ? `${webUrl}/account/${params.orderId}/items/${params.itemId}`
      : '';

    if (!previewUrl) {
      this.log.warn(
        `preview ready for ${params.orderNumber}, but PUBLIC_WEB_URL is not set`,
      );
      return;
    }

    const email = order?.customerEmail ?? order?.customer?.email ?? null;
    const telegramChatId = order?.customer?.telegramChatId ?? null;
    const maxUserId = order?.customer?.maxUserId ?? null;
    const notifyTelegram =
      order?.customer?.notifyChannel === 'TELEGRAM' && Boolean(telegramChatId);
    const notifyMax =
      order?.customer?.notifyChannel === 'MAX' && Boolean(maxUserId);

    if (email) {
      await this.email
        .photoPreviewReady(email, params.orderNumber, previewUrl)
        .catch((err) =>
          this.log.warn(
            `preview email failed for ${params.orderNumber}: ${err.message}`,
          ),
        );
    }

    if (notifyTelegram) {
      await this.telegram
        .photoPreviewReady(telegramChatId, params.orderNumber, previewUrl)
        .catch((err) =>
          this.log.warn(
            `preview telegram failed for ${params.orderNumber}: ${err.message}`,
          ),
        );
    }

    if (notifyMax) {
      await this.max
        .photoPreviewReady(maxUserId, params.orderNumber, previewUrl)
        .catch((err) =>
          this.log.warn(
            `preview max failed for ${params.orderNumber}: ${err.message}`,
          ),
        );
    }

    this.log.log(
      `preview ready notified order=${params.orderNumber} email=${Boolean(email)} telegram=${notifyTelegram} max=${notifyMax}`,
    );
  }

  private async persistDerivative(params: {
    itemId: string;
    derivedFromId: string;
    stage: 'PROCESSED' | 'UPSCALED';
    orderNumber: string;
    createdAt: Date;
    sourceUrl: string;
    fileNameStem: string;
  }) {
    const downloaded = await this.speshu.downloadFile(params.sourceUrl);
    const ext = this.extFromContentType(downloaded.contentType);
    const fileName = `${params.fileNameStem}.${ext}`;
    const key = this.s3.makeKey({
      orderNumber: params.orderNumber,
      createdAt: params.createdAt,
      filename: fileName,
      itemId: params.itemId,
    });

    await this.s3.putObject(key, downloaded.buffer, downloaded.contentType);

    const asset = await this.prisma.orderItemAsset.create({
      data: {
        orderItemId: params.itemId,
        stage: params.stage,
        derivedFromId: params.derivedFromId,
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
          where: { id: asset.id },
          data: { thumbKey },
        }),
      )
      .catch((err) =>
        this.log.warn(
          `Thumbnail failed for ${params.stage} asset ${asset.id}: ${err.message}`,
        ),
      );

    return asset;
  }

  private extFromContentType(contentType: string): string {
    if (contentType.includes('jpeg') || contentType.includes('jpg'))
      return 'jpg';
    if (contentType.includes('webp')) return 'webp';
    if (contentType.includes('gif')) return 'gif';
    return 'png';
  }
}
