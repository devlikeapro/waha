import { diagnose } from '@waha/modules/waha-session-monitor/diagnosis';
import {
  parseLogArguments,
  SessionLogEntry,
  SessionLogType,
} from '@waha/modules/waha-session-monitor/SessionLogsStore';

function log(level: any, message: string): SessionLogEntry {
  return {
    timestamp: Date.now(),
    level: level,
    type: SessionLogType.LOG,
    message: message,
  };
}

describe('parseLogArguments', () => {
  it('formats a message with interpolation', () => {
    expect(parseLogArguments(['Hello %s', 'world'])).toEqual({
      message: 'Hello world',
      details: null,
    });
  });

  it('takes the message and details from an object', () => {
    const result = parseLogArguments([{ session: 'x', code: 401 }, 'Closed']);
    expect(result.message).toBe('Closed');
    expect(JSON.parse(result.details)).toEqual({ code: 401 });
  });

  it('serializes errors', () => {
    const result = parseLogArguments([new Error('boom'), 'Failed']);
    expect(result.message).toBe('Failed: boom');
    expect(JSON.parse(result.details).message).toBe('boom');
  });
});

describe('diagnose', () => {
  it('uses the engine reason first', () => {
    const result = diagnose(
      'FAILED',
      'WORKING',
      { reason: { event: 'TemporaryBan' } },
      [],
    );
    expect(result.title).toContain('banned');
  });

  it('reads the recent error logs', () => {
    const logs = [
      log('info', 'Session started'),
      log('error', 'The browser has been disconnected'),
    ];
    expect(diagnose('FAILED', 'WORKING', null, logs).title).toContain(
      'browser',
    );
  });

  it('explains a lost authentication', () => {
    expect(diagnose('SCAN_QR_CODE', 'WORKING', null, []).title).toContain('QR');
  });

  it('falls back on a generic failure', () => {
    expect(
      diagnose('FAILED', 'STARTING', null, [log('info', 'ok')]).title,
    ).toBe('Session failed');
  });
});
