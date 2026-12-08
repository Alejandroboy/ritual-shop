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
      return;
    }

    const jobId = jobIdForAsset(data.assetId);
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'completed' || state === 'active' || state === 'waiting') {
        this.log.log(`skip duplicate job ${jobId} state=${state}`);
        return;
      }
      await existing.remove().catch(() => undefined);
    }

    await this.queue.add('process-photo', data, {
      jobId,
      attempts: 2,
      backoff: { type: 'exponential', delay: 15_000 },
      removeOnComplete: 100,
      removeOnFail: 50,
    });

    this.log.log(`enqueued photo-ai job ${jobId}`);
  }
}
