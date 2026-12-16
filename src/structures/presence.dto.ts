import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { WAHAPresenceStatus } from './enums.dto';

export class WAHAPresenceData {
  @ApiProperty({
    description: 'Chat ID - participant or contact id',
    example: '111111111111111@lid',
  })
  participant: string;

  @ApiProperty({
    enum: WAHAPresenceStatus,
    enumName: 'WAHAPresenceStatus',
  })
  lastKnownPresence: WAHAPresenceStatus;

  @ApiProperty({
    example: 1686568773,
  })
  lastSeen?: number;
}
export class WAHAChatPresences {
  @ApiProperty({
    description: 'Chat ID - either group id or contact id',
    example: '111111111111111@lid',
  })
  id: string;

  presences: WAHAPresenceData[];
}

export class WAHASessionPresence {
  @ApiProperty({
    enum: WAHAPresenceStatus,
    enumName: 'WAHAPresenceStatus',
  })
  presence: WAHAPresenceStatus;

  @ApiPropertyOptional({
    description:
      'Chat ID - either group id or contact id. Required for chat-related presence statuses; omit for ONLINE/OFFLINE.',
    example: '111111111111111@lid',
  })
  chatId?: string;
}
