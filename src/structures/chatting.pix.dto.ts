import { ApiProperty } from '@nestjs/swagger';
import { ChatRequest } from '@waha/structures/chatting.dto';
import { ChatIdProperty } from '@waha/structures/properties.dto';
import { TrimString } from '@waha/nestjs/validation/TrimString';
import { TrimUpperCase } from '@waha/nestjs/validation/TrimUpperCase';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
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

export class PixChargeItem {
  @ApiProperty({ description: 'Item name', example: 'Monthly fee' })
  @Transform(TrimString)
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({
    description: 'Unit amount in cents - 1250 is R$ 12,50',
    example: 1250,
  })
  @IsInt()
  @IsPositive()
  amount: number;

  @ApiProperty({
    description: 'Quantity',
    example: 2,
    default: 1,
    required: false,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  quantity: number = 1;
}

export class PixKeyRequest extends ChatRequest {
  @ChatIdProperty()
  @IsString()
  chatId: string;

  @ApiProperty({
    description: 'Merchant (receiver) name shown on the card',
    example: 'My Store',
  })
  @Transform(TrimString)
  @IsString()
  @IsNotEmpty()
  merchantName: string;

  @ApiProperty({
    description: 'PIX key (chave Pix)',
    example: 'pix@example.com',
  })
  @Transform(TrimString)
  @IsString()
  @IsNotEmpty()
  key: string;

  @ApiProperty({
    description: 'PIX key type',
    enum: PixKeyType,
    example: PixKeyType.EMAIL,
  })
  @Transform(TrimUpperCase)
  @IsEnum(PixKeyType)
  keyType: PixKeyType;

  @ApiProperty({
    description:
      'Payment reference ID - letters and digits only, up to 25. Generated when omitted',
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
      'The ID of the message to reply to - false_111111111111111@lid_AAAAAAAAAAAAAAAAAAAA',
    example: null,
    required: false,
  })
  @IsOptional()
  @IsString()
  reply_to?: string;
}

export class PixChargeRequest extends PixKeyRequest {
  @ApiProperty({
    description:
      'Amount to pay in cents - 2500 is R$ 25,00. Defaults to the items total, ' +
      'either amount or items is required',
    example: 2500,
    required: false,
  })
  @IsOptional()
  @IsInt()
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
    description: 'Text under the charge',
    example: 'Pay by Friday',
    required: false,
  })
  @Transform(TrimString)
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({
    description:
      'Charge items, must add up to amount. A single "Pagamento" item when omitted',
    type: [PixChargeItem],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PixChargeItem)
  items?: PixChargeItem[];
}
