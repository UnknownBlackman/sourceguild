import { ApiProperty } from '@nestjs/swagger';
import { IsInt } from 'class-validator';

export class UpdateSettingDto {
  @ApiProperty({ description: 'New value; the allowed range depends on the setting' })
  @IsInt()
  value: number;
}
