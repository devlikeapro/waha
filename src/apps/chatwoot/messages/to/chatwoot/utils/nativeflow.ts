import type { proto } from '@adiwajshing/baileys';
import { ILogger } from '@waha/apps/app_sdk/ILogger';
import * as lodash from 'lodash';

/**
 * Interactive message of a proto message, unwrapped from the GOWS double interactiveMessage
 */
export function resolveInteractiveMessage(
  protoMessage: proto.Message,
): proto.Message.IInteractiveMessage | null {
  let interactiveMessage: proto.Message.IInteractiveMessage =
    protoMessage?.interactiveMessage;
  if (lodash.isEmpty(interactiveMessage)) {
    return null;
  }
  // GOWS has weird oneOf protobuf behaviour,
  // so we need to double interactiveMessage
  if (
    !lodash.isEmpty(
      (interactiveMessage as proto.Message.InteractiveMessage)
        .interactiveMessage,
    )
  ) {
    interactiveMessage = (
      interactiveMessage as proto.Message.InteractiveMessage
    ).interactiveMessage as proto.Message.IInteractiveMessage;
  }
  return interactiveMessage;
}

/**
 * Parsed buttonParamsJson of the native flow button with the given name
 */
export function nativeFlowButtonParams(
  interactive: proto.Message.IInteractiveMessage | null,
  name: string,
  logger: ILogger,
): any | null {
  const buttons = interactive?.nativeFlowMessage?.buttons;
  const button = buttons?.find(
    (item) => item?.name === name && item?.buttonParamsJson,
  );
  if (!button) {
    return null;
  }
  try {
    return JSON.parse(button.buttonParamsJson);
  } catch (error) {
    logger.warn(`Failed to parse '${name}' button params: ${error}`);
    return null;
  }
}
