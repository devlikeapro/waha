jest.mock('@waha/core/engines/noweb/session.noweb.core', () => ({
  ALL_JID: 'all@s.whatsapp.net',
}));

jest.mock('@waha/vendor/esm', () => ({
  __esModule: true,
  default: {
    b: {
      BufferJSON: {
        replacer: (_key, value) => value,
        reviver: (_key, value) => value,
      },
      proto: {
        WebMessageInfo: {
          create: (message) => message,
        },
      },
    },
  },
}));

import { GetChatMessagesFilter } from '@waha/structures/chats.dto';
import Knex from 'knex';

import { NowebInMemoryStore } from './NowebInMemoryStore';
import { Migrations } from './schemas';
import { Sqlite3LidPNRepository } from './sqlite3/Sqlite3LidPNRepository';
import { Sqlite3MessagesRepository } from './sqlite3/Sqlite3MessagesRepository';

const JID = '11111111111@c.us';

function message(id: string, fromMe?: boolean) {
  const key: any = { remoteJid: JID, id };
  if (fromMe !== undefined) {
    key.fromMe = fromMe;
  }
  return {
    key,
    messageTimestamp: 1700000000,
    message: { conversation: id },
  };
}

const MESSAGES = [
  message('missing'),
  message('explicit-false', false),
  message('explicit-true', true),
];

describe('NOWEB messages filter.fromMe', () => {
  let knex: Knex.Knex;
  let repository: Sqlite3MessagesRepository;

  beforeEach(async () => {
    knex = Knex({
      client: 'better-sqlite3',
      connection: { filename: ':memory:' },
      useNullAsDefault: true,
    });
    for (const migration of Migrations) {
      await knex.raw(migration);
    }
    repository = new Sqlite3MessagesRepository(
      knex,
      new Sqlite3LidPNRepository(knex),
    );
    await repository.upsert(MESSAGES);
  });

  afterEach(async () => {
    await knex.destroy();
  });

  it('treats missing key.fromMe as false in SQLite store', async () => {
    const filter = { 'filter.fromMe': false } as GetChatMessagesFilter;
    const messages = await repository.getAllByJid(JID, filter, { limit: 10 });

    expect(messages.map((msg) => msg.key.id).sort()).toEqual([
      'explicit-false',
      'missing',
    ]);
  });

  it('returns only explicit fromMe=true in SQLite store', async () => {
    const filter = { 'filter.fromMe': true } as GetChatMessagesFilter;
    const messages = await repository.getAllByJid(JID, filter, { limit: 10 });

    expect(messages.map((msg) => msg.key.id)).toEqual(['explicit-true']);
  });

  it('treats missing key.fromMe as false in in-memory store', async () => {
    const store = new NowebInMemoryStore();
    (store as any).store.fromJSON({
      chats: [],
      contacts: {},
      labels: {},
      labelAssociations: [],
      messages: { [JID]: MESSAGES },
    });
    const filter = { 'filter.fromMe': false } as GetChatMessagesFilter;
    const messages = await store.getMessagesByJid(JID, filter, { limit: 10 });

    expect(messages.map((msg) => msg.key.id).sort()).toEqual([
      'explicit-false',
      'missing',
    ]);
  });
});
