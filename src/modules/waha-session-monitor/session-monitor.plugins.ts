import { Injectable } from '@nestjs/common';
import type { WhatsappSession } from '@waha/core/abc/session.abc';
import { PluginOptions } from '@waha/core/abc/session.plugin';
import { SessionPluginsProvider } from '@waha/plugins/SessionPluginsService';

import { SessionAlertsService } from './SessionAlertsService';
import { SessionMonitorPlugin } from './SessionMonitorPlugin';

@Injectable()
export class SessionMonitorPluginsProvider implements SessionPluginsProvider {
  constructor(private alerts: SessionAlertsService) {}

  plugins(session: WhatsappSession): PluginOptions[] {
    return [SessionMonitorPlugin.with(null, { alerts: this.alerts })];
  }
}
