import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class WarmupRequest {
  @IsBoolean()
  @IsOptional()
  @ApiProperty({
    required: false,
    description:
      'Ramp the limits up day after day (new or recently banned number)',
  })
  enabled?: boolean;

  @ValidateIf((object, value) => value != null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: '2026-12-04',
    nullable: true,
    description: 'First day of the warmup (default - today)',
  })
  startDate?: string | null;

  @IsInt()
  @Min(1)
  @Max(90)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: 14,
    description: 'Days to reach 100% of the limits',
  })
  days?: number;
}

/**
 * Every field is optional - only the given ones override the defaults (env / global settings)
 */
export class GuardSettingsRequest {
  @IsBoolean()
  @IsOptional()
  @ApiProperty({ required: false })
  enabled?: boolean;

  @IsInt()
  @Min(0)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: 300,
    description: 'Outbound messages per day (replies exempt)',
  })
  maxPerDay?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: 60,
    description: 'Outbound messages per rolling hour',
  })
  maxPerHour?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: 30,
    description: 'Messages to contacts never talked to, per day',
  })
  maxNewContactsPerDay?: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: 100,
    description: 'Phone number checks per day',
  })
  maxChecksPerDay?: number;

  @IsInt()
  @Min(0)
  @Max(600)
  @IsOptional()
  @ApiProperty({ required: false, example: 4 })
  minDelaySeconds?: number;

  @IsInt()
  @Min(0)
  @Max(600)
  @IsOptional()
  @ApiProperty({ required: false, example: 12 })
  maxDelaySeconds?: number;

  @IsInt()
  @Min(0)
  @Max(3600)
  @IsOptional()
  @ApiProperty({
    required: false,
    example: 120,
    description: 'Refuse (429) instead of queueing a message longer than this',
  })
  maxQueueSeconds?: number;

  @IsBoolean()
  @IsOptional()
  @ApiProperty({
    required: false,
    description: 'Show "typing..." before messages',
  })
  typing?: boolean;

  @IsBoolean()
  @IsOptional()
  @ApiProperty({
    required: false,
    description:
      'Replies to contacts who wrote in the last 24h are not limited',
  })
  exemptReplies?: boolean;

  @ValidateIf((object, value) => value != null && value !== '')
  @Matches(/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/, {
    message: 'activeHours must look like 08:00-21:00',
  })
  @IsOptional()
  @ApiProperty({ required: false, example: '08:00-21:00', nullable: true })
  activeHours?: string | null;

  @ValidateIf((object, value) => value != null && value !== '')
  @IsString()
  @IsOptional()
  @ApiProperty({ required: false, example: 'Europe/Paris', nullable: true })
  timezone?: string | null;

  @IsBoolean()
  @IsOptional()
  @ApiProperty({
    required: false,
    description: 'Stop messaging new contacts on a WhatsApp capping warning',
  })
  stopOnWarning?: boolean;

  @ValidateNested()
  @Type(() => WarmupRequest)
  @IsOptional()
  @ApiProperty({ required: false, type: WarmupRequest })
  warmup?: WarmupRequest;
}
