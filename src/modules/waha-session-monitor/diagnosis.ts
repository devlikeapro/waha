import { WAHASessionStatus } from '@waha/structures/enums.dto';

import { SessionLogEntry } from './SessionLogsStore';

export interface Diagnosis {
  // short title, e.g. "Logged out by WhatsApp"
  title: string;
  // what probably happened
  explanation: string;
  // what to do about it
  action: string;
}

interface Rule {
  pattern: RegExp;
  diagnosis: Diagnosis;
}

const RESCAN =
  'Open the dashboard, restart the session and scan the QR code again with the phone.';

const REASON_EVENTS: Record<string, Diagnosis> = {
  LoggedOut: {
    title: 'Logged out by WhatsApp',
    explanation:
      'The device was removed from the phone (WhatsApp > Linked devices), the phone stayed offline for too long (~14 days) or WhatsApp invalidated the session.',
    action: RESCAN,
  },
  TemporaryBan: {
    title: 'Number temporarily banned',
    explanation:
      'WhatsApp temporarily blocked this number (bulk sending, reports, messages to unknown contacts...).',
    action:
      'Wait until the ban ends (see the details), then lower the sending volume and rate.',
  },
  ClientOutdated: {
    title: 'WAHA version is outdated',
    explanation: 'WhatsApp rejects the client version WAHA uses.',
    action: 'Update the WAHA Docker image and restart the session.',
  },
  ConnectFailure: {
    title: 'Connection refused by WhatsApp',
    explanation:
      'WhatsApp servers refused the connection (restricted account, invalid session or network / proxy issue).',
    action:
      'Check the network and the proxy, then restart the session. If it keeps failing, scan the QR code again.',
  },
  CATRefreshError: {
    title: 'Failed to refresh the authentication',
    explanation: 'WAHA could not renew the authentication token with WhatsApp.',
    action: 'Restart the session. If it keeps failing, scan the QR code again.',
  },
  StreamReplaced: {
    title: 'Session opened somewhere else',
    explanation:
      'The same session runs somewhere else at the same time (two WAHA containers sharing the sessions folder, or an overlapping restart).',
    action:
      'Make sure only one WAHA instance uses this session, then restart it.',
  },
};

// Checked against the recent warning / error logs of the session, first match wins
const LOG_RULES: Rule[] = [
  {
    pattern:
      /logged out|loggedOut|LOGOUT|status ?code:? ?401|\b401\b.*(close|connection)/i,
    diagnosis: REASON_EVENTS.LoggedOut,
  },
  {
    pattern: /temporary ban|banned|\b403\b/i,
    diagnosis: REASON_EVENTS.TemporaryBan,
  },
  {
    pattern: /failed to authenticate|auth(entication)?[ _]failure/i,
    diagnosis: {
      title: 'Authentication failed',
      explanation:
        'The saved credentials of the session are not valid anymore (session removed on the phone or corrupted auth files).',
      action: RESCAN,
    },
  },
  {
    pattern: /stream replaced|conflict|\b440\b/i,
    diagnosis: REASON_EVENTS.StreamReplaced,
  },
  {
    pattern: /stuck in STARTING/i,
    diagnosis: {
      title: 'Stuck while starting',
      explanation:
        'The session could not connect in time (slow network, proxy, or WhatsApp servers unreachable).',
      action:
        'Check the internet connection / proxy of the server and restart the session.',
    },
  },
  {
    pattern: /QR code has not been scanned/i,
    diagnosis: {
      title: 'QR code not scanned',
      explanation: 'The QR code expired before being scanned.',
      action: RESCAN,
    },
  },
  {
    pattern:
      /browser has been disconnected|Target closed|Protocol error|Navigation timeout|Execution context was destroyed|chrom(e|ium)/i,
    diagnosis: {
      title: 'The browser (Chrome) crashed',
      explanation:
        'The browser used by the WEBJS / WPP engine closed or stopped responding (often not enough memory in the container).',
      action:
        'Check the available RAM (docker stats), increase the container memory / shm_size, or switch to the lighter NOWEB / GOWS engines.',
    },
  },
  {
    pattern:
      /proxy|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|socket hang up|getaddrinfo|network/i,
    diagnosis: {
      title: 'Network issue',
      explanation:
        'The server cannot reach WhatsApp (DNS, firewall, proxy or internet outage).',
      action:
        'Check the server internet connection, the DNS (add 1.1.1.1 / 8.8.8.8 in docker-compose) and the proxy, if any.',
    },
  },
  {
    pattern: /ENOSPC|no space left/i,
    diagnosis: {
      title: 'Disk is full',
      explanation:
        'The server disk is full, the session cannot save its data anymore.',
      action: 'Free some disk space, then restart the session.',
    },
  },
];

function fromLogs(logs: SessionLogEntry[]): Diagnosis | null {
  const problems = logs
    .filter(
      (entry) =>
        entry.level === 'warn' ||
        entry.level === 'error' ||
        entry.level === 'fatal',
    )
    .reverse();
  for (const entry of problems) {
    const text = `${entry.message} ${entry.details ?? ''}`;
    for (const rule of LOG_RULES) {
      if (rule.pattern.test(text)) {
        return rule.diagnosis;
      }
    }
  }
  return null;
}

/**
 * Best guess of what happened to the session, from the status, its data (reason) and the recent logs
 */
export function diagnose(
  status: string,
  previousStatus: string | null,
  data: any,
  logs: SessionLogEntry[],
): Diagnosis {
  const event = data?.reason?.event;
  if (event && REASON_EVENTS[event]) {
    return REASON_EVENTS[event];
  }
  const found = fromLogs(logs);
  if (found) {
    return found;
  }
  switch (status) {
    case WAHASessionStatus.SCAN_QR_CODE:
      if (
        previousStatus === WAHASessionStatus.WORKING ||
        previousStatus === WAHASessionStatus.STARTING
      ) {
        return {
          title: 'QR code must be scanned again',
          explanation:
            'The session is not authenticated anymore: WhatsApp unlinked this device or the session expired.',
          action: RESCAN,
        };
      }
      return {
        title: 'Waiting for the QR code',
        explanation: 'The session is waiting for the QR code to be scanned.',
        action: RESCAN,
      };
    case WAHASessionStatus.STARTING:
      return {
        title: 'Reconnecting for too long',
        explanation:
          'The session keeps trying to (re)connect without success (network, proxy, WhatsApp servers or browser).',
        action:
          'Look at the latest logs below, then restart the session if needed.',
      };
    case WAHASessionStatus.FAILED:
      return {
        title: 'Session failed',
        explanation:
          'The WhatsApp engine reported an error without a specific reason. The latest logs below show what happened right before.',
        action:
          'Restart the session. If it goes FAILED again, scan the QR code again.',
      };
    case WAHASessionStatus.WORKING:
      return {
        title: 'Session is working',
        explanation: 'The session is connected and working.',
        action: 'Nothing to do.',
      };
    case WAHASessionStatus.STOPPED:
      return {
        title: 'Session stopped',
        explanation:
          'The session was stopped (manually, through the API, or the server shut down).',
        action: 'Start the session if it should be running.',
      };
    default:
      return {
        title: status,
        explanation: `The session moved to the ${status} status.`,
        action: 'Look at the logs.',
      };
  }
}
