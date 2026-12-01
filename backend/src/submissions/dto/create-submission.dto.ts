import { IsString, IsOptional, IsUrl, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateSubmissionDto {
  @ApiProperty({ description: 'Bounty ID' })
  @IsString()
  bountyId: string;

  @ApiPropertyOptional({ description: 'Pull request URL' })
  @IsString()
  @IsOptional()
  prUrl?: string;

  @ApiPropertyOptional({ description: 'Link to non-PR work: Figma file, docs page, article, report…' })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true }, { message: 'deliverableUrl must be an https link' })
  @MaxLength(2000)
  deliverableUrl?: string;

  @ApiPropertyOptional({ description: 'Git commit hash' })
  @IsString()
  @IsOptional()
  commitHash?: string;

  @ApiProperty({ description: 'Submission description' })
  @IsString()
  description: string;
}
