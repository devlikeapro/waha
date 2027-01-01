import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

function normalizeEmails({ value }) {
  if (!Array.isArray(value)) {
    return value;
  }
  return value
    .map((email) =>
      typeof email === 'string' ? email.trim().toLowerCase() : email,
    )
    .filter(Boolean);
}

export class SessionLogsQuery {
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(5000)
  @IsOptional()
  @ApiProperty({
    required: false,
    default: 200,
    description: 'How many entries to return (latest first in time order)',
  })
  limit?: number = 200;

  @IsIn(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
  @IsOptional()
  @ApiProperty({
    required: false,
    default: 'trace',
    description:
      'Minimum level of log lines (status changes and notifications are always returned)',
  })
  level?: string;

  @IsIn(['log', 'status', 'notification', 'guard'])
  @IsOptional()
  @ApiProperty({ required: false, description: 'Only entries of this type' })
  type?: string;
}

export class GlobalNotificationsRequest {
  @IsArray()
  @ArrayMaxSize(50)
  @IsEmail({}, { each: true })
  @Transform(normalizeEmails)
  @ApiProperty({
    example: ['ops@example.com'],
    description: 'Emails notified for every session',
  })
  emails: string[];
}

export class SessionNotificationsRequest {
  @IsArray()
  @ArrayMaxSize(50)
  @IsEmail({}, { each: true })
  @Transform(normalizeEmails)
  @ApiProperty({
    example: ['client@example.com'],
    description:
      'Emails notified for this session only (in addition to the global ones)',
  })
  emails: string[];

  @IsBoolean()
  @IsOptional()
  @ApiProperty({
    required: false,
    default: true,
    description: 'false - mute every alert for this session',
  })
  enabled?: boolean = true;
}

export class TestNotificationRequest {
  @IsEmail()
  @IsOptional()
  @ApiProperty({
    required: false,
    description:
      'Send the test email to this address (default - all global recipients)',
  })
  email?: string;

  @IsString()
  @IsOptional()
  @ApiProperty({
    required: false,
    description: 'Send to the recipients of this session',
  })
  session?: string;
}
