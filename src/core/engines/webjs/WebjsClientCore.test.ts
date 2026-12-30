import { WebjsClientCore } from '@waha/core/engines/webjs/WebjsClientCore';
import { GetChatMessagesFilter } from '@waha/structures/chats.dto';
import { runInNewContext } from 'node:vm';

jest.mock('puppeteer', () => ({}));

function message(t: number, type = 'chat', isNotification?: boolean) {
  const key = String(t);
  return {
    id: { id: key, _serialized: key, fromMe: false },
    t: t,
    type: type,
    isNotification: isNotification,
    serialize() {
      return { id: this.id, t: this.t, type: this.type };
    },
  };
}

type Model = ReturnType<typeof message>;

function history(loader: string, latest: Model, ...batches: Model[][]) {
  function loadEarlier() {
    return batches.shift() ?? [];
  }
  const chat = {
    lastReceivedKey: latest.id,
    msgs: { getModelsArray: () => [latest] },
  };
  const modules = {
    WAWebCollections: { Msg: { get: () => latest } },
    WAWebMsgKey: { fromString: (key: string) => key },
    WAWebDBMessageFindLocal:
      loader === 'modern' ? { msgFindByDirection: loadEarlier } : {},
    WAWebChatLoadMessages: { loadEarlierMsgs: loadEarlier },
  };
  const browser = {
    require: (name: string) => modules[name],
    WWebJS: {
      getChat: () => chat,
      GetSerialized: (id: Model['id']) => id._serialized,
      getMessageModel: (msg: Model) => msg.serialize(),
    },
  };
  const client: WebjsClientCore = Object.create(WebjsClientCore.prototype);
  client.pupPage = {
    evaluate(fn, ...args) {
      // As in Puppeteer, the callback cannot close over Node variables.
      const callback = runInNewContext(`(${fn})`, { window: browser });
      return callback(...args);
    },
  } as WebjsClientCore['pupPage'];
  return client;
}

const exclude: GetChatMessagesFilter = { 'filter.excludeSystemMessages': true };

describe.each(['modern', 'legacy'])('WEBJS %s chat history', (loader) => {
  it('skips an unflagged encryption notice before applying limit', async () => {
    const client = history(loader, message(2, 'e2e_notification'), [
      message(1),
    ]);
    const result = await client.getMessages('123@c.us', exclude, { limit: 1 });
    expect(result.map((msg) => msg.timestamp)).toEqual([1]);
  });

  it('returns no messages for a chat with only notices', async () => {
    const client = history(loader, message(4, 'notification', false), [
      message(3, 'notification_template'),
      message(2, 'broadcast_notification'),
      message(1, 'e2e_notification'),
    ]);
    const result = await client.getMessages('123@c.us', exclude, { limit: 1 });
    expect(result).toEqual([]);
  });

  it('combines the filter with sender and inclusive timestamp bounds', async () => {
    const sent = message(4);
    sent.id.fromMe = true;
    const client = history(loader, message(5), [
      sent,
      message(3, 'e2e_notification'),
      message(2),
      message(1),
    ]);
    const filter = {
      ...exclude,
      'filter.fromMe': false,
      'filter.timestamp.gte': 2,
      'filter.timestamp.lte': 4,
    };
    const result = await client.getMessages('123@c.us', filter, { limit: 2 });
    expect(result.map((msg) => msg.timestamp)).toEqual([2]);
  });

  it('counts only matching messages across batches and offsets', async () => {
    const notices = Array.from({ length: 20 }, (value, i) =>
      message(21 - i, 'e2e_notification'),
    );
    const client = history(loader, message(22), notices, [message(1, 'image')]);
    const result = await client.getMessages('123@c.us', exclude, {
      limit: 1,
      offset: 1,
    });
    expect(result.map((msg) => msg.type)).toEqual(['image']);
  });

  it('preserves unflagged notices by default and when disabled', async () => {
    for (const filter of [{}, { 'filter.excludeSystemMessages': false }]) {
      const client = history(loader, message(2, 'e2e_notification'), [
        message(1),
      ]);
      const result = await client.getMessages('123@c.us', filter, { limit: 1 });
      expect(result.map((msg) => msg.type)).toEqual(['e2e_notification']);
    }
  });

  it('still skips flagged notifications with the default filter', async () => {
    const client = history(loader, message(2, 'notification', true), [
      message(1),
    ]);
    const result = await client.getMessages('123@c.us', {}, { limit: 1 });
    expect(result.map((msg) => msg.timestamp)).toEqual([1]);
  });
});
