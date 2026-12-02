import { ApiProperty } from '@nestjs/swagger';
import { ChatRequest } from '@waha/structures/chatting.dto';
import { ChatIdProperty } from '@waha/structures/properties.dto';
import { TrimString } from '@waha/nestjs/validation/TrimString';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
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

/**
 * BRL amount to cents, as the engine expects (2.5 -> 250)
 */
export function toCents(amount?: number): number | undefined {
  if (amount === undefined || amount === null) {
    return undefined;
  }
  return Math.round(amount * 100);
}

export class PixItem {
  @ApiProperty({ description: 'Item name', example: 'Monthly fee' })
  @Transform(TrimString)
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ description: 'Quantity', example: 1, default: 1 })
  @IsInt()
  @Min(1)
  quantity: number = 1;

  @ApiProperty({ description: 'Unit amount in BRL', example: 25.5 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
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

  @ApiProperty({
    description:
      'Charge amount in BRL. When set (or with items), sends a charge card with a "Copy PIX code" button ' +
      'instead of the key card. Defaults to the items total',
    example: null,
    required: false,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount?: number;

  @ApiProperty({
    description:
      'PIX copy and paste code (BR Code) from your bank, for a charge tied to a transaction. ' +
      'When omitted, WhatsApp builds it from the key, the amount and referenceId',
    example: null,
    required: false,
  })
  @Transform(TrimString)
  @IsOptional()
  @IsString()
  @Matches(/^000201/, { message: 'code must be a PIX copy and paste code' })
  @MaxLength(512)
  code?: string;

  @ApiProperty({
    description: 'Charge items. A single "Pagamento" item when omitted',
    type: [PixItem],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PixItem)
  items?: PixItem[];

  @ApiProperty({
    description: 'Text shown under the charge',
    example: null,
    required: false,
  })
  @Transform(TrimString)
  @IsOptional()
  @IsString()
  description?: string;
}
