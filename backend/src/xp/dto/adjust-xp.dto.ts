import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, IsUUID, Max, MaxLength, Min, MinLength, NotEquals } from 'class-validator';

export class AdjustXpDto {
  @ApiProperty()
  @IsUUID()
  userId: string;

  @ApiProperty({ description: 'XP to add; negative to remove' })
  @IsInt()
  @NotEquals(0)
  @Min(-1_000_000)
  @Max(1_000_000)
  amount: number;

  @ApiProperty({ description: 'Reason, kept in the ledger' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note: string;
}
