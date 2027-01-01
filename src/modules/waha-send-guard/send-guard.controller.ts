import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { SessionManager } from '@waha/core/abc/manager.abc';
import type { WhatsappSession } from '@waha/core/abc/session.abc';
import { Action } from '@waha/core/auth/casl.types';
import { CanServer, CanSession, FromParam } from '@waha/core/auth/policies';
import { CheckPolicies } from '@waha/core/auth/policies.decorator';
import { PoliciesGuard } from '@waha/core/auth/policies.guard';
import {
  SessionLogs,
  SessionLogType,
} from '@waha/modules/waha-session-monitor/SessionLogsStore';
import { SessionApiParam } from '@waha/nestjs/params/SessionApiParam';
import { WAHAValidationPipe } from '@waha/nestjs/pipes/WAHAValidationPipe';
import * as lodash from 'lodash';

import {
  GuardOverrides,
  GuardSettingsRepository,
} from './GuardSettingsRepository';
import {
  dayKey,
  getEnvGuardLimits,
  isValidTimezone,
} from './send-guard.config';
import { GuardSettingsRequest } from './send-guard.dto';
import { SendGuardService } from './SendGuardService';

function toOverrides(
  request: GuardSettingsRequest,
  timezone: string | null,
): GuardOverrides {
  if (request.timezone && !isValidTimezone(request.timezone)) {
    throw new BadRequestException(`Unknown timezone '${request.timezone}'`);
  }
  if (
    request.minDelaySeconds != null &&
    request.maxDelaySeconds != null &&
    request.minDelaySeconds > request.maxDelaySeconds
  ) {
    throw new BadRequestException('minDelaySeconds must be <= maxDelaySeconds');
  }
  const overrides: GuardOverrides = lodash.omitBy(
    { ...request, warmup: undefined },
    (value) => value === undefined,
  );
  if (overrides.activeHours === '') {
    overrides.activeHours = null;
  }
  if (overrides.timezone === '') {
    overrides.timezone = null;
  }
  if (request.warmup) {
    const warmup = lodash.omitBy(
      { ...request.warmup },
      (value) => value === undefined,
    );
    if (warmup.enabled && !warmup.startDate) {
      warmup.startDate = dayKey(Date.now(), timezone);
    }
    overrides.warmup = warmup;
  }
  return overrides;
}

@ApiSecurity('api_key')
@Controller('api/monitor')
@ApiTags('🔍 Observability')
@UseGuards(PoliciesGuard)
export class SendGuardController {
  constructor(
    private manager: SessionManager,
    private settings: GuardSettingsRepository,
    private guard: SendGuardService,
  ) {}

  private runtimeSession(name: string): WhatsappSession | null {
    try {
      return this.manager.getSession(name);
    } catch (error) {
      return null;
    }
  }

  @Get('guard')
  @ApiOperation({
    summary:
      'Anti-ban guardrails - defaults (env), global and per session overrides',
  })
  @CheckPolicies(CanServer(Action.Manage))
  async getGuard() {
    const settings = await this.settings.get();
    return {
      defaults: getEnvGuardLimits(),
      global: settings.global,
      sessions: settings.sessions,
    };
  }

  @Put('guard')
  @ApiOperation({
    summary:
      'Set the anti-ban guardrails for every session (overrides the WAHA_GUARD_* env)',
  })
  @CheckPolicies(CanServer(Action.Manage))
  @UsePipes(new WAHAValidationPipe())
  async setGuard(@Body() request: GuardSettingsRequest) {
    const timezone = request.timezone || getEnvGuardLimits().timezone;
    await this.settings.saveGlobal(toOverrides(request, timezone));
    return this.getGuard();
  }

  @Get('sessions/:session/guard')
  @SessionApiParam
  @ApiOperation({
    summary:
      'Anti-ban status of the session - usage today, effective limits, WhatsApp restrictions',
  })
  @CheckPolicies(CanSession(Action.Read, FromParam('session')))
  async getSessionGuard(@Param('session') session: string) {
    const settings = await this.settings.get();
    const status = await this.guard.status(
      session,
      this.runtimeSession(session),
    );
    return { ...status, overrides: settings.sessions[session] ?? {} };
  }

  @Put('sessions/:session/guard')
  @SessionApiParam
  @ApiOperation({
    summary: 'Override the anti-ban guardrails for this session',
  })
  @CheckPolicies(CanSession(Action.Setting, FromParam('session')))
  @UsePipes(new WAHAValidationPipe())
  async setSessionGuard(
    @Param('session') session: string,
    @Body() request: GuardSettingsRequest,
  ) {
    const current = await this.guard.limits(session);
    await this.settings.saveSession(
      session,
      toOverrides(request, request.timezone || current.timezone),
    );
    SessionLogs.add(session, {
      timestamp: Date.now(),
      level: 'info',
      type: SessionLogType.GUARD,
      component: 'Anti-ban',
      message: 'Session anti-ban settings updated',
      details: JSON.stringify(request),
    });
    return this.getSessionGuard(session);
  }

  @Delete('sessions/:session/guard')
  @SessionApiParam
  @ApiOperation({
    summary: 'Remove the session overrides - back to the global guardrails',
  })
  @CheckPolicies(CanSession(Action.Setting, FromParam('session')))
  async resetSessionGuard(@Param('session') session: string) {
    await this.settings.saveSession(session, null);
    return this.getSessionGuard(session);
  }
}
