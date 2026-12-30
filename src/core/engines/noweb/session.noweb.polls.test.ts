import { requireModule } from '@waha/__tests__/esm';
import { proto, sha256, WAMessageKey } from '@adiwajshing/baileys';
import { WAHAEvents } from '@waha/structures/enums.dto';
import { loadESMModules } from '@waha/vendor/esm';
import { EventEmitter } from 'events';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { setImmediate } from 'timers/promises';
import { WhatsappSessionNoWebCore } from './session.noweb.core';
import { NowebInMemoryStore } from './store/NowebInMemoryStore';
import { NowebPersistentStore } from './store/NowebPersistentStore';
import { Sqlite3Storage } from './store/sqlite3/Sqlite3Storage';

jest.mock('@adiwajshing/baileys', () => requireModule('@adiwajshing/baileys'));
jest.mock('file-type', () => requireModule('file-type'), { virtual: true });
jest.mock('@adiwajshing/baileys/lib/Types/LabelAssociation', () =>
  requireModule('@adiwajshing/baileys/lib/Types/LabelAssociation'),
);
jest.mock('@adiwajshing/baileys/lib/WABinary/jid-utils', () =>
  requireModule('@adiwajshing/baileys/lib/WABinary/jid-utils'),
);

// Synthetic Baileys votes for "Yes" by 200@lid on POLL, with the secret
// and IV below. The creators are 100@s.whatsapp.net and 300@lid respectively.
const directVote =
  '9iEV5Ja1oszoranW1L6h0wXBCSwd9xy3+noHBcBqp0kUf1lh9bMaEsY9hjxhwFOkNPM=';
const groupVote =
  'E8NnU0Nb/kM0VrJ0iS18v6ns50CFJNZhqEW3R3THZJQxz8slz0CmvQfLEGfTFYKbtho=';
const direct = { remoteJid: '200@lid', id: 'POLL', fromMe: true };
const group = {
  remoteJid: '123@g.us',
  id: 'POLL',
  fromMe: false,
  participant: '300@lid',
};

function pollContent(version = 'pollCreationMessageV3') {
  return {
    messageContextInfo: { messageSecret: Buffer.alloc(32, 7) },
    [version]: { options: [{ optionName: 'Yes' }, { optionName: 'No' }] },
  };
}

function setup(
  store: NowebInMemoryStore | NowebPersistentStore = new NowebInMemoryStore(),
) {
  const ev = new EventEmitter();
  if (store instanceof NowebInMemoryStore) {
    store.bind(ev, null);
  }
  const votes = jest.fn();
  const failed = jest.fn();
  const session: WhatsappSessionNoWebCore = Object.assign(
    Object.create(WhatsappSessionNoWebCore.prototype),
    {
      sock: { ev: ev },
      store: store,
      getSessionMeInfo: () => ({ id: '100@c.us' }),
      logger: { warn: jest.fn(), trace: jest.fn() },
      jids: { include: () => true },
      events2: {
        get: (event) => ({
          switch(stream) {
            if (event === WAHAEvents.POLL_VOTE) stream.subscribe(votes);
            if (event === WAHAEvents.POLL_VOTE_FAILED) stream.subscribe(failed);
          },
        }),
      },
    },
  );
  session['issueMessageUpdateOnPoll']();
  session.subscribeEngineEvents2();

  function upsert(key: WAMessageKey, message) {
    ev.emit('messages.upsert', {
      type: 'append',
      messages: [{ key: key, message: message, messageTimestamp: 1700000000 }],
    });
  }

  function savePoll(key: WAMessageKey, version?: string) {
    upsert(key, pollContent(version));
  }

  function vote(key: WAMessageKey, payload: string, remoteJidAlt?: string) {
    const update = {
      pollCreationMessageKey: key,
      senderTimestampMs: 1700000000123,
      vote: {
        encPayload: Buffer.from(payload, 'base64'),
        encIv: Buffer.alloc(12, 3),
      },
    };
    upsert(
      {
        remoteJid: key.remoteJid,
        remoteJidAlt: remoteJidAlt,
        id: 'VOTE',
        participant: key.participant && '200@lid',
        fromMe: false,
      },
      {
        pollUpdateMessage: key.participant
          ? proto.Message.PollUpdateMessage.fromObject(update)
          : update,
      },
    );
  }
  return {
    ev: ev,
    savePoll: savePoll,
    vote: vote,
    votes: votes,
    failed: failed,
  };
}

describe('NOWEB poll votes', () => {
  beforeAll(loadESMModules);

  it.each([
    [direct, directVote],
    [group, groupVote],
  ] as const)(
    'delivers a vote from the default store for %j',
    async (key, payload) => {
      const { savePoll, vote, votes, failed } = setup();
      savePoll(key);
      vote(key, payload);
      await setImmediate();
      expect(failed).not.toHaveBeenCalled();
      expect(votes).toHaveBeenCalledTimes(1);
      expect(votes).toHaveBeenCalledWith(
        expect.objectContaining({
          vote: expect.objectContaining({
            from: '200@lid',
            selectedOptions: ['Yes'],
            timestamp: 1700000000123,
          }),
        }),
      );
    },
  );

  it('resolves a LID vote on a phone-number poll without changing its destination', async () => {
    const { savePoll, vote, votes, failed } = setup();
    const phone = '222@s.whatsapp.net';
    savePoll({ ...direct, remoteJid: phone });
    vote(direct, directVote, phone);
    await setImmediate();
    expect(failed).not.toHaveBeenCalled();
    expect(votes.mock.calls[0]?.[0].poll.to).toBe('200@lid');
  });

  it('finds a poll by ID after reopening SQLite with a different chat address', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'noweb-polls-'));
    const file = join(folder, 'store.sqlite3');
    let storage = new Sqlite3Storage(file);
    try {
      await storage.init();
      await storage.getMessagesRepository().upsert([
        {
          key: { ...direct, remoteJid: '222@s.whatsapp.net' },
          messageTimestamp: 1700000000,
          message: pollContent(),
        },
      ]);
      await storage.close();
      storage = new Sqlite3Storage(file);
      const store = new NowebPersistentStore(null, storage, null);
      await store.init();
      const { vote, votes, failed } = setup(store);
      const result = new Promise((resolve) => {
        votes.mockImplementationOnce(resolve);
        failed.mockImplementationOnce(resolve);
      });
      vote(direct, directVote);
      await expect(result).resolves.toMatchObject({
        vote: { selectedOptions: ['Yes'] },
      });
    } finally {
      await storage.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('reports a missing poll once', async () => {
    const { vote, votes, failed } = setup();
    vote(direct, directVote);
    await setImmediate();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(votes).not.toHaveBeenCalled();
  });

  it.each([
    'pollCreationMessage',
    'pollCreationMessageV3',
    'pollCreationMessageV5',
    'pollCreationMessageV6',
  ])(
    'delivers batched selections and retractions for %s in order',
    async (version) => {
      const { ev, savePoll, votes } = setup();
      savePoll(group, version);
      const pollUpdates = ['Yes', 'No', null].map((option, index) => ({
        pollUpdateMessageKey: {
          remoteJid: group.remoteJid,
          participant: '200@lid',
          id: String(index),
        },
        senderTimestampMs: 1700000000123 + index,
        vote: { selectedOptions: option ? [sha256(Buffer.from(option))] : [] },
      }));
      ev.emit('messages.update', [
        { key: group, update: { pollUpdates: pollUpdates } },
      ]);
      await setImmediate();
      expect(
        votes.mock.calls.map(([event]) => event.vote.selectedOptions),
      ).toEqual([['Yes'], ['No'], []]);
    },
  );
});
