import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { ConvertApiProperty } from '@waha/structures/properties.dto';

import {
  BinaryFile,
  RemoteFile,
  VideoBinaryFile,
  VideoRemoteFile,
  VoiceBinaryFile,
  VoiceRemoteFile,
} from './files.dto';

export const BROADCAST_ID = 'status@broadcast';

const ContactsProperty = ApiProperty({
  description: 'Contact list to send the status to.',
  example: null,
  required: false,
});

const CanBeResharedProperty = ApiProperty({
  description: 'Allow contacts to reshare the status',
  example: true,
  default: true,
  required: false,
});

export class StatusRequest {
  @ApiProperty({
    description: 'Pre-generated status message id',
    example: 'BBBBBBBBBBBBBBBBB',
    default: null,
    required: false,
  })
  id?: string;

  @ContactsProperty
  contacts?: string[];
}

export class TextStatus extends StatusRequest {
  text: string = 'Have a look! https://github.com/';
  backgroundColor: string = '#38b42f';
  font: number = 0;

  linkPreview?: boolean = true;
  linkPreviewHighQuality?: boolean = false;

  @CanBeResharedProperty
  canBeReshared?: boolean = true;
}

@ApiExtraModels(RemoteFile, BinaryFile)
export class ImageStatus extends StatusRequest {
  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(RemoteFile) },
      { $ref: getSchemaPath(BinaryFile) },
    ],
  })
  file: RemoteFile | BinaryFile;

  caption?: string;

  @CanBeResharedProperty
  canBeReshared?: boolean = true;
}

@ApiExtraModels(VoiceRemoteFile, VoiceBinaryFile)
export class VoiceStatus extends StatusRequest {
  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(VoiceRemoteFile) },
      { $ref: getSchemaPath(VoiceBinaryFile) },
    ],
  })
  file: VoiceRemoteFile | VoiceBinaryFile;

  backgroundColor: string = '#38b42f';

  @ConvertApiProperty()
  convert: boolean;

  @CanBeResharedProperty
  canBeReshared?: boolean = true;
}

@ApiExtraModels(VideoRemoteFile, VideoBinaryFile)
export class VideoStatus extends StatusRequest {
  @ApiProperty({
    oneOf: [
      { $ref: getSchemaPath(VideoRemoteFile) },
      { $ref: getSchemaPath(VideoBinaryFile) },
    ],
  })
  file: VideoRemoteFile | VideoBinaryFile;

  caption?: string;

  @ConvertApiProperty()
  convert: boolean;

  @CanBeResharedProperty
  canBeReshared?: boolean = true;
}

export class DeleteStatusRequest extends StatusRequest {
  @ApiProperty({
    description: 'Status message id to delete',
    example: 'AAAAAAAAAAAAAAAAA',
  })
  id: string;

  @ContactsProperty
  contacts?: string[];
}

export enum StatusPrivacyType {
  CONTACTS = 'contacts',
  BLACKLIST = 'blacklist',
  WHITELIST = 'whitelist',
}

export class StatusPrivacy {
  @ApiProperty({
    enum: StatusPrivacyType,
    example: StatusPrivacyType.BLACKLIST,
    description:
      'Who receives your status by default. ' +
      '"contacts" - all your contacts. ' +
      '"blacklist" - all your contacts except the ones in `contacts` ("My contacts except..."). ' +
      '"whitelist" - only the ones in `contacts` ("Only share with..."). ' +
      'WhatsApp may introduce new values, so treat it as an open set.',
  })
  type: StatusPrivacyType;

  @ApiProperty({
    example: ['5511999999999@c.us', '123123123123@lid'],
    description:
      'Excluded contacts for "blacklist", included contacts for "whitelist". ' +
      'Empty for "contacts".',
  })
  contacts: string[];

  @ApiProperty({
    example: true,
    description:
      'The list is the default one - the audience pre-selected when you ' +
      'post a status in the app.',
  })
  isDefault: boolean;
}
