import { BotRichCoalescer } from './botRichCoalescer';

describe('BotRichCoalescer', () => {
  it('folds streamed edits into the original message', async () => {
    const coalescer = new BotRichCoalescer(60, 1_000, 10);
    const original = coalescer.joinOriginal('k1', 'De');
    const edit1 = await coalescer.joinEdited('k1', 'De nada, Bruno.');
    const edit2 = await coalescer.joinEdited(
      'k1',
      'De nada, Bruno.\n\n1. Opção 1',
    );

    expect(edit1.suppress).toBe(true);
    expect(edit2.suppress).toBe(true);
    const result = await original;
    expect(result.suppress).toBe(false);
    expect(result.content).toBe('De nada, Bruno.\n\n1. Opção 1');
  });

  it('suppresses an edit leader when the original joins later', async () => {
    const coalescer = new BotRichCoalescer(60, 1_000, 10);
    const edited = coalescer.joinEdited('k2', 'Texto completo');
    const original = coalescer.joinOriginal('k2', 'Texto');

    expect((await edited).suppress).toBe(true);
    const result = await original;
    expect(result.suppress).toBe(false);
    expect(result.content).toBe('Texto completo');
  });

  it('creates a standalone edited message when no original is pending', async () => {
    const coalescer = new BotRichCoalescer(40, 1_000, 10);
    const result = await coalescer.joinEdited('k3', 'Editado depois');
    expect(result.suppress).toBe(false);
    expect(result.content).toBe('Editado depois');
  });
});
