import {
  Controller,
  Get,
  Header,
  MiddlewareConsumer,
  Module,
  NestModule,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { WhatsappConfigService } from '@waha/config.service';
import { Auth } from '@waha/core/auth/config';
import { BasicAuthFunction } from '@waha/core/auth/basicAuth';
import { HttpPathsModule } from '@waha/plugins/http.paths.module';
import { HttpPathsService } from '@waha/plugins/HttpPathsService';
import { SessionPluginsModule } from '@waha/plugins/session.plugins.module';
import { SessionPluginsService } from '@waha/plugins/SessionPluginsService';
import * as fs from 'fs';
import * as path from 'path';

import { EmailSender } from './EmailSender';
import { NotificationSettingsRepository } from './NotificationSettingsRepository';
import { SessionAlertsService } from './SessionAlertsService';
import { SessionMonitorConfig } from './session-monitor.config';
import { SessionMonitorPluginsProvider } from './session-monitor.plugins';
import { SessionLogs } from './SessionLogsStore';

const MONITOR_URI = '/monitor';

/**
 * Monitor page - a single static HTML file that talks to /api/monitor/* with the API key
 */
@ApiExcludeController()
@Controller('monitor')
export class SessionMonitorPageController {
  private html: string | null = null;

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-cache')
  page(): string {
    if (!this.html) {
      // compiled to dist/modules/waha-session-monitor; the html is copied next to it by nest-cli.json
      this.html = fs.readFileSync(
        path.join(__dirname, 'ui', 'monitor.html'),
        'utf8',
      );
    }
    return this.html;
  }
}

@Module({
  imports: [SessionPluginsModule, HttpPathsModule],
  controllers: [SessionMonitorPageController],
  providers: [
    WhatsappConfigService,
    SessionMonitorConfig,
    EmailSender,
    NotificationSettingsRepository,
    SessionAlertsService,
    SessionMonitorPluginsProvider,
  ],
  exports: [
    SessionMonitorConfig,
    EmailSender,
    NotificationSettingsRepository,
    SessionAlertsService,
  ],
})
/**
 * Keeps the logs of every session (status changes with a diagnosis, warnings, errors) and sends an email
 * when a session goes down (FAILED, logged out, stuck reconnecting) - and when it is back.
 * The /monitor page shows the logs and lets you set the recipients.
 */
export class SessionMonitorModule implements NestModule, OnApplicationShutdown {
  constructor(
    sessionPlugins: SessionPluginsService,
    provider: SessionMonitorPluginsProvider,
    httpPaths: HttpPathsService,
  ) {
    sessionPlugins.register(provider);
    // Same protection as the dashboard - its basic auth (if set) instead of the swagger one
    httpPaths.register({ prefix: MONITOR_URI, include: { authBasic: false } });
  }

  configure(consumer: MiddlewareConsumer) {
    const username = Auth.dashboard.username.value;
    const password = Auth.dashboard.password.value;
    if (username && password) {
      consumer
        .apply(BasicAuthFunction(username, password))
        .forRoutes('monitor');
    }
  }

  onApplicationShutdown() {
    SessionLogs.flush();
  }
}
