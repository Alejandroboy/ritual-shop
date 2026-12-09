import { Controller, Get, Query, BadRequestException } from '@nestjs/common';
import crypto from 'crypto';

function b64url(b: Buffer) {
  return b
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

@Controller('max')
export class MaxLinkController {
  @Get('subscribe-link')
  getLink(@Query('userId') userId: string) {
    if (!userId) throw new BadRequestException('userId required');

    const username = process.env.MAX_BOT_USERNAME;
    if (!username) throw new BadRequestException('MAX_BOT_USERNAME not set');

    const ts36 = Math.floor(Date.now() / 1000).toString(36);
    const base = `u:${userId}:${ts36}`;
    const sig = b64url(
      crypto
        .createHmac('sha256', process.env.MAX_WEBHOOK_SECRET || 'no-secret')
        .update(base)
        .digest()
        .subarray(0, 10),
    );

    const payload = `u${userId}-${ts36}-${sig}`;
    if (payload.length > 128) {
      throw new BadRequestException('payload too long for Max deep link');
    }

    const url = `https://max.ru/${username}?start=${payload}`;
    return { url };
  }
}
