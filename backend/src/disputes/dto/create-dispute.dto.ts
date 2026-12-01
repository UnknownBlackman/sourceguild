import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateDisputeDto {
  @ApiProperty()
  @IsUUID()
  submissionId: string;

  @ApiProperty({ description: 'Why the submission should be paid' })
  @IsString()
  @MinLength(20)
  @MaxLength(4000)
  reason: string;
}
