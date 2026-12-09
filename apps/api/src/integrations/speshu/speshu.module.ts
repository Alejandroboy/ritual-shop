import { Module } from '@nestjs/common';
import { SpeshuService } from './speshu.service';

@Module({
  providers: [SpeshuService],
  exports: [SpeshuService],
})
export class SpeshuModule {}
