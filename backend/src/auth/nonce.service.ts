import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class NonceService {
  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {}

  async generateNonce(walletAddress: string): Promise<{ nonce: string; message: string }> {
    // Clean up expired nonces
    await this.prisma.nonce.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });

    const nonce = randomBytes(32).toString('hex');
    const expiryMinutes = parseInt(this.configService.get<string>('NONCE_EXPIRY_MINUTES') || '5');
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);

    await this.prisma.nonce.create({
      data: {
        walletAddress: walletAddress.toLowerCase(),
        nonce,
        expiresAt,
      },
    });

    const domain = this.configService.get<string>('APP_DOMAIN') || 'sourceguild.xyz';
    const chainId = this.configService.get<string>('CHAIN_ID') || '8453';

    const message = [
      'Sign this message to authenticate with sourceguild.',
      '',
      `Nonce: ${nonce}`,
      `Domain: ${domain}`,
      `Chain ID: ${chainId}`,
      `Timestamp: ${new Date().toISOString()}`,
    ].join('\n');

    return { nonce, message };
  }

  async validateAndConsume(walletAddress: string, nonce: string): Promise<boolean> {
    const record = await this.prisma.nonce.findFirst({
      where: {
        walletAddress: walletAddress.toLowerCase(),
        nonce,
        used: false,
        expiresAt: { gt: new Date() },
      },
    });

    if (!record) return false;

    await this.prisma.nonce.update({
      where: { id: record.id },
      data: { used: true },
    });

    return true;
  }
}
