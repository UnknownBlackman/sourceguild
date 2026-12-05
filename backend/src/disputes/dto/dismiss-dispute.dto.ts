import { IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class DismissDisputeDto {
  @ApiProperty({ description: 'Explanation shown to the contributor' })
  @IsString()
  @MinLength(5)
  @MaxLength(4000)
  resolution: string;
}
