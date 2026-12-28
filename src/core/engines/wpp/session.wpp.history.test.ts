import { requireModule } from '@waha/__tests__/esm';
import { SortOrder } from '@waha/structures/pagination.dto';
import { WhatsappSessionWPPCore } from './session.wpp.core';

jest.mock('file-type', () => requireModule('file-type'), { virtual: true });
jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));

describe('WPP message history', () => {
  const chat = '123@c.us';
  const history = Array.from({ length: 125 }, (entry, i) => ({
    id: { _serialized: 'false_123@c.us_' + i },
    timestamp: i + 1,
    fromMe: i >= 3,
    ack: 0,
  }));
  const getMessages = jest.fn();
  const downloadMediaSafe = jest.fn();
  const session: WhatsappSessionWPPCore = Object.assign(
    Object.create(WhatsappSessionWPPCore.prototype),
    {
      wpp: { getMessages: getMessages },
      media: { api: {} },
      hooks: {
        wid: { chat: { promise: jest.fn().mockResolvedValue(chat) } },
        message: { source: { promise: jest.fn() } },
      },
      downloadMediaSafe: downloadMediaSafe,
    },
  );

  beforeEach(() => {
    jest.clearAllMocks();
    getMessages.mockImplementation(async (chatId, { id, count }) => {
      const end = id
        ? history.findIndex((m) => m.id._serialized === id)
        : history.length;
      const batch = history.slice(Math.max(0, end - count), end);
      if (id) {
        return batch.reverse();
      }
      return [...batch.slice(0, -1).reverse(), ...batch.slice(-1)];
    });
  });

  it('applies offset to matching messages across pages', async () => {
    const page = await session.getChatMessages(
      chat,
      { limit: 2, offset: 1 },
      { 'filter.fromMe': false },
    );
    expect(page.map((m) => m.timestamp)).toEqual([2, 1]);
    expect(downloadMediaSafe).toHaveBeenCalledTimes(2);
  });

  it('can reach messages before the latest page', async () => {
    const page = await session.getChatMessages(
      chat,
      { limit: 2 },
      { 'filter.timestamp.lte': 8 },
    );
    expect(page.map((m) => m.timestamp)).toEqual([8, 7]);
  });

  it('keeps the oldest matching page for ascending order', async () => {
    const page = await session.getChatMessages(
      chat,
      { limit: 2, offset: 1, sortOrder: SortOrder.ASC },
      { 'filter.fromMe': true },
    );
    expect(page.map((m) => m.timestamp)).toEqual([5, 6]);
  });

  it('keeps unfiltered history to one request', async () => {
    const page = await session.getChatMessages(
      chat,
      { limit: 2, offset: 1 },
      {},
    );
    expect(page.map((m) => m.timestamp)).toEqual([124, 123]);
    expect(getMessages).toHaveBeenCalledTimes(1);
  });

  it('stops when the cursor repeats and counts overlapping messages once', async () => {
    getMessages.mockResolvedValue(history.slice(0, 2));
    const page = await session.getChatMessages(
      chat,
      { limit: 3 },
      { 'filter.ack': 0 },
    );
    expect(page.map((m) => m.timestamp)).toEqual([2, 1]);
    expect(getMessages).toHaveBeenCalledTimes(2);
  });

  it('stops at the lower timestamp bound', async () => {
    getMessages.mockResolvedValue(history.slice(-3));
    const page = await session.getChatMessages(
      chat,
      { limit: 3 },
      { 'filter.timestamp.gte': 124 },
    );
    expect(page.map((m) => m.timestamp)).toEqual([125, 124]);
    expect(getMessages).toHaveBeenCalledTimes(1);
  });
});
