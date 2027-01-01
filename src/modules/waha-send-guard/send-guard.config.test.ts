import {
  applyWarmup,
  dayKey,
  isValidActiveHours,
  isWithinActiveHours,
  warmupFactor,
} from '@waha/modules/waha-send-guard/send-guard.config';
import {
  isPersonalContact,
  normalizeContact,
} from '@waha/modules/waha-send-guard/GuardUsageStore';

// 2026-12-04 10:30 UTC
const MORNING = Date.UTC(2026, 11, 4, 10, 30);
// 2026-12-04 23:30 UTC
const NIGHT = Date.UTC(2026, 11, 4, 23, 30);

describe('active hours', () => {
  it('allows everything without active hours', () => {
    expect(isWithinActiveHours(null, NIGHT, 'UTC')).toBe(true);
  });

  it('checks a day range', () => {
    expect(isWithinActiveHours('08:00-21:00', MORNING, 'UTC')).toBe(true);
    expect(isWithinActiveHours('08:00-21:00', NIGHT, 'UTC')).toBe(false);
  });

  it('checks a range over midnight', () => {
    expect(isWithinActiveHours('22:00-06:00', NIGHT, 'UTC')).toBe(true);
    expect(isWithinActiveHours('22:00-06:00', MORNING, 'UTC')).toBe(false);
  });

  it('uses the timezone', () => {
    // 23:30 UTC = 00:30 in Paris (winter)
    expect(isWithinActiveHours('00:00-01:00', NIGHT, 'Europe/Paris')).toBe(
      true,
    );
    expect(dayKey(NIGHT, 'Europe/Paris')).toBe('2026-12-05');
    expect(dayKey(NIGHT, 'UTC')).toBe('2026-12-04');
  });

  it('validates the format', () => {
    expect(isValidActiveHours('08:00-21:00')).toBe(true);
    expect(isValidActiveHours('8h-21h')).toBe(false);
    expect(isWithinActiveHours('garbage', NIGHT, 'UTC')).toBe(true);
  });
});

describe('warmup', () => {
  const warmup = { enabled: true, startDate: '2026-12-01', days: 10 };

  it('ramps up linearly', () => {
    expect(warmupFactor(warmup, '2026-12-01')).toBeCloseTo(0.1);
    expect(warmupFactor(warmup, '2026-12-05')).toBeCloseTo(0.5);
    expect(warmupFactor(warmup, '2026-12-10')).toBe(1);
    expect(warmupFactor(warmup, '2027-01-01')).toBe(1);
  });

  it('is full when disabled', () => {
    expect(warmupFactor({ ...warmup, enabled: false }, '2026-12-01')).toBe(1);
  });

  it('never goes below 1', () => {
    expect(applyWarmup(300, 0.1)).toBe(30);
    expect(applyWarmup(3, 0.1)).toBe(1);
    expect(applyWarmup(300, 1)).toBe(300);
  });
});

describe('normalizeContact', () => {
  it('keeps only the phone number for users', () => {
    expect(normalizeContact('33612345678@c.us')).toBe('33612345678');
    expect(normalizeContact('33612345678@s.whatsapp.net')).toBe('33612345678');
    expect(normalizeContact('33612345678:12@s.whatsapp.net')).toBe(
      '33612345678',
    );
    expect(normalizeContact('+33 6 12 34 56 78')).toBe('33612345678');
  });

  it('keeps the server for groups and lids', () => {
    expect(normalizeContact('123-456@g.us')).toBe('123-456@g.us');
    expect(normalizeContact('999@lid')).toBe('999@lid');
    expect(isPersonalContact('123-456@g.us')).toBe(false);
    expect(isPersonalContact('999@lid')).toBe(true);
    expect(isPersonalContact('33612345678')).toBe(true);
    expect(normalizeContact(null)).toBe(null);
  });
});
