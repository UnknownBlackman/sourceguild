import { IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateEscrowDto {
  @ApiProperty({ description: 'Escrow transaction hash' })
  @IsString()
  escrowTxHash: string;
}
