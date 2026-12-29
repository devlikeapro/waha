import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class CreateCommunityRequest {
  @ApiProperty({
    description: 'Community name',
    example: 'My Community',
  })
  @IsString()
  @IsNotEmpty()
  name: string;
}
