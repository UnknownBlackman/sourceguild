import { IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class RejectSubmissionDto {
  @ApiProperty({ description: 'Rejection reason' })
  @IsString()
  reason: string;
}
