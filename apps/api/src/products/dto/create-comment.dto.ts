import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateCommentDto {
  @ApiPropertyOptional({ example: 'João Silva' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ example: 'Excelente headset!' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ example: 'O produto é muito bom, áudio limpo.' })
  @IsString()
  @IsNotEmpty()
  comment: string;

  @ApiProperty({ example: 5, minimum: 1, maximum: 5 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(5)
  rate: number;
}
