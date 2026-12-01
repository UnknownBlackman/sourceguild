import { IsString, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSubmissionDto {
  @ApiProperty({ description: 'Bounty ID' })
  @IsString()
  bountyId: string;

  @ApiPropertyOptional({ description: 'Pull request URL' })
  @IsString()
  @IsOptional()
  prUrl?: string;

  @ApiPropertyOptional({ description: 'Git commit hash' })
  @IsString()
  @IsOptional()
  commitHash?: string;

  @ApiProperty({ description: 'Submission description' })
  @IsString()
  description: string;
}
