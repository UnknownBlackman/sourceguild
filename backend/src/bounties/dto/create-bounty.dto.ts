import { IsString, IsNumber, IsOptional, IsArray, IsEnum, IsBoolean, Min, IsInt } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BountyKind, Currency, Difficulty } from '@prisma/client';

export class CreateBountyDto {
  @ApiPropertyOptional({ description: 'Repository ID (optional, uses default if not provided)' })
  @IsString()
  @IsOptional()
  repositoryId?: string;

  @ApiProperty({ description: 'Bounty title' })
  @IsString()
  title: string;

  @ApiProperty({ description: 'Bounty description' })
  @IsString()
  description: string;

  @ApiProperty({ description: 'Reward amount' })
  @IsNumber()
  @Min(0)
  amount: number;

  @ApiPropertyOptional({ enum: Currency, default: Currency.USDC })
  @IsEnum(Currency)
  @IsOptional()
  currency?: Currency;

  @ApiPropertyOptional({ enum: Difficulty })
  @IsEnum(Difficulty)
  @IsOptional()
  difficulty?: Difficulty;

  @ApiPropertyOptional({ description: 'Tags', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  tags?: string[];

  @ApiPropertyOptional({ description: 'Required skills', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  skills?: string[];

  @ApiPropertyOptional({ description: 'Bounty requirements', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  requirements?: string[];

  @ApiPropertyOptional({ description: 'Good for first-time contributors' })
  @IsBoolean()
  @IsOptional()
  isGoodFirst?: boolean;

  @ApiPropertyOptional({ enum: BountyKind, default: BountyKind.CODE })
  @IsEnum(BountyKind)
  @IsOptional()
  kind?: BountyKind;

  @ApiPropertyOptional({ description: 'Issue number on the (GitHub-connected) repository; id and URL are looked up server-side' })
  @IsInt()
  @Min(1)
  @IsOptional()
  githubIssueNumber?: number;

  @ApiPropertyOptional({ description: 'Protocol/Repository URL' })
  @IsString()
  @IsOptional()
  protocolUrl?: string;

  @ApiPropertyOptional({ description: 'Bounty duration in days' })
  @IsNumber()
  // review: Should duration be optional?
  @IsOptional()
  duration?: number;
}
