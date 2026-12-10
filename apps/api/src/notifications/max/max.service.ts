import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { maxFetch } from './max-http';

const MAX_API = 'https://platform-api2.max.ru';

@Injectable()
export class MaxService implements OnModuleInit {
  private readonly log = new Logger(MaxService.name);

  private get token() {
    return process.env.MAX_BOT_TOKEN || '';
  }

  private get webUrl() {
    return (process.env.PUBLIC_WEB_URL || process.env.APP_URL || '').replace(
      /\/$/,
      '',
    );
  }

  async onModuleInit() {
    if (!this.token) {
      this.log.warn('MAX_BOT_TOKEN is not set — Max notifications disabled');
      return;
    }
    await this.ensureWebhookSubscription();
  }

  private webhookUrl(): string | null {
    if (process.env.MAX_WEBHOOK_URL) {
      return process.env.MAX_WEBHOOK_URL.replace(/\/$/, '');
    }
    const origin = (
      process.env.PUBLIC_SITE_ORIGIN ||
      process.env.PUBLIC_WEB_URL ||
      process.env.APP_URL ||
      ''
    ).replace(/\/$/, '');
    if (!origin) return null;
    return `${origin}/api/max/webhook`;
  }

  private async ensureWebhookSubscription() {
    const url = this.webhookUrl();
    if (!url) {
      this.log.warn(
        'Max webhook URL is not configured (MAX_WEBHOOK_URL / PUBLIC_SITE_ORIGIN)',
      );
      return;
    }

    const secret = process.env.MAX_WEBHOOK_SECRET;
    try {
      const res = await maxFetch(`${MAX_API}/subscriptions`, {
        method: 'POST',
        headers: {
          Authorization: this.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url,
          update_types: ['bot_started', 'bot_stopped', 'message_created'],
          ...(secret ? { secret } : {}),
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        this.log.error(`Max subscription failed: ${res.status} ${body}`);
        return;
      }
      this.log.log(`Max webhook subscribed: ${url}`);
    } catch (e) {
      this.log.error(`Max subscription error: ${(e as Error).message}`);
    }
  }

  async sendMessage(userId: string | null | undefined, text: string) {
    if (!userId || !this.token || !text) return;

    const res = await maxFetch(
      `${MAX_API}/messages?user_id=${encodeURIComponent(userId)}&disable_link_preview=true`,
      {
        method: 'POST',
        headers: {
          Authorization: this.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      },
    );
    if (!res.ok) {
      const m = await res.text();
      this.log.error(`Max error: ${res.status} ${m}`);
    }
  }

  async orderPlaced(userId: string | null, orderNumber: string) {
    return this.sendMessage(
      userId,
      `Здравствуйте! Ваш заказ №${orderNumber} принят`,
    );
  }

  async orderStatusChanged(
    userId: string,
    orderNumber: string,
    oldStatus: string,
    newStatus: string,
  ) {
    const map: Record<string, string> = {
      [OrderStatus.ACCEPTED]: 'Принят',
      [OrderStatus.IN_PROGRESS]: 'В работе',
      [OrderStatus.APPROVAL]: 'Согласование',
      [OrderStatus.COMPLETED]: 'Выполнен',
      [OrderStatus.READY]: 'Готов',
      [OrderStatus.CANCELLED]: 'Отменен',
    };
    const humanOldStatus = map[oldStatus] ?? oldStatus;
    const humanNewStatus = map[newStatus] ?? newStatus;
    if (newStatus === 'APPROVAL') {
      return this.sendMessage(
        userId,
        `Статус заказа №${orderNumber} изменился: ${humanOldStatus} → ${humanNewStatus}. Пожалуйста зайдите в личный кабинет и согласуйте ретушь`,
      );
    }
    return this.sendMessage(
      userId,
      `Статус заказа №${orderNumber} изменился: ${humanOldStatus} → ${humanNewStatus}`,
    );
  }

  async newDiscussComment(
    userId: string | null,
    orderNumber: string,
    text: string,
  ) {
    const link = this.webUrl
      ? `\n\nЛичный кабинет: ${this.webUrl}/account`
      : '';
    return this.sendMessage(
      userId,
      `Новый комментарий по заказу №${orderNumber}:\n${text}${link}`,
    );
  }

  async orderStatusApprovalReminder(userId: string, orderNumber: string) {
    const link = this.webUrl
      ? `\n\nЛичный кабинет: ${this.webUrl}/account`
      : '';
    return this.sendMessage(
      userId,
      `Напоминание: заказ №${orderNumber} ждёт согласования макета.\nПожалуйста откройте личный кабинет и подтвердите.${link}`,
    );
  }

  async photoPreviewReady(
    userId: string | null,
    orderNumber: string,
    previewUrl: string,
  ) {
    return this.sendMessage(
      userId,
      `Превью фото по заказу №${orderNumber} готово.\nОткрыть: ${previewUrl}`,
    );
  }
}
