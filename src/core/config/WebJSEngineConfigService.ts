import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseDurationMs } from '@waha/nestjs/validation/IsDuration';

import { WebJSConfig } from '../../core/engines/webjs/session.webjs.core';

@Injectable()
export class WebJSEngineConfigService {
  constructor(protected configService: ConfigService) {}

  getConfig(): WebJSConfig {
    let webVersion = this.configService.get<string>(
      'WAHA_WEBJS_WEB_VERSION',
      undefined,
    );
    if (webVersion === '2.2412.54-videofix') {
      // Deprecated version
      webVersion = undefined;
    }
    return {
      webVersion: webVersion,
      cacheType: this.getCacheType(),
      puppeteerArgs: this.getPuppeterArgs(),
      remoteAuth: {
        backupSyncIntervalMs: this.getBackupIntervalMs(),
      },
    };
  }

  getCacheType(): 'local' | 'none' {
    const cacheType = this.configService
      .get<string>('WAHA_WEBJS_CACHE_TYPE', 'none')
      .toLowerCase();
    if (cacheType != 'local' && cacheType != 'none') {
      throw new Error(
        'Invalid cache type, only "local" and "none" are allowed',
      );
    }

    return cacheType;
  }

  getPuppeterArgs(): string[] {
    const args = this.configService.get<string>('WAHA_WEBJS_PUPPETER_ARGS', '');
    return args
      .split(' ')
      .map((arg) => arg.trim())
      .filter(Boolean);
  }

  /**
   * Periodic session backup interval for remote (PostgreSQL, MongoDB) auth storage.
   */
  getBackupIntervalMs(): number {
    const value = this.configService.get<string>(
      'WAHA_WEBJS_BACKUP_INTERVAL',
      '60s',
    );
    const interval = parseDurationMs(value);
    if (interval === null || interval < 60_000) {
      throw new Error(
        'WAHA_WEBJS_BACKUP_INTERVAL must be a duration of at least 60s, like "60s" or "5m"',
      );
    }
    return interval;
  }
}
