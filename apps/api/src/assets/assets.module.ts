import { Module } from '@nestjs/common';
import {
  AssetsController,
  OrderItemAssetsController,
} from './assets.controller';
import { AssetsService } from './assets.service';
import { PrismaService } from '../prisma/prisma.service';
import { S3Module } from '../s3/s3.module';
import { AdminGuard } from '../common/admin.guard';
import { JwtModule } from '@nestjs/jwt';
import { ConfigurationModule } from '../config/configuration.module';
import { ConfigurationService } from '../config/configuration.service';
import { AdminAuthModule } from '../admin/admin-auth/admin-auth.module';
import { OrdersItemsModule } from '../orders/orders-items/orders-items.module';
import { EmailModule } from '../email/email.module';
import { TelegramModule } from '../notifications/telegram/telegram.module';
import { MaxModule } from '../notifications/max/max.module';
import { PhotoAiModule } from '../integrations/photo-ai/photo-ai.module';

@Module({
  controllers: [AssetsController, OrderItemAssetsController],
  providers: [AssetsService, PrismaService, AdminGuard],
  exports: [AssetsService],
  imports: [
    AdminAuthModule,
    OrdersItemsModule,
    EmailModule,
    TelegramModule,
    MaxModule,
    S3Module,
    PhotoAiModule,
    JwtModule.registerAsync({
      imports: [ConfigurationModule],
      inject: [ConfigurationService],
      useFactory: (cfg: ConfigurationService) => ({
        secret: cfg.get('JWT_SECRET'),
      }),
    }),
  ],
})
export class AssetsModule {}
