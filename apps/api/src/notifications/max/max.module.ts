import { Module } from '@nestjs/common';
import { MaxService } from './max.service';
import { MaxController } from './max.controller';
import { MaxLinkController } from './max.link.controller';

@Module({
  controllers: [MaxController, MaxLinkController],
  providers: [MaxService],
  exports: [MaxService],
})
export class MaxModule {}
