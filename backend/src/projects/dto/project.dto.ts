import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';

class ProjectTagsDto {
  @ApiPropertyOptional({ enum: [1, 2, 3], description: '1 = highest XP weight (1.5x), 2 = 1x, 3 = 0.7x' })
  @IsOptional()
  @IsIn([1, 2, 3])
  tier?: number;

  @ApiPropertyOptional({ type: [String], example: ['ethereum', 'defi'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  ecosystems?: string[];

  @ApiPropertyOptional({ type: [String], example: ['base', 'optimism'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  chains?: string[];
}

export class ImportProjectDto extends ProjectTagsDto {
  @ApiProperty({ example: 'https://github.com/foundry-rs', description: 'GitHub org/user or repo: URL or owner[/repo]' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  target: string;

  @ApiPropertyOptional({ description: 'List immediately instead of leaving it in the import queue' })
  @IsOptional()
  @IsBoolean()
  listed?: boolean;
}

export class BulkImportDto extends ProjectTagsDto {
  @ApiProperty({ type: [String], description: 'One GitHub org/user or repo per entry (max 100)' })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  lines: string[];
}

export class UpdateProjectDto extends ProjectTagsDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() listed?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() featured?: boolean;
  @ApiPropertyOptional({ description: 'Count self-merged PRs (single-maintainer projects)' })
  @IsOptional()
  @IsBoolean()
  soloMaintainer?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl() @MaxLength(300) website?: string;
}

export class SetRepoTrackedDto {
  @ApiProperty()
  @IsBoolean()
  tracked: boolean;
}
