import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { NonceService } from './nonce.service';
import { verifyMessage, type Address } from 'viem';

export interface JwtPayload {
  sub: string;
  address: string;
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private nonceService: NonceService,
  ) {}

  async verifyWallet(address: string, signature: string, message: string) {
    // Extract nonce from message
    const nonceMatch = message.match(/Nonce: ([a-f0-9]+)/);
    if (!nonceMatch) {
      throw new UnauthorizedException('Invalid message format');
    }

    // Validate nonce (marks it as used)
    const isValidNonce = await this.nonceService.validateAndConsume(address, nonceMatch[1]);
    if (!isValidNonce) {
      throw new UnauthorizedException('Invalid or expired nonce');
    }

    // Verify signature using viem's verifyMessage
    const isValid = await this.verifySignature(address, signature, message);

    if (!isValid) {
      throw new UnauthorizedException('Invalid signature');
    }

    // Find or create user
    let user = await this.prisma.user.findUnique({
      where: { walletAddress: address.toLowerCase() },
      include: { reputation: true },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          walletAddress: address.toLowerCase(),
          name: `${address.slice(0, 6)}...${address.slice(-4)}`,
          reputation: { create: {} },
        },
        include: { reputation: true },
      });
    }

    const token = this.jwtService.sign({
      sub: user.id,
      address: user.walletAddress,
    });

    return { accessToken: token, user };
  }

  private async verifySignature(
    address: string,
    signature: string,
    message: string,
  ): Promise<boolean> {
    // Validate signature format
    if (!signature || !signature.startsWith('0x') || signature.length < 130) {
      return false;
    }

    try {
      // Use viem's verifyMessage for cryptographic verification
      const isValid = await verifyMessage({
        address: address as Address,
        message,
        signature: signature as `0x${string}`,
      });

      return isValid;
    } catch (error) {
      console.error('Signature verification failed:', error);
      return false;
    }
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        reputation: true,
        organizations: {
          include: {
            organization: true,
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return user;
  }

  async updateProfile(userId: string, data: { name?: string; bio?: string; avatar?: string }) {
    return this.prisma.user.update({
      where: { id: userId },
      data,
      include: { reputation: true },
    });
  }
}
