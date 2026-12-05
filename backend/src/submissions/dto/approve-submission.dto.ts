import { IsOptional, Matches } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class ApproveSubmissionDto {
  @ApiPropertyOptional({ description: 'Hash of the BountyEscrow.release transaction (required for funded bounties)' })
  @IsOptional()
  @Matches(/^0x[0-9a-fA-F]{64}$/, { message: 'releaseTxHash must be a transaction hash' })
  releaseTxHash?: string;
}
