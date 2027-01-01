import { Injectable } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';

import { getSessionMonitorDirectory } from './session-monitor.config';

export interface SessionNotificationSettings {
  // false mutes every alert for the session (global recipients included)
  enabled: boolean;
  emails: string[];
}

export interface NotificationSettings {
  // notified for every session
  emails: string[];
  sessions: Record<string, SessionNotificationSettings>;
}

function emptySettings(): NotificationSettings {
  return { emails: [], sessions: {} };
}

/**
 * Notification recipients saved from the monitor page / API - a small JSON file next to the sessions,
 * so changing them never restarts a session (unlike the session config).
 */
@Injectable()
export class NotificationSettingsRepository {
  private cache: NotificationSettings | null = null;
  private readonly file = path.join(
    getSessionMonitorDirectory(),
    'notifications.json',
  );

  async get(): Promise<NotificationSettings> {
    if (this.cache) {
      return this.cache;
    }
    try {
      const content = await fs.readFile(this.file, 'utf8');
      const data = JSON.parse(content);
      this.cache = {
        emails: data.emails ?? [],
        sessions: data.sessions ?? {},
      };
    } catch (error) {
      this.cache = emptySettings();
    }
    return this.cache;
  }

  async getSession(session: string): Promise<SessionNotificationSettings> {
    const settings = await this.get();
    return settings.sessions[session] ?? { enabled: true, emails: [] };
  }

  async saveGlobal(emails: string[]): Promise<NotificationSettings> {
    const settings = await this.get();
    settings.emails = emails;
    await this.write(settings);
    return settings;
  }

  async saveSession(
    session: string,
    value: SessionNotificationSettings,
  ): Promise<SessionNotificationSettings> {
    const settings = await this.get();
    settings.sessions[session] = value;
    await this.write(settings);
    return value;
  }

  private async write(settings: NotificationSettings) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(settings, null, 2));
    await fs.rename(tmp, this.file);
    this.cache = settings;
  }
}
