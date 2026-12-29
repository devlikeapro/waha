import { isJidBot, toCusFormat, toJID } from './jids';

describe('bot JIDs', () => {
  it('recognizes @bot JIDs', () => {
    expect(isJidBot('867051314767696@bot')).toBe(true);
    expect(isJidBot('14155552671@c.us')).toBe(false);
  });

  it('preserves @bot JIDs instead of converting them to phone JIDs', () => {
    expect(toCusFormat('867051314767696@bot')).toBe('867051314767696@bot');
    expect(toJID('867051314767696@bot')).toBe('867051314767696@bot');
  });

  it('strips the device part from @bot JIDs', () => {
    expect(toCusFormat('867051314767696:12@bot')).toBe('867051314767696@bot');
    expect(toJID('867051314767696:12@bot')).toBe('867051314767696@bot');
  });

  it('preserves @meta.ai JIDs in c.us conversion', () => {
    expect(toCusFormat('123456789@meta.ai')).toBe('123456789@meta.ai');
  });
});
