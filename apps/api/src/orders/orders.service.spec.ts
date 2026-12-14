import { OrdersService } from './orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssetsService } from '../assets/assets.service';
import { EmailService } from '../email/email.service';
import { TelegramService } from '../notifications/telegram/telegram.service';
import { MaxService } from '../notifications/max/max.service';
import { OrderStatus } from '@prisma/client';

describe('OrdersService.checkout', () => {
  let prisma: {
    order: { findUnique: jest.Mock };
    orderItemAsset: { update: jest.Mock };
    user: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let assets: { enqueuePhotoAiForOriginal: jest.Mock };
  let email: { orderPlacedAdmin: jest.Mock; orderPlaced: jest.Mock };
  let telegram: { orderPlaced: jest.Mock };
  let max: { orderPlaced: jest.Mock };
  let service: OrdersService;

  const checkedOrder = {
    id: 'order-1',
    number: 'ZO66-20261210-0002',
    orderNumber: 'ZO66-20261210-0002',
    customerName: 'Shepard',
    customerEmail: 'shepardhero@gmail.com',
    items: {
      id: 'item-1',
      templateFullTitle: 'Овал',
      holePattern: 'NONE',
      finish: null,
      background: { name: 'Без фона' },
      size: { label: '9×12' },
      frame: null,
      assets: [
        {
          id: 'asset-1',
          stage: 'ORIGINAL',
          contentType: 'image/jpeg',
          originalName: 'photo.jpg',
        },
      ],
    },
  };

  beforeEach(() => {
    prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1',
          items: { id: 'item-1' },
        }),
      },
      orderItemAsset: {
        update: jest.fn().mockResolvedValue({}),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          telegramChatId: null,
          maxUserId: null,
          notifyChannel: null,
        }),
      },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          order: {
            update: jest.fn().mockResolvedValue(checkedOrder),
          },
        }),
      ),
    };
    assets = {
      enqueuePhotoAiForOriginal: jest.fn(),
    };
    email = {
      orderPlacedAdmin: jest.fn().mockResolvedValue(undefined),
      orderPlaced: jest.fn().mockResolvedValue(undefined),
    };
    telegram = { orderPlaced: jest.fn().mockResolvedValue(undefined) };
    max = { orderPlaced: jest.fn().mockResolvedValue(undefined) };

    service = new OrdersService(
      prisma as unknown as PrismaService,
      email as unknown as EmailService,
      telegram as unknown as TelegramService,
      max as unknown as MaxService,
      assets as unknown as AssetsService,
    );
  });

  it('does not auto-enqueue photo AI on checkout', async () => {
    const result = await service.checkout('order-1', {
      name: 'Shepard',
      phone: '+79001234567',
      email: 'shepardhero@gmail.com',
      userId: 'user-1',
    });

    expect(result.orderStatus ?? OrderStatus.ACCEPTED).toBeTruthy();
    expect(assets.enqueuePhotoAiForOriginal).not.toHaveBeenCalled();
    expect(prisma.orderItemAsset.update).toHaveBeenCalledWith({
      where: { id: 'asset-1' },
      data: { fileName: 'ZO66-20261210-0002.jpg' },
    });
  });

  it('still completes checkout when email sending fails', async () => {
    email.orderPlacedAdmin.mockRejectedValue(new Error('Connection timeout'));
    email.orderPlaced.mockRejectedValue(new Error('Connection timeout'));

    await expect(
      service.checkout('order-1', {
        name: 'Shepard',
        phone: '+79001234567',
        email: 'shepardhero@gmail.com',
        userId: 'user-1',
      }),
    ).resolves.toMatchObject({ id: 'order-1' });
  });
});
