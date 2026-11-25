import { ApiProperty } from '@nestjs/swagger';
import { ChatRequest } from '@waha/structures/chatting.dto';
import { ChatIdProperty } from '@waha/structures/properties.dto';
import { TrimString } from '@waha/nestjs/validation/TrimString';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export enum PixKeyType {
  CPF = 'CPF',
  CNPJ = 'CNPJ',
  PHONE = 'PHONE',
  EMAIL = 'EMAIL',
  EVP = 'EVP',
}

function toUpperCase({ value }) {
  const trimmed = TrimString({ value });
  return typeof trimmed === 'string' ? trimmed.toUpperCase() : trimmed;
}

export class SendPixRequest extends ChatRequest {
  @ChatIdProperty()
  @IsString()
  chatId: string;

  @ApiProperty({
    description: 'Merchant (receiver) name shown on the PIX message',
    example: 'My Store',
  })
  @Transform(TrimString)
  @IsString()
  @IsNotEmpty()
  merchantName: string;

  @ApiProperty({
    description: 'Static PIX key the recipient can copy',
    example: '12345678901',
  })
  @Transform(TrimString)
  @IsString()
  @IsNotEmpty()
  key: string;

  @ApiProperty({
    description: 'PIX key type',
    enum: PixKeyType,
    example: PixKeyType.CPF,
  })
  @Transform(toUpperCase)
  @IsEnum(PixKeyType)
  keyType: PixKeyType;

  @ApiProperty({
    description:
      'Payment reference ID - letters and digits only, up to 25. Optional, generated when omitted',
    example: null,
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9]{1,25}$/, {
    message: 'referenceId must be 1-25 letters and digits',
  })
  referenceId?: string;

  @ApiProperty({
    description:
      'The ID of the message to reply to - false_11111111111@c.us_AAAAAAAAAAAAAAAAAAAA. ' +
      'The quote is shown on phones; WhatsApp Web shows the PIX card without the quote.',
    example: null,
    required: false,
  })
  @IsOptional()
  @IsString()
  reply_to?: string;
}
