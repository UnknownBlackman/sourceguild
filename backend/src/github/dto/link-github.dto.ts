import { IsString, Length } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class LinkGitHubDto {
  @ApiProperty({ description: 'OAuth code from the GitHub redirect' })
  @IsString()
  @Length(1, 200)
  code: string;
}
