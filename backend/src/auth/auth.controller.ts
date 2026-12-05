import { Controller, Get, Post, Body, Query, UseGuards, Request, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { NonceService } from './nonce.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { VerifyWalletDto } from './dto/verify-wallet.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private nonceService: NonceService,
  ) {}

  @Get('nonce')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Get nonce for wallet signature' })
  @ApiQuery({ name: 'address', description: 'Wallet address' })
  async getNonce(@Query('address') address: string) {
    if (!address || !address.startsWith('0x')) {
      throw new Error('Invalid wallet address');
    }
    return this.nonceService.generateNonce(address);
  }

  @Post('wallet/verify')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify wallet signature and get JWT token' })
  async verifyWallet(@Body() dto: VerifyWalletDto) {
    return this.authService.verifyWallet(dto.address, dto.signature, dto.message);
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile' })
  async getProfile(@Request() req: any) {
    return this.authService.getProfile(req.user.sub);
  }

  @Post('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update user profile' })
  async updateProfile(@Request() req: any, @Body() dto: UpdateProfileDto) {
    return this.authService.updateProfile(req.user.sub, dto);
  }
}
