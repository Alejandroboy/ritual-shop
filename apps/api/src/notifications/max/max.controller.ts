import {
  Controller,
  Post,
  Body,
  Headers,
  BadRequestException,
  Logger,
  HttpCode,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MaxService } from './max.service';
import crypto from 'crypto';

const log = new Logger('MaxWebhook');

function b64url(buf: Buffer) {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
function hmac10(base: string, secret: string) {
  return b64url(
    crypto.createHmac('sha256', secret).update(base).digest().subarray(0, 10),
  );
}

@Controller('max')
export class MaxController {
  constructor(
    private prisma: PrismaService,
    private max: MaxService,
  ) {}

  @HttpCode(200)
  @Post('webhook')
  async webhook(
    @Body() update: any,
    @Headers('x-max-bot-api-secret') secretHeader?: string,
  ) {
    if (
      process.env.MAX_WEBHOOK_SECRET &&
      secretHeader !== process.env.MAX_WEBHOOK_SECRET
    ) {
      throw new BadRequestException('Bad webhook secret');
    }

    const type = update?.update_type as string | undefined;
    if (!type) return { ok: true, reason: 'no_type' };

    if (type === 'bot_stopped') {
      return this.handleStopped(update);
    }
    if (type === 'bot_started') {
      return this.handleStarted(update);
    }
    if (type === 'message_created') {
      return this.handleMessage(update);
    }

    return { ok: true, reason: 'ignored' };
  }

  private async handleStopped(update: any) {
    const userId = update?.user?.user_id;
    if (userId == null) return { ok: true, reason: 'no_user' };
    const maxUserId = String(userId);

    const res = await this.prisma.user.updateMany({
      where: { maxUserId },
      data: {
        maxUserId: null,
        notifyChannel: null,
      },
    });
    log.log(`UNSUB users: ${res.count} (maxUserId=${maxUserId})`);
    return { ok: true, unsubscribed: res.count };
  }

  private async handleMessage(update: any) {
    const text: string = (update?.message?.body?.text || '').trim();
    const userId = update?.message?.sender?.user_id;
    if (userId == null) return { ok: true, reason: 'no_sender' };
    const maxUserId = String(userId);

    if (text.toLowerCase() === '/stop' || text.toLowerCase() === 'stop') {
      const res = await this.prisma.user.updateMany({
        where: { maxUserId },
        data: {
          maxUserId: null,
          notifyChannel: null,
        },
      });
      await this.max.sendMessage(maxUserId, 'Вы отписаны.');
      log.log(`UNSUB users: ${res.count} (maxUserId=${maxUserId})`);
      return { ok: true, unsubscribed: res.count };
    }

    return { ok: true, reason: 'not_command' };
  }

  private async handleStarted(update: any) {
    const userIdRaw = update?.user?.user_id;
    if (userIdRaw == null) return { ok: true, reason: 'no_user' };
    const maxUserId = String(userIdRaw);
    const payload: string = (update?.payload || '').trim();

    log.log(`bot_started payload=${payload || '(empty)'} user=${maxUserId}`);

    if (!payload) {
      await this.max.sendMessage(
        maxUserId,
        'Чтобы подключить уведомления, нажмите «Подписаться в Max» на сайте.',
      );
      return { ok: true, reason: 'start_without_payload' };
    }

    let siteUserId: string | null = null;

    const mNew = payload.match(
      /^u([A-Za-z0-9]+)-([A-Za-z0-9]+)-([A-Za-z0-9_-]+)$/,
    );
    if (mNew) {
      const ts36 = mNew[2];
      const sig = mNew[3];
      siteUserId = mNew[1];
      const base = `u:${siteUserId}:${ts36}`;
      const must = hmac10(base, process.env.MAX_WEBHOOK_SECRET || 'no-secret');
      if (sig !== must)
        throw new BadRequestException('Invalid payload signature');
    } else {
      return { ok: true, reason: 'bad_payload' };
    }

    await this.prisma.user.update({
      where: { id: siteUserId! },
      data: {
        notifyChannel: 'MAX',
        maxUserId,
      },
    });

    await this.max.sendMessage(maxUserId, 'Подписка оформлена ✅');
    return { ok: true };
  }
}
