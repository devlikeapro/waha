import { Diagnosis } from './diagnosis';
import { SessionLogEntry, SessionLogType } from './SessionLogsStore';

export interface AlertEmailContext {
  kind: 'down' | 'recovered' | 'test' | 'warning';
  session: string;
  status: string;
  serverName: string;
  since: number | null;
  diagnosis: Diagnosis | null;
  timeline: SessionLogEntry[];
  logs: SessionLogEntry[];
  monitorUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(timestamp: number): string {
  return new Date(timestamp)
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d+Z$/, ' UTC');
}

function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) {
    return 'less than a minute';
  }
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}min`;
}

function logBody(entry: SessionLogEntry): string {
  if (entry.type === SessionLogType.STATUS) {
    return `${entry.previousStatus ?? '-'} -> ${entry.status}`;
  }
  const component = entry.component ? `[${entry.component}] ` : '';
  const details = entry.details ? ` ${entry.details}` : '';
  return `${component}${entry.message}${details}`;
}

function logLevel(entry: SessionLogEntry): string {
  if (entry.type === SessionLogType.STATUS) {
    return 'STATUS';
  }
  return entry.level.toUpperCase();
}

function logLine(entry: SessionLogEntry): string {
  return `${formatDate(entry.timestamp)} ${logLevel(entry)} ${logBody(entry)}`;
}

export function subjectFor(context: AlertEmailContext): string {
  const where = `[WAHA ${context.serverName}]`;
  switch (context.kind) {
    case 'down':
      return `🔴 ${where} Session "${context.session}" is down: ${
        context.diagnosis?.title ?? context.status
      }`;
    case 'recovered':
      return `🟢 ${where} Session "${context.session}" is back`;
    case 'test':
      return `${where} Notifications test email`;
    case 'warning':
      return `⚠️ ${where} Session "${context.session}": ${
        context.diagnosis?.title ?? 'warning'
      }`;
  }
}

export function renderText(context: AlertEmailContext): string {
  const lines: string[] = [];
  if (context.kind === 'test') {
    lines.push('WAHA email notifications work.');
    lines.push(`Server: ${context.serverName}`);
    lines.push(`Monitor: ${context.monitorUrl}`);
    return lines.join('\n');
  }
  lines.push(`Session: ${context.session}`);
  lines.push(`Server: ${context.serverName}`);
  lines.push(`Current status: ${context.status}`);
  if (context.since) {
    lines.push(
      `Since: ${formatDate(context.since)} (${formatDuration(
        Date.now() - context.since,
      )})`,
    );
  }
  if (context.diagnosis) {
    lines.push('');
    lines.push(`Probable cause: ${context.diagnosis.title}`);
    lines.push(context.diagnosis.explanation);
    lines.push(`What to do: ${context.diagnosis.action}`);
  }
  if (context.timeline.length > 0) {
    lines.push('');
    lines.push('Status history:');
    for (const entry of context.timeline) {
      lines.push(`  ${logLine(entry)}`);
    }
  }
  if (context.logs.length > 0) {
    lines.push('');
    lines.push('Latest logs:');
    for (const entry of context.logs) {
      lines.push(`  ${logLine(entry)}`);
    }
  }
  lines.push('');
  lines.push(`See all logs: ${context.monitorUrl}`);
  return lines.join('\n');
}

const LEVEL_COLORS = {
  fatal: '#b91c1c',
  error: '#dc2626',
  warn: '#d97706',
  info: '#2563eb',
  debug: '#6b7280',
  trace: '#9ca3af',
};

export function renderHtml(context: AlertEmailContext): string {
  const color = {
    down: '#dc2626',
    recovered: '#16a34a',
    test: '#2563eb',
    warning: '#d97706',
  }[context.kind];
  const title = subjectFor(context).replace(/^\S+ /, '');
  const rows: string[] = [];

  function row(label: string, value: string) {
    rows.push(
      `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;white-space:nowrap">${escapeHtml(
        label,
      )}</td><td style="padding:4px 0">${value}</td></tr>`,
    );
  }

  if (context.kind !== 'test') {
    row('Session', `<b>${escapeHtml(context.session)}</b>`);
    row(
      'Current status',
      `<b style="color:${color}">${escapeHtml(context.status)}</b>`,
    );
    if (context.since) {
      row(
        'Since',
        `${formatDate(context.since)} (${formatDuration(
          Date.now() - context.since,
        )})`,
      );
    }
  }
  row('Server', escapeHtml(context.serverName));

  let diagnosis = '';
  if (
    context.diagnosis &&
    (context.kind === 'down' || context.kind === 'warning')
  ) {
    diagnosis = `
      <div style="margin:16px 0;padding:12px 16px;background:#fffbeb;border-left:4px solid ${color};border-radius:4px">
        <div style="font-weight:bold;margin-bottom:6px">${
          context.kind === 'down' ? 'Probable cause: ' : ''
        }${escapeHtml(context.diagnosis.title)}</div>
        <div style="margin-bottom:6px">${escapeHtml(
          context.diagnosis.explanation,
        )}</div>
        <div><b>What to do:</b> ${escapeHtml(context.diagnosis.action)}</div>
      </div>`;
  }
  if (context.kind === 'test') {
    diagnosis = '<p>WAHA email notifications work ✅</p>';
  }

  function logsBlock(heading: string, entries: SessionLogEntry[]): string {
    if (entries.length === 0) {
      return '';
    }
    const items = entries
      .map((entry) => {
        let levelColor = LEVEL_COLORS[entry.level] ?? '#111827';
        if (entry.type === SessionLogType.STATUS) {
          levelColor = '#7c3aed';
        }
        return `<div style="padding:2px 0;border-bottom:1px solid #f3f4f6"><span style="color:#6b7280">${formatDate(
          entry.timestamp,
        )}</span> <b style="color:${levelColor}">${logLevel(
          entry,
        )}</b> ${escapeHtml(logBody(entry))}</div>`;
      })
      .join('');
    return `<h3 style="font-size:14px;margin:20px 0 8px">${escapeHtml(
      heading,
    )}</h3>
      <div style="font-family:Menlo,Consolas,monospace;font-size:12px;background:#f9fafb;padding:10px;border-radius:4px;word-break:break-word">${items}</div>`;
  }

  return `<!DOCTYPE html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111827;max-width:760px;margin:0 auto;padding:16px">
    <h2 style="color:${color};margin:0 0 12px">${escapeHtml(title)}</h2>
    <table style="font-size:14px;border-collapse:collapse">${rows.join(
      '',
    )}</table>
    ${diagnosis}
    ${logsBlock('Status history', context.timeline)}
    ${logsBlock('Latest logs', context.logs)}
    <p style="margin-top:20px"><a href="${escapeHtml(
      context.monitorUrl,
    )}" style="background:${color};color:#fff;padding:8px 14px;border-radius:4px;text-decoration:none">See all logs</a></p>
  </body></html>`;
}
