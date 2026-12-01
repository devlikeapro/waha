import 'reflect-metadata';

import { LocalStore } from '@waha/core/storage/LocalStore';
import { MongoStore } from '@waha/core/storage/mongo/MongoStore';
import { PsqlStore } from '@waha/core/storage/psql/PsqlStore';
import pino from 'pino';
import { Events } from 'whatsapp-web.js';

import { LocalAuth } from './LocalAuth';
import { RemoteAuth } from './RemoteAuth';
import { WebJSAuthFactory } from './WebJSAuthFactory';
import { WebJSMongoAuth } from './WebJSMongoAuth';
import { WebJSPsqlAuth } from './WebJSPsqlAuth';

jest.mock('whatsapp-web.js', () => ({
  Events: { REMOTE_SESSION_SAVED: 'remote_session_saved' },
}));
jest.mock('./WebJSPsqlAuth');
jest.mock('./WebJSMongoAuth');

const ENV_KEY = 'WAHA_WEBJS_PSQL_BACKUP_INTERVAL_SECONDS';

describe('WebJSAuthFactory PostgreSQL backup interval', () => {
  const originalInterval = process.env[ENV_KEY];
  const logger = pino({ level: 'silent' });
  let factory: WebJSAuthFactory;
  let store: PsqlStore;
  let auth: RemoteAuth;

  beforeEach(() => {
    delete process.env[ENV_KEY];
    jest.useFakeTimers();
    factory = new WebJSAuthFactory();
    store = Object.create(PsqlStore.prototype);
    store.buildSessionKnex = jest.fn();
    jest.spyOn(WebJSPsqlAuth.prototype, 'init').mockResolvedValue(undefined);
    jest
      .spyOn(WebJSPsqlAuth.prototype, 'sessionExists')
      .mockResolvedValue(true);
  });

  afterEach(async () => {
    await auth?.destroy();
    auth = undefined;
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.useRealTimers();
    if (originalInterval === undefined) {
      delete process.env[ENV_KEY];
    } else {
      process.env[ENV_KEY] = originalInterval;
    }
  });

  it.each([
    [undefined, 60000],
    ['60', 60000],
    ['120', 120000],
    ['300', 300000],
  ])('uses %s seconds for periodic backups (%i ms)', async (value, ms) => {
    if (value !== undefined) process.env[ENV_KEY] = value;
    auth = (await factory.buildAuth(store, 'default', logger)) as RemoteAuth;
    const backup = jest
      .spyOn(auth, 'storeRemoteSession')
      .mockResolvedValue(undefined);
    await auth.afterAuthReady();

    jest.advanceTimersByTime(ms - 1);
    expect(backup).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(backup).toHaveBeenCalledTimes(1);
  });

  it('keeps the initial backup at 60 seconds with a five-minute interval', async () => {
    process.env[ENV_KEY] = '300';
    jest
      .spyOn(WebJSPsqlAuth.prototype, 'sessionExists')
      .mockResolvedValue(false);
    auth = await factory.buildPsql(store, 'default', logger);
    const backup = jest
      .spyOn(auth, 'storeRemoteSession')
      .mockResolvedValue(undefined);
    const emit = jest.fn();
    auth.setup({ emit: emit } as any);
    const ready = auth.afterAuthReady();
    await Promise.resolve();

    jest.advanceTimersByTime(59999);
    expect(backup).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await ready;
    expect(backup).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(Events.REMOTE_SESSION_SAVED);

    jest.advanceTimersByTime(299999);
    expect(backup).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(backup).toHaveBeenCalledTimes(2);
  });

  it.each(['', ' ', '0', '-1', '59', '301', '60.5', '300s', 'NaN', 'Infinity'])(
    'rejects invalid value %j before initializing PostgreSQL auth storage',
    async (value) => {
      process.env[ENV_KEY] = value;
      await expect(factory.buildPsql(store, 'default', logger)).rejects.toThrow(
        `${ENV_KEY} must be an integer between 60 and 300 seconds.`,
      );
      expect(store.buildSessionKnex).not.toHaveBeenCalled();
      expect(WebJSPsqlAuth.prototype.init).not.toHaveBeenCalled();
    },
  );

  it('does not apply the PostgreSQL setting to MongoDB', async () => {
    process.env[ENV_KEY] = 'invalid';
    jest
      .spyOn(WebJSMongoAuth.prototype, 'sessionExists')
      .mockResolvedValue(true);
    const mongoStore = Object.create(MongoStore.prototype);
    auth = (await factory.buildAuth(
      mongoStore,
      'default',
      logger,
    )) as RemoteAuth;
    const backup = jest
      .spyOn(auth, 'storeRemoteSession')
      .mockResolvedValue(undefined);
    await auth.afterAuthReady();
    jest.advanceTimersByTime(59999);
    expect(backup).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(backup).toHaveBeenCalledTimes(1);
  });

  it('does not validate the PostgreSQL setting for local storage', async () => {
    process.env[ENV_KEY] = 'invalid';
    const localStore = Object.create(LocalStore.prototype);
    localStore.getSessionDirectory = jest.fn().mockReturnValue('.sessions');
    expect(
      await factory.buildAuth(localStore, 'default', logger),
    ).toBeInstanceOf(LocalAuth);
  });

  it('confirms the RemoteAuth minimum is 60000 ms', () => {
    expect(
      () =>
        new RemoteAuth({
          clientId: 'default',
          dataPath: null,
          store: null,
          backupSyncIntervalMs: 59999,
          logger: logger,
          zipper: undefined,
        }),
    ).toThrow('Accepts values starting from 60000ms');
  });
});
