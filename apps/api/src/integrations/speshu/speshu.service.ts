import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { randomUUID } from 'crypto';
import {
  CLAUDE_PHOTO_SYSTEM_PROMPT,
  SPESHU_BASE_URL,
  SPESHU_CLAUDE_MODEL,
  SPESHU_GROK_MODEL,
  SPESHU_UPSCALE_FACTOR,
  SPESHU_UPSCALE_MODEL,
} from './speshu.constants';

type MediaEnvelope<T> = {
  code: number;
  msg: string;
  data: T;
};

type MediaTask = {
  taskId: string;
  state: 'waiting' | 'success' | 'fail';
  resultJson?: string | null;
  failCode?: string | null;
  failMsg?: string | null;
};

type StorageUploadResponse = {
  asset_id: string;
  url: string;
  filename?: string;
  mime_type?: string;
  size?: number;
};

@Injectable()
export class SpeshuService {
  private readonly log = new Logger(SpeshuService.name);
  private readonly http: AxiosInstance | null;
  readonly enabled: boolean;

  constructor() {
    const apiKey = process.env.SPESHU_API_KEY;
    this.enabled = Boolean(apiKey);
    if (!apiKey) {
      this.log.warn('SPESHU_API_KEY is not set — photo AI pipeline disabled');
      this.http = null;
      return;
    }

    this.http = axios.create({
      baseURL: SPESHU_BASE_URL,
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      timeout: 300_000,
    });
  }

  private client(): AxiosInstance {
    if (!this.http) throw new Error('SpeShu client is not configured');
    return this.http;
  }

  async uploadFile(
    buffer: Buffer,
    filename: string,
    contentType: string,
  ): Promise<string> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(buffer)], { type: contentType }),
      filename,
    );
    form.append('asset_type', 'chat_upload');

    const res = await this.client().post<StorageUploadResponse>(
      '/storage/upload',
      form,
      { timeout: 120_000 },
    );
    if (!res.data?.url) {
      throw new Error('SpeShu storage upload returned no url');
    }
    return res.data.url;
  }

  /**
   * Claude via SpeShu rejects OpenAI-style `image_url` for this model and
   * expects Anthropic content blocks with inline base64.
   */
  async writeEnhancementPrompt(
    image: Buffer,
    contentType = 'image/jpeg',
    promptHint?: string | null,
  ): Promise<string> {
    const mediaType = this.normalizeImageMediaType(contentType);
    const hint = promptHint?.trim();
    const userText = hint
      ? `Указания менеджера:\n${hint}\n\nСоставь по ним и по фото итоговый промпт для улучшения. Напиши только промпт, без пояснений.`
      : 'Напиши только итоговый промпт для улучшения этого фото, без пояснений.';
    try {
      const res = await this.client().post('/chat/completions', {
        model: SPESHU_CLAUDE_MODEL,
        messages: [
          { role: 'system', content: CLAUDE_PHOTO_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: userText,
              },
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: mediaType,
                  data: image.toString('base64'),
                },
              },
            ],
          },
        ],
      });

      const content = res.data?.choices?.[0]?.message?.content;
      if (!content || typeof content !== 'string') {
        throw new Error('Claude returned empty enhancement prompt');
      }
      return content.trim();
    } catch (err) {
      throw this.wrapHttpError('writeEnhancementPrompt', err);
    }
  }

  private normalizeImageMediaType(contentType: string): string {
    const raw = (contentType || 'image/jpeg')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (raw === 'image/jpg') return 'image/jpeg';
    if (raw.startsWith('image/')) return raw;
    return 'image/jpeg';
  }

  private wrapHttpError(op: string, err: unknown): Error {
    const ax = err as {
      message?: string;
      response?: { status?: number; data?: unknown };
    };
    if (ax?.response) {
      return new Error(
        `SpeShu ${op} failed (${ax.response.status}): ${JSON.stringify(ax.response.data)}`,
      );
    }
    return err instanceof Error ? err : new Error(String(err));
  }

  async enhanceWithGrok(imageUrl: string, prompt: string): Promise<string> {
    return this.runMediaTask(SPESHU_GROK_MODEL, {
      prompt,
      image_urls: [imageUrl],
    });
  }

  async upscaleImage(imageUrl: string): Promise<string> {
    const factor = process.env.SPESHU_UPSCALE_FACTOR || SPESHU_UPSCALE_FACTOR;
    const model = process.env.SPESHU_UPSCALE_MODEL || SPESHU_UPSCALE_MODEL;
    if (!factor || factor === '0' || !model) {
      return imageUrl;
    }

    return this.runMediaTask(model, {
      image_url: imageUrl,
      upscale_factor: factor,
    });
  }

  async downloadFile(
    url: string,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const res = await axios.get<ArrayBuffer>(url, {
      responseType: 'arraybuffer',
      timeout: 120_000,
    });
    const contentType =
      String(res.headers['content-type'] || 'image/png').split(';')[0] ||
      'image/png';
    return { buffer: Buffer.from(res.data), contentType };
  }

  private async runMediaTask(
    model: string,
    input: Record<string, unknown>,
  ): Promise<string> {
    const created = await this.client().post<MediaEnvelope<{ taskId: string }>>(
      '/async/media/tasks',
      { model, input },
      {
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
        },
      },
    );

    const taskId = created.data?.data?.taskId;
    if (!taskId) {
      throw new Error(
        `SpeShu media task create failed: ${JSON.stringify(created.data)}`,
      );
    }

    const task = await this.pollMediaTask(taskId);
    if (task.state === 'fail') {
      throw new Error(
        `SpeShu media task failed (${task.failCode}): ${task.failMsg}`,
      );
    }

    if (!task.resultJson) {
      throw new Error(`SpeShu media task ${taskId} has empty resultJson`);
    }

    const parsed = JSON.parse(task.resultJson) as {
      resultUrls?: string[];
    };
    const url = parsed.resultUrls?.[0];
    if (!url) {
      throw new Error(
        `SpeShu media task ${taskId} returned no resultUrls: ${task.resultJson}`,
      );
    }
    return url;
  }

  private async pollMediaTask(
    taskId: string,
    opts?: { intervalMs?: number; timeoutMs?: number },
  ): Promise<MediaTask> {
    const intervalMs = opts?.intervalMs ?? 5_000;
    const timeoutMs = opts?.timeoutMs ?? 15 * 60_000;
    const started = Date.now();

    while (Date.now() - started < timeoutMs) {
      const res = await this.client().get<MediaEnvelope<MediaTask>>(
        `/async/media/tasks/${taskId}`,
      );
      const task = res.data?.data;
      if (!task) {
        throw new Error(`SpeShu media task ${taskId} missing data`);
      }
      if (task.state !== 'waiting') return task;
      await new Promise((r) => setTimeout(r, intervalMs));
    }

    throw new Error(`SpeShu media task ${taskId} timed out`);
  }
}
