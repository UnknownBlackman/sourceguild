import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentStatus, NotificationType } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class PaymentsService {
  constructor(
    private prisma: PrismaService,
    private notificationsService: NotificationsService,
  ) {}

  async getHistory(userId?: string, page = 1, limit = 20) {
    const skip = (page - 1) * limit;

    const where: any = { status: PaymentStatus.COMPLETED };

    if (userId) {
      where.submission = { userId };
    }

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        skip,
        take: limit,
        include: {
          bounty: {
            include: {
              repository: {
                include: { organization: { select: { id: true, name: true, logo: true } } },
              },
            },
          },
          submission: {
            include: {
              user: { select: { id: true, name: true, walletAddress: true } },
            },
          },
        },
        orderBy: { completedAt: 'desc' },
      }),
      this.prisma.payment.count({ where }),
    ]);

    return {
      data: payments,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getReceipt(paymentId: string) {
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: {
        bounty: {
          include: { repository: { include: { organization: true } } },
        },
        submission: { include: { user: true } },
      },
    });

    if (!payment) throw new NotFoundException('Payment not found');

    return {
      payment,
      receipt: {
        id: payment.id,
        date: payment.completedAt,
        amount: payment.amount.toString(),
        currency: payment.currency,
        recipient: payment.recipientWallet,
        txHash: payment.txHash,
        bountyTitle: payment.bounty.title,
        repository: payment.bounty.repository.fullName,
        organization: payment.bounty.repository.organization.name,
      },
    };
  }
}
