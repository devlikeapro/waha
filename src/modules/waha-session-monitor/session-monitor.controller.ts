import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { SessionManager } from '@waha/core/abc/manager.abc';
import { FilterSessions } from '@waha/core/auth/casl.ability';
import { Action } from '@waha/core/auth/casl.types';
import { CanServer, CanSession, FromParam } from '@waha/core/auth/policies';
import { CheckPolicies } from '@waha/core/auth/policies.decorator';
import { PoliciesGuard } from '@waha/core/auth/policies.guard';
import { SessionApiParam } from '@waha/nestjs/params/SessionApiParam';
import { WAHAValidationPipe } from '@waha/nestjs/pipes/WAHAValidationPipe';
import * as lodash from 'lodash';

import { EmailSender } from './EmailSender';
import { NotificationSettingsRepository } from './NotificationSettingsRepository';
import { SessionAlertsService } from './SessionAlertsService';
import { SessionMonitorConfig } from './session-monitor.config';
import {
  GlobalNotificationsRequest,
  SessionLogsQuery,
  SessionNotificationsRequest,
  TestNotificationRequest,
} from './session-monitor.dto';
import { SessionLogs, SessionLogType } from './SessionLogsStore';

@ApiSecurity('api_key')
@Controller('api/monitor')
@ApiTags('🔍 Observability')
@UseGuards(PoliciesGuard)
export class SessionMonitorController {
  constructor(
    private manager: SessionManager,
    private config: SessionMonitorConfig,
    private sender: EmailSender,
    private settings: NotificationSettingsRepository,
    private alerts: SessionAlertsService,
  ) {}

  @Get('sessions')
  @ApiOperation({
    summary:
      'Sessions overview - status, last status change, last problem and notification settings',
  })
  @CheckPolicies(CanSession(Action.List))
  async overview(@Req() req) {
    let sessions = await this.manager.getSessions(true);
    if (!req.user?.isAdmin) {
      sessions = FilterSessions(req.ability, Action.Retrieve, sessions);
    }
    const result = [];
    for (const session of lodash.sortBy(sessions, 'name')) {
      result.push({
        name: session.name,
        status: session.status,
        me: session.me ?? null,
        lastStatusChange: SessionLogs.lastStatus(session.name),
        lastProblem: SessionLogs.lastProblem(session.name),
        notifications: await this.settings.getSession(session.name),
        recipients: await this.alerts.recipients(session.name),
      });
    }
    return result;
  }

  @Get('sessions/:session/logs')
  @SessionApiParam
  @ApiOperation({
    summary:
      'Get the session logs - status changes (with a diagnosis), warnings, errors and sent notifications',
    description:
      'Kept in memory and in .sessions/monitor/logs/<session>.jsonl (WAHA_SESSION_LOGS_MAX_ENTRIES per session), so they survive restarts.',
  })
  @CheckPolicies(CanSession(Action.Read, FromParam('session')))
  @UsePipes(new WAHAValidationPipe())
  logs(@Param('session') session: string, @Query() query: SessionLogsQuery) {
    return SessionLogs.list(session, {
      limit: query.limit,
      minLevel: query.level,
      type: query.type,
    });
  }

  @Delete('sessions/:session/logs')
  @SessionApiParam
  @ApiOperation({ summary: 'Clear the session logs' })
  @CheckPolicies(CanSession(Action.Setting, FromParam('session')))
  clearLogs(@Param('session') session: string) {
    SessionLogs.clear(session);
    return { success: true };
  }

  @Get('notifications')
  @ApiOperation({
    summary: 'Get notification settings (SMTP status, recipients, delays)',
  })
  @CheckPolicies(CanServer(Action.Manage))
  async getNotifications() {
    const settings = await this.settings.get();
    return {
      smtp: {
        configured: this.sender.configured,
        ...this.sender.info,
      },
      envEmails: this.config.envEmails,
      emails: settings.emails,
      sessions: settings.sessions,
      delaySeconds: this.config.delayMs / 1000,
      cooldownSeconds: this.config.cooldownMs / 1000,
      recovery: this.config.recoveryEnabled,
      logs: {
        enabled: SessionLogs.enabled,
        persist: SessionLogs.persist,
        maxEntries: SessionLogs.maxEntries,
        directory: SessionLogs.directory,
      },
    };
  }

  @Put('notifications')
  @ApiOperation({ summary: 'Set the emails notified for every session' })
  @CheckPolicies(CanServer(Action.Manage))
  @UsePipes(new WAHAValidationPipe())
  async setNotifications(@Body() request: GlobalNotificationsRequest) {
    const emails = lodash.uniq(request.emails);
    await this.settings.saveGlobal(emails);
    return this.getNotifications();
  }

  @Put('sessions/:session/notifications')
  @SessionApiParam
  @ApiOperation({
    summary: 'Set the emails notified for this session, or mute it',
  })
  @CheckPolicies(CanSession(Action.Setting, FromParam('session')))
  @UsePipes(new WAHAValidationPipe())
  async setSessionNotifications(
    @Param('session') session: string,
    @Body() request: SessionNotificationsRequest,
  ) {
    const result = await this.settings.saveSession(session, {
      enabled: request.enabled ?? true,
      emails: lodash.uniq(request.emails),
    });
    SessionLogs.add(session, {
      timestamp: Date.now(),
      level: 'info',
      type: SessionLogType.NOTIFICATION,
      component: 'Notifications',
      message: result.enabled
        ? `Notifications updated: ${
            result.emails.join(', ') || '(global emails only)'
          }`
        : 'Notifications disabled for this session',
    });
    return {
      ...result,
      recipients: await this.alerts.recipients(session),
    };
  }

  @Post('notifications/test')
  @ApiOperation({
    summary: 'Send a test email to check the SMTP configuration',
  })
  @CheckPolicies(CanServer(Action.Manage))
  @UsePipes(new WAHAValidationPipe())
  async test(@Body() request: TestNotificationRequest) {
    let to: string[];
    if (request.email) {
      to = [request.email];
    } else if (request.session) {
      to = await this.alerts.recipients(request.session);
    } else {
      const settings = await this.settings.get();
      to = lodash.uniq([...this.config.envEmails, ...settings.emails]);
    }
    if (to.length === 0) {
      throw new BadRequestException('No recipients - add an email first');
    }
    if (!this.sender.configured) {
      throw new BadRequestException(
        'SMTP is not configured - set WAHA_SMTP_HOST, WAHA_SMTP_PORT, WAHA_SMTP_USER, WAHA_SMTP_PASSWORD, WAHA_SMTP_FROM',
      );
    }
    try {
      await this.alerts.sendTest(to);
    } catch (error) {
      throw new BadRequestException(`SMTP error: ${error?.message ?? error}`);
    }
    return { success: true, to: to };
  }
}
