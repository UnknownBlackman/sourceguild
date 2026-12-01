import { IsString, IsNotEmpty, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class VerifyWalletDto {
  @ApiProperty({ description: 'Wallet address', example: '0x1234567890abcdef...' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^0x[a-fA-F0-9]{40}$/, { message: 'Invalid wallet address format' })
  address: string;

  @ApiProperty({ description: 'Signed message signature' })
  @IsString()
  @IsNotEmpty()
  signature: string;

  @ApiProperty({ description: 'Original message that was signed' })
  @IsString()
  @IsNotEmpty()
  message: string;
}
