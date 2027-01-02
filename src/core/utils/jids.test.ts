import { isJidBot, JidFilter, toCusFormat, toJID } from './jids';

describe('bot JIDs', () => {
  it('recognizes @bot', () => {
    expect(isJidBot('111111111111111@bot')).toBe(true);
    expect(isJidBot('11111111111@c.us')).toBe(false);
    expect(isJidBot(null)).toBe(false);
  });

  it('keeps @bot as is', () => {
    expect(toCusFormat('111111111111111@bot')).toBe('111111111111111@bot');
    expect(toJID('111111111111111@bot')).toBe('111111111111111@bot');
  });

  it('removes the device part', () => {
    expect(toCusFormat('111111111111111:12@bot')).toBe('111111111111111@bot');
  });
});

describe('JidFilter - bots', () => {
  const ignore = {
    status: false,
    groups: false,
    channels: false,
    broadcast: false,
    bots: false,
  };

  it('includes bots by default', () => {
    const jids = new JidFilter(ignore);
    expect(jids.include('111111111111111@bot')).toBe(true);
  });

  it('ignores only bots', () => {
    const jids = new JidFilter({ ...ignore, bots: true });
    expect(jids.include('111111111111111@bot')).toBe(false);
    expect(jids.include('11111111111@c.us')).toBe(true);
    expect(jids.include('111111111111111@lid')).toBe(true);
    expect(jids.include('111111111111111111@g.us')).toBe(true);
  });
});
