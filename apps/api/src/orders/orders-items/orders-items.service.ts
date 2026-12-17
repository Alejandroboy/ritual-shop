import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ApprovalStage, OrderStatus } from '@prisma/client';
import { AdminOrdersService } from '../../admin/admin-orders/admin-orders.service';
import { EmailService } from '../../email/email.service';
import { TelegramService } from '../../notifications/telegram/telegram.service';
import { MaxService } from '../../notifications/max/max.service';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'art-memory@yandex.ru';

@Injectable()
export class OrdersItemsService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly adminOrdersService: AdminOrdersService,
    private readonly email: EmailService,
    private readonly telegram: TelegramService,
    private readonly max: MaxService,
  ) {}

  private async getOrderContacts(orderId: string) {
    const order = await this.prismaService.order.findUnique({
      where: { id: orderId },
      select: {
        orderNumber: true,
        customerEmail: true,
        customer: {
          select: { email: true, telegramChatId: true, maxUserId: true },
        },
      },
    });
    return {
      orderNumber: order?.orderNumber ?? orderId,
      customerEmail: order?.customerEmail ?? order?.customer?.email ?? null,
      telegramChatId: order?.customer?.telegramChatId ?? null,
      maxUserId: order?.customer?.maxUserId ?? null,
    };
  }

  async getById(id: string, itemId: string) {
    return this.prismaService.orderItem.findFirst({
      where: { id: itemId, orderId: id },
      include: {
        size: true,
        assets: true,
        background: true,
        frame: true,
        template: {
          include: {
            allowedSizes: true,
            finishPrices: true,
          },
        },
        discussComments: {
          select: { id: true, text: true, date: true, userName: true },
          orderBy: { date: 'desc' },
        },
      },
    });
  }

  async changeApprovalStage(
    orderId: string,
    itemId: string,
    stage: ApprovalStage,
  ) {
    if (stage === ApprovalStage.IN_PROGRESS) {
      await this.adminOrdersService.updateStatus(orderId, {
        status: OrderStatus.APPROVAL,
      });
    }
    return this.prismaService.orderItem.update({
      where: { id: itemId, orderId },
      data: {
        approvalStage: stage,
      },
    });
  }

  async changeUserActionNeeded(orderId: string, itemId: string) {
    return this.prismaService.orderItem.update({
      where: { id: itemId, orderId },
      data: {
        userActionNeeded: true,
        managerActionNeeded: false,
      },
    });
  }

  async updateApproval(orderId: string, itemId: string, userName?: string) {
    const order = await this.prismaService.order.findUnique({
      where: { id: orderId },
      select: {
        orderNumber: true,
        customerName: true,
        customer: { select: { name: true } },
      },
    });

    const commentUserName =
      userName?.trim() ||
      order?.customer?.name ||
      order?.customerName ||
      null;

    const result = await this.prismaService.orderItem.update({
      where: { id: itemId, orderId },
      data: {
        approved: true,
        approvalStage: ApprovalStage.APPROVED,
        userActionNeeded: null,
        managerActionNeeded: null,
        discussComments: {
          create: {
            text: 'Согласовано',
            userName: commentUserName,
          },
        },
      },
    });

    const orderNumber = order?.orderNumber ?? orderId;
    this.email.itemApproved(ADMIN_EMAIL, orderNumber).catch(() => {});

    return result;
  }

  async updateComment(orderId: string, itemId: string, text: string) {
    const result = await this.prismaService.orderItem.update({
      where: { id: itemId, orderId },
      data: {
        managerActionNeeded: true,
        userActionNeeded: false,
        discussComment: text,
        discussComments: {
          create: { text },
        },
      },
    });
    const { orderNumber, customerEmail, telegramChatId, maxUserId } =
      await this.getOrderContacts(orderId);
    if (customerEmail)
      this.email
        .newDiscussComment(customerEmail, orderNumber, text)
        .catch(() => {});
    if (telegramChatId)
      this.telegram
        .newDiscussComment(telegramChatId, orderNumber, text)
        .catch(() => {});
    if (maxUserId)
      this.max.newDiscussComment(maxUserId, orderNumber, text).catch(() => {});
    return result;
  }

  async addComment(
    orderId: string,
    itemId: string,
    text: string,
    userName: string,
    userRole: string,
  ) {
    let managerActionNeeded = false;
    let userActionNeeded = false;
    if (userRole === 'CUSTOMER') {
      managerActionNeeded = true;
    }
    if (
      userRole === 'ADMIN_GOD' ||
      userRole === 'ADMIN' ||
      userRole === 'Manager'
    ) {
      userActionNeeded = true;
    }
    const result = await this.prismaService.orderItem.update({
      where: { id: itemId, orderId },
      data: {
        discussComments: {
          create: { text, userName },
        },
        managerActionNeeded,
        approvalStage: ApprovalStage.IN_PROGRESS,
        userActionNeeded,
      },
    });

    const { orderNumber, customerEmail, telegramChatId, maxUserId } =
      await this.getOrderContacts(orderId);

    const isAdmin =
      userRole === 'ADMIN_GOD' ||
      userRole === 'ADMIN' ||
      userRole === 'Manager';

    if (isAdmin) {
      if (customerEmail)
        this.email
          .newDiscussComment(customerEmail, orderNumber, text)
          .catch(() => {});
      if (telegramChatId)
        this.telegram
          .newDiscussComment(telegramChatId, orderNumber, text)
          .catch(() => {});
      if (maxUserId)
        this.max
          .newDiscussComment(maxUserId, orderNumber, text)
          .catch(() => {});
    } else {
      this.email
        .newDiscussComment(ADMIN_EMAIL, orderNumber, text)
        .catch(() => {});
    }

    return result;
  }
}
