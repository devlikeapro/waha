import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { SessionMonitorModule } from '@waha/modules/waha-session-monitor/session-monitor.module';
import { SessionPluginsModule } from '@waha/plugins/session.plugins.module';
import { SessionPluginsService } from '@waha/plugins/SessionPluginsService';

import { GuardSettingsRepository } from './GuardSettingsRepository';
import { GuardUsageStore } from './GuardUsageStore';
import { SendGuardInterceptor } from './SendGuardInterceptor';
import { SendGuardService } from './SendGuardService';
import { SendGuardPluginsProvider } from './send-guard.plugins';

@Module({
  imports: [SessionPluginsModule, SessionMonitorModule],
  providers: [
    GuardSettingsRepository,
    GuardUsageStore,
    SendGuardService,
    SendGuardPluginsProvider,
    {
      provide: APP_INTERCEPTOR,
      useClass: SendGuardInterceptor,
    },
  ],
  exports: [GuardSettingsRepository, SendGuardService],
})
/**
 * Anti-ban guardrails: daily / hourly / new contacts / number checks limits per session, random pauses and
 * "typing..." before messages, active hours, warmup, and an automatic stop on WhatsApp restriction signals.
 * Configure with WAHA_GUARD_* or from the /monitor page.
 */
export class SendGuardModule {
  constructor(
    sessionPlugins: SessionPluginsService,
    provider: SendGuardPluginsProvider,
  ) {
    sessionPlugins.register(provider);
  }
}
