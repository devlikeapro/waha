import { WAMessage } from '@waha/structures/responses.dto';
import { resolveProtoMessage } from '@waha/core/engines/gows/waproto';

// MessageAssociation.AssociationType values for HD/original copies of an already sent media message
const DualUploadAssociationTypes = new Map<number, string>([
  [5, 'HD_VIDEO_DUAL_UPLOAD'],
  [10, 'HD_IMAGE_DUAL_UPLOAD'],
  [19, 'HEVC_VIDEO_DUAL_UPLOAD'],
  [21, 'AV1_VIDEO_DUAL_UPLOAD'],
  [22, 'STREAMED_HD_VIDEO_DUAL_UPLOAD'],
  [23, 'ORIGINAL_VIDEO_DUAL_UPLOAD'],
  [24, 'ORIGINAL_IMAGE_DUAL_UPLOAD'],
]);
const DualUploadAssociationNames = new Set<string>([
  ...DualUploadAssociationTypes.values(),
  'STREAMED_HEVC_VIDEO_DUAL_UPLOAD',
]);

/**
 * HD (or original quality) copy of a media message that was already delivered in standard quality.
 * WhatsApp hides it behind the standard quality message.
 */
export function IsDualUploadCopy(payload: Pick<WAMessage, '_data'>): boolean {
  const data = payload._data;
  // WEBJS
  if (typeof data?.associationType === 'string') {
    return DualUploadAssociationNames.has(data.associationType);
  }
  // GOWS, NOWEB
  const proto = resolveProtoMessage(data ?? {});
  const type = proto?.messageContextInfo?.messageAssociation?.associationType;
  return DualUploadAssociationTypes.has(type);
}

export function IsHDPhoto(payload: Pick<WAMessage, '_data'>): boolean {
  const message = resolveProtoMessage(payload._data);
  const type = message?.messageContextInfo?.messageAssociation?.associationType;
  return (
    DualUploadAssociationTypes.get(type) === 'HD_IMAGE_DUAL_UPLOAD' &&
    !!message?.associatedChildMessage?.message?.imageMessage
  );
}

/**
 * Id of the standard quality message the HD copy belongs to
 */
export function DualUploadParentId(
  payload: Pick<WAMessage, '_data'>,
): string | undefined {
  const data = payload._data;
  // WEBJS
  if (data?.parentMsgKey) {
    return data.parentMsgKey.id;
  }
  // GOWS, NOWEB
  const proto = resolveProtoMessage(data ?? {});
  return proto?.messageContextInfo?.messageAssociation?.parentMessageKey?.id;
}
