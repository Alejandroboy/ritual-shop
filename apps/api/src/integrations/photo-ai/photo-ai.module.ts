import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../../prisma/prisma.module';
import { S3Module } from '../../s3/s3.module';
import { EmailModule } from '../../email/email.module';
import { TelegramModule } from '../../notifications/telegram/telegram.module';
import { MaxModule } from '../../notifications/max/max.module';
import { SpeshuModule } from '../speshu/speshu.module';
import { PHOTO_AI_QUEUE } from './photo-ai.constants';
import { PhotoAiService } from './photo-ai.service';
import { PhotoAiProcessor } from './photo-ai.processor';

@Module({
  imports: [
    BullModule.registerQueue({ name: PHOTO_AI_QUEUE }),
    PrismaModule,
    S3Module,
    SpeshuModule,
    EmailModule,
    TelegramModule,
    MaxModule,
  ],
  providers: [PhotoAiService, PhotoAiProcessor],
  exports: [PhotoAiService],
})
export class PhotoAiModule {}
