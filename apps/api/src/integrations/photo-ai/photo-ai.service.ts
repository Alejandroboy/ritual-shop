import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { SpeshuService } from '../speshu/speshu.service';
import {
  PHOTO_AI_QUEUE,
  PhotoAiJobData,
  jobIdForAsset,
} from './photo-ai.constants';

@Injectable()
export class PhotoAiService {
  private readonly log = new Logger(PhotoAiService.name);

  constructor(
    @InjectQueue(PHOTO_AI_QUEUE) private readonly queue: Queue,
    private readonly speshu: SpeshuService,
  ) {}

  async enqueueOriginalPhoto(data: PhotoAiJobData) {
    if (!this.speshu.enabled) {
      this.log.warn(
        `skip photo-ai enqueue assetId=${data.assetId}: SpeShu disabled`,
      );
      return { enqueued: false, reason: 'disabled' as const };
    }

    const jobId = jobIdForAsset(data.assetId);
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (data.force) {
        if (state === 'active') {
          this.log.log(`skip force enqueue ${jobId}: already active`);
          return { enqueued: false, reason: 'active' as const };
        }
        await existing.remove().catch(() => undefined);
      } else if (
        state === 'completed' ||
        state === 'active' ||
        state === 'waiting'
      ) {
        this.log.log(`skip duplicate job ${jobId} state=${state}`);
        return {
          enqueued: false,
          reason: state as 'completed' | 'active' | 'waiting',
        };
      } else {
        await existing.remove().catch(() => undefined);
      }
    }

    await this.queue.add('process-photo', data, {
      jobId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 15_000 },
      removeOnComplete: 100,
      removeOnFail: 50,
    });

    this.log.log(
      `enqueued photo-ai job ${jobId} force=${Boolean(data.force)} hint=${Boolean(data.promptHint)}`,
    );
    return { enqueued: true as const, jobId };
  }
}
