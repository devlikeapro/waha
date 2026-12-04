import { Injectable } from '@nestjs/common';
import { getSessionMonitorDirectory } from '@waha/modules/waha-session-monitor/session-monitor.config';
import * as fs from 'fs/promises';
import * as lodash from 'lodash';
import * as path from 'path';

import { getEnvGuardLimits, GuardLimits } from './send-guard.config';

export type GuardOverrides = Partial<Omit<GuardLimits, 'warmup'>> & {
  warmup?: Partial<GuardLimits['warmup']>;
};

export interface GuardSettings {
  global: GuardOverrides;
  sessions: Record<string, GuardOverrides>;
}

/**
 * Guardrail settings saved from the monitor page / API (JSON file next to the sessions).
 * Changing them applies immediately, no session restart.
 */
@Injectable()
export class GuardSettingsRepository {
  private cache: GuardSettings | null = null;
  private readonly file = path.join(
    getSessionMonitorDirectory(),
    'guard-settings.json',
  );

  async get(): Promise<GuardSettings> {
    if (this.cache) {
      return this.cache;
    }
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      this.cache = { global: data.global ?? {}, sessions: data.sessions ?? {} };
    } catch (error) {
      this.cache = { global: {}, sessions: {} };
    }
    return this.cache;
  }

  async effective(session: string): Promise<GuardLimits> {
    const settings = await this.get();
    return lodash.merge(
      {},
      getEnvGuardLimits(),
      settings.global,
      settings.sessions[session] ?? {},
    );
  }

  async saveGlobal(overrides: GuardOverrides): Promise<GuardSettings> {
    const settings = await this.get();
    settings.global = overrides;
    await this.write(settings);
    return settings;
  }

  async saveSession(
    session: string,
    overrides: GuardOverrides | null,
  ): Promise<GuardSettings> {
    const settings = await this.get();
    if (overrides && Object.keys(overrides).length > 0) {
      settings.sessions[session] = overrides;
    } else {
      delete settings.sessions[session];
    }
    await this.write(settings);
    return settings;
  }

  private async write(settings: GuardSettings) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(settings, null, 2));
    await fs.rename(tmp, this.file);
    this.cache = settings;
  }
}
