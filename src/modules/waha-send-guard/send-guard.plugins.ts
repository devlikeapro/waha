import { Injectable } from '@nestjs/common';
import type { WhatsappSession } from '@waha/core/abc/session.abc';
import { PluginOptions } from '@waha/core/abc/session.plugin';
import { SessionPluginsProvider } from '@waha/plugins/SessionPluginsService';

import { SendGuardPlugin } from './SendGuardPlugin';
import { SendGuardService } from './SendGuardService';

@Injectable()
export class SendGuardPluginsProvider implements SessionPluginsProvider {
  constructor(private guard: SendGuardService) {}

  plugins(session: WhatsappSession): PluginOptions[] {
    return [SendGuardPlugin.with(null, { guard: this.guard })];
  }
}
