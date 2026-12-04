import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WhatsappConfigService } from '@waha/config.service';
import { parseBool } from '@waha/helpers';
import * as os from 'os';
import * as path from 'path';

enum Env {
  WAHA_SMTP_HOST = 'WAHA_SMTP_HOST',
  WAHA_SMTP_PORT = 'WAHA_SMTP_PORT',
  WAHA_SMTP_SECURE = 'WAHA_SMTP_SECURE',
  WAHA_SMTP_USER = 'WAHA_SMTP_USER',
  WAHA_SMTP_PASSWORD = 'WAHA_SMTP_PASSWORD',
  WAHA_SMTP_FROM = 'WAHA_SMTP_FROM',
  WAHA_SMTP_TLS_REJECT_UNAUTHORIZED = 'WAHA_SMTP_TLS_REJECT_UNAUTHORIZED',
  WAHA_NOTIFICATIONS_EMAILS = 'WAHA_NOTIFICATIONS_EMAILS',
  WAHA_NOTIFICATIONS_DELAY_SECONDS = 'WAHA_NOTIFICATIONS_DELAY_SECONDS',
  WAHA_NOTIFICATIONS_COOLDOWN_SECONDS = 'WAHA_NOTIFICATIONS_COOLDOWN_SECONDS',
  WAHA_NOTIFICATIONS_RECOVERY = 'WAHA_NOTIFICATIONS_RECOVERY',
  WAHA_NOTIFICATIONS_LOG_LINES = 'WAHA_NOTIFICATIONS_LOG_LINES',
  WAHA_NOTIFICATIONS_SERVER_NAME = 'WAHA_NOTIFICATIONS_SERVER_NAME',
  WAHA_PUBLIC_URL = 'WAHA_PUBLIC_URL',
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  password: string | null;
  from: string;
  rejectUnauthorized: boolean;
}

/**
 * Where the monitor keeps its files (session logs, notification settings).
 * Next to the sessions, so it survives container restarts when ./.sessions is a volume.
 */
export function getSessionMonitorDirectory(): string {
  const base = process.env.WAHA_LOCAL_STORE_BASE_DIR || './.sessions';
  return path.resolve(base, 'monitor');
}

export function splitEmails(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(/[,;\s]+/)
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

@Injectable()
export class SessionMonitorConfig {
  constructor(
    private configService: ConfigService,
    private whatsappConfig: WhatsappConfigService,
  ) {}

  private getInt(key: Env, fallback: number): number {
    const value = parseInt(this.configService.get(key, ''), 10);
    if (Number.isNaN(value) || value < 0) {
      return fallback;
    }
    return value;
  }

  get smtp(): SmtpConfig | null {
    const host = this.configService.get(Env.WAHA_SMTP_HOST, '');
    if (!host) {
      return null;
    }
    const port = this.getInt(Env.WAHA_SMTP_PORT, 587);
    const secureEnv = this.configService.get(Env.WAHA_SMTP_SECURE, '');
    const secure = secureEnv ? parseBool(secureEnv) : port === 465;
    const user = this.configService.get(Env.WAHA_SMTP_USER, '') || null;
    const password = this.configService.get(Env.WAHA_SMTP_PASSWORD, '') || null;
    const from =
      this.configService.get(Env.WAHA_SMTP_FROM, '') ||
      user ||
      `waha@${os.hostname()}`;
    const rejectEnv = this.configService.get(
      Env.WAHA_SMTP_TLS_REJECT_UNAUTHORIZED,
      '',
    );
    return {
      host: host,
      port: port,
      secure: secure,
      user: user,
      password: password,
      from: from,
      rejectUnauthorized: rejectEnv ? parseBool(rejectEnv) : true,
    };
  }

  /**
   * Recipients configured through the environment - always notified, in addition to the ones saved from the UI/API
   */
  get envEmails(): string[] {
    return splitEmails(this.configService.get(Env.WAHA_NOTIFICATIONS_EMAILS));
  }

  /**
   * How long a session may stay "down" (FAILED, disconnected, logged out) before we send an alert.
   * Avoids emails for the short reconnects engines do on their own.
   */
  get delayMs(): number {
    return this.getInt(Env.WAHA_NOTIFICATIONS_DELAY_SECONDS, 120) * 1000;
  }

  /**
   * Minimum time between two "down" alerts for the same session
   */
  get cooldownMs(): number {
    return this.getInt(Env.WAHA_NOTIFICATIONS_COOLDOWN_SECONDS, 1800) * 1000;
  }

  get recoveryEnabled(): boolean {
    const value = this.configService.get(Env.WAHA_NOTIFICATIONS_RECOVERY, '');
    if (!value) {
      return true;
    }
    return parseBool(value);
  }

  get logLines(): number {
    return this.getInt(Env.WAHA_NOTIFICATIONS_LOG_LINES, 30);
  }

  get serverName(): string {
    return (
      this.configService.get(Env.WAHA_NOTIFICATIONS_SERVER_NAME, '') ||
      os.hostname()
    );
  }

  get publicUrl(): string {
    const url =
      this.configService.get(Env.WAHA_PUBLIC_URL, '') ||
      this.whatsappConfig.baseUrl;
    return url.replace(/\/$/, '');
  }
}
