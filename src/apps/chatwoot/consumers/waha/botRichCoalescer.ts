interface CoalesceEntry {
  content: string;
  createdAt: number;
  lastUpdateAt: number;
  hasOriginal: boolean;
  fromEdited: boolean;
}

export interface CoalesceResult {
  content: string;
  suppress: boolean;
}

/**
 * AI bot messages are streamed through WhatsApp message edits: a partial
 * rich-response message arrives first and is then edited with the full text
 * and options. ChatWoot cannot edit the content of an existing message via
 * the account API used by this app, so without coalescing every edit becomes
 * a new ChatWoot message. This registry holds the original message briefly
 * and folds subsequent edits into it, so only the final version is created.
 */
export class BotRichCoalescer {
  private readonly entries = new Map<string, CoalesceEntry>();

  constructor(
    private readonly quietMs: number = 2_500,
    private readonly maxWaitMs: number = 10_000,
    private readonly pollMs: number = 250,
  ) {}

  async joinOriginal(key: string, content: string): Promise<CoalesceResult> {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = this.createEntry(content, true, false);
      this.entries.set(key, entry);
    } else {
      entry.hasOriginal = true;
      if (!entry.fromEdited) {
        entry.content = content;
        entry.lastUpdateAt = Date.now();
      }
    }
    const finalContent = await this.waitQuiet(key, entry);
    return { content: finalContent, suppress: false };
  }

  async joinEdited(key: string, content: string): Promise<CoalesceResult> {
    const existing = this.entries.get(key);
    if (existing) {
      existing.content = content;
      existing.fromEdited = true;
      existing.lastUpdateAt = Date.now();
      return { content: content, suppress: true };
    }
    const entry = this.createEntry(content, false, true);
    this.entries.set(key, entry);
    const finalContent = await this.waitQuiet(key, entry);
    return { content: finalContent, suppress: entry.hasOriginal };
  }

  private createEntry(
    content: string,
    hasOriginal: boolean,
    fromEdited: boolean,
  ): CoalesceEntry {
    const now = Date.now();
    return {
      content: content,
      createdAt: now,
      lastUpdateAt: now,
      hasOriginal: hasOriginal,
      fromEdited: fromEdited,
    };
  }

  private async waitQuiet(key: string, entry: CoalesceEntry): Promise<string> {
    for (;;) {
      const now = Date.now();
      const quietFor = now - entry.lastUpdateAt;
      const waited = now - entry.createdAt;
      if (quietFor >= this.quietMs || waited >= this.maxWaitMs) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollMs));
    }
    if (this.entries.get(key) === entry) {
      this.entries.delete(key);
    }
    return entry.content;
  }
}

export const botRichCoalescer = new BotRichCoalescer();

export function isBotChatId(chatId: string | undefined | null): boolean {
  return Boolean(
    chatId && (chatId.endsWith('@bot') || chatId.endsWith('@meta.ai')),
  );
}

export function botRichKey(
  appId: unknown,
  chatId: string,
  messageId: string,
): string {
  return `${String(appId)}:${chatId}:${messageId}`;
}
