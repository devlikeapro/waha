import { isJidBot, toCusFormat, toJID } from './jids';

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
