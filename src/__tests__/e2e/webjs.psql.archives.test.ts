import { WebjsFileRepository } from '@waha/core/engines/webjs/WebjsFileRepository';
import { PsqlFileRepository } from '@waha/core/storage/psql/PsqlFileRepository';
import { randomBytes } from 'crypto';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import knex, { Knex } from 'knex';
import { tmpdir } from 'os';
import { join } from 'path';
import pino from 'pino';
import { setTimeout as delay } from 'timers/promises';

const url = process.env.WAHA_TEST_POSTGRESQL_URL;
const postgres = url ? describe : describe.skip;
const flag = 'WAHA_WEBJS_PSQL_ROTATE_ARCHIVES';
const previous = 'webjs_previous_files';
const archive = 'RemoteAuth-example.zip';

postgres('WEBJS PostgreSQL archive rotation', () => {
  const logger = pino({ level: 'silent' });
  const originalFlag = process.env[flag];
  let schema: string;
  let directory: string;
  let db: Knex;
  let admin: Knex;
  let legacy: PsqlFileRepository;
  let rotating: WebjsFileRepository;

  beforeEach(async () => {
    schema = 'waha_test_' + randomBytes(8).toString('hex');
    directory = await mkdtemp(join(tmpdir(), 'waha-archives-'));
    admin = knex({ client: 'pg', connection: url });
    await admin.schema.createSchema(schema);
    db = knex({
      client: 'pg',
      connection: url,
      searchPath: [schema],
      pool: { min: 0, max: 8 },
    });
    legacy = new PsqlFileRepository(db, logger);
    await legacy.init();
    process.env[flag] = 'true';
    rotating = new WebjsFileRepository(db, logger);
  });

  afterEach(async () => {
    if (originalFlag === undefined) delete process.env[flag];
    else process.env[flag] = originalFlag;
    await db.destroy();
    await admin.raw('DROP SCHEMA ?? CASCADE', [schema]);
    await admin.destroy();
    await rm(directory, { recursive: true, force: true });
  });

  async function save(repo: PsqlFileRepository, text: string, key = archive) {
    const path = join(directory, text);
    await writeFile(path, text);
    await repo.saveFromFile(key, path);
  }

  async function restore(repo: PsqlFileRepository) {
    const path = join(directory, randomBytes(8).toString('hex'));
    expect(await repo.fetchToFile(archive, path)).toBe(true);
    return readFile(path, 'utf8');
  }

  async function contents(table: string) {
    const row = await db(table)
      .where('fullpath', archive)
      .first('content');
    return row?.content.toString();
  }

  it('restores a legacy session, publishes complete archives, and can downgrade and upgrade again', async () => {
    await save(legacy, 'legacy');
    await rotating.init();
    expect(await restore(rotating)).toBe('legacy');
    await save(rotating, 'first');
    expect(await contents(previous)).toBe('legacy');
    await save(rotating, 'second');
    expect(await contents(previous)).toBe('first');
    await legacy.init();
    expect(await restore(legacy)).toBe('second');
    await save(legacy, 'downgraded');
    await rotating.init();
    expect(await restore(rotating)).toBe('downgraded');
    await save(rotating, 'third');
    expect(await contents(previous)).toBe('downgraded');
  });

  it('releases old relation files and bounds archive storage across replacements', async () => {
    await rotating.init();
    const path = join(directory, 'payload');
    const size = 1024 * 1024;
    let firstSize: number;
    for (let i = 0; i < 10; i++) {
      await writeFile(path, randomBytes(size));
      await rotating.saveFromFile(archive, path);
      const result = await db.raw(
        "SELECT pg_total_relation_size('files') + pg_total_relation_size('webjs_previous_files') AS bytes",
      );
      const bytes = Number(result.rows[0].bytes);
      if (i === 1) firstSize = bytes;
      if (i > 1) expect(bytes).toBeLessThanOrEqual(firstSize + 32768);
    }
    expect(
      await db(previous)
        .count('* AS n')
        .first(),
    ).toEqual({ n: '1' });
    expect(
      await db('files')
        .count('* AS n')
        .first(),
    ).toEqual({ n: '1' });
  });

  it('reclaims legacy table bloat after the second successful rotation', async () => {
    const path = join(directory, 'payload');
    await writeFile(path, randomBytes(1024 * 1024));
    await legacy.saveFromFile(archive, path);
    const snapshot = await db.transaction();
    try {
      await snapshot.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await snapshot('files')
        .select('id')
        .first();
      for (let i = 0; i < 6; i++) await legacy.saveFromFile(archive, path);
    } finally {
      await snapshot.rollback();
    }
    const before = await db.raw(
      "SELECT pg_total_relation_size('files') AS bytes",
    );
    await rotating.init();
    await rotating.saveFromFile(archive, path);
    await rotating.saveFromFile(archive, path);
    const after = await db.raw(
      "SELECT pg_total_relation_size('files') + pg_total_relation_size('webjs_previous_files') AS bytes",
    );
    expect(Number(after.rows[0].bytes)).toBeLessThan(
      Number(before.rows[0].bytes) / 2,
    );
  });

  it('rolls back both slots if the writer dies while publishing, and can retry', async () => {
    await rotating.init();
    await save(rotating, 'previous');
    await save(rotating, 'current');
    const reader = await db.transaction();
    let result: Promise<boolean>;
    try {
      await reader.raw('LOCK TABLE files IN ACCESS SHARE MODE');
      result = save(rotating, 'interrupted').then(
        () => true,
        () => false,
      );
      let pid: number;
      for (let attempt = 0; attempt < 150 && !pid; attempt++) {
        const waiting = await admin.raw(
          `SELECT a.pid FROM pg_stat_activity a JOIN pg_locks l ON a.pid = l.pid
           WHERE l.relation = to_regclass(?) AND l.mode = 'AccessExclusiveLock'
             AND NOT l.granted`,
          [schema + '.files'],
        );
        pid = waiting.rows[0]?.pid;
        if (!pid) await delay(20);
      }
      expect(pid).toBeDefined();
      const row = await reader('files')
        .where('fullpath', archive)
        .first('content');
      expect(row.content.toString()).toBe('current');
      await admin.raw('SELECT pg_terminate_backend(?)', [pid]);
    } finally {
      await reader.rollback();
    }
    expect(await result).toBe(false);
    expect(await restore(legacy)).toBe('current');
    expect(await contents(previous)).toBe('previous');
    await save(rotating, 'retry');
    expect(await restore(legacy)).toBe('retry');
    expect(await contents(previous)).toBe('current');
  });

  it('serializes competing publishers and removes both copies on logout after disabling rotation', async () => {
    await rotating.init();
    await Promise.all([
      save(rotating, 'writer-one'),
      save(rotating, 'writer-two'),
    ]);
    expect([await contents('files'), await contents(previous)].sort()).toEqual([
      'writer-one',
      'writer-two',
    ]);
    delete process.env[flag];
    const disabled = new WebjsFileRepository(db, logger);
    await disabled.delete(archive);
    expect(await legacy.exists(archive)).toBe(false);
    expect(await contents(previous)).toBeUndefined();
  });

  it('keeps the existing storage by default and preserves other archives in a shared database', async () => {
    delete process.env[flag];
    const disabled = new WebjsFileRepository(db, logger);
    await disabled.init();
    await save(disabled, 'first');
    expect(await db.schema.hasTable(previous)).toBe(false);
    await save(legacy, 'another', 'RemoteAuth-Example.zip');
    await rotating.init();
    await save(rotating, 'second');
    expect(await restore(legacy)).toBe('second');
    expect(await legacy.exists('RemoteAuth-Example.zip')).toBe(true);
    expect(await contents(previous)).toBeUndefined();
  });

  it('does not expose session contents through a differently granted slot', async () => {
    await rotating.init();
    await db.raw('GRANT SELECT ON webjs_previous_files TO PUBLIC');
    await save(rotating, 'private');
    expect(await restore(legacy)).toBe('private');
    expect(await contents(previous)).toBeUndefined();
  });

  it('keeps dependent views reading the current archive', async () => {
    await rotating.init();
    await db.raw('CREATE VIEW session_files AS SELECT * FROM files');
    await save(rotating, 'first');
    await save(rotating, 'second');
    expect(await contents('session_files')).toBe('second');
    expect(await contents(previous)).toBeUndefined();
  });
});
