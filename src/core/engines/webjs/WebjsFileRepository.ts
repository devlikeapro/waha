import { PsqlFileRepository } from '@waha/core/storage/psql/PsqlFileRepository';
import { parseBool } from '@waha/helpers';
import { Client } from 'pg';

const previous = 'webjs_previous_files';
// A database-local lock that keeps its identity when the physical tables swap.
const lockRotation =
  "SELECT pg_advisory_xact_lock(hashtext('waha.webjs.archive.rotation'))";

export class WebjsFileRepository extends PsqlFileRepository {
  private readonly rotate = parseBool(
    process.env.WAHA_WEBJS_PSQL_ROTATE_ARCHIVES,
  );

  private warnedAboutFallback = false;

  async init() {
    if (!this.rotate) return super.init();
    await this.knex.transaction(async (trx) => {
      await trx.raw(lockRotation);
      for (const table of [this.tableName, previous]) {
        for (const migration of this.migrations(table))
          await trx.raw(migration);
      }
    });
  }

  protected async beginFileSave(conn: Client) {
    await super.beginFileSave(conn);
    // A logout arriving during upload must run after the pending save.
    if (this.rotate) await conn.query(lockRotation);
  }

  protected async persistStagedFile(
    conn: Client,
    fullpath: string,
    createdAt: string,
    metadata: unknown,
  ) {
    if (!this.rotate) {
      return super.persistStagedFile(conn, fullpath, createdAt, metadata);
    }
    // Allow restores during the write, but exclude legacy writers while checking
    // whether this database is dedicated to a single archive.
    await conn.query(
      `LOCK TABLE files, ${previous} IN SHARE ROW EXCLUSIVE MODE`,
    );
    // Grants, policies and dependent views follow the physical table OID.
    // Use the ordinary upsert if swapping would change their meaning.
    const incompatible = await conn.query(
      `SELECT 1 WHERE
         EXISTS (SELECT 1 FROM files WHERE fullpath <> $1)
         OR EXISTS (SELECT 1 FROM ${previous} WHERE fullpath <> $1)
         OR EXISTS (
           SELECT 1 FROM pg_class active, pg_class inactive
           WHERE active.oid = 'files'::regclass AND inactive.oid = '${previous}'::regclass
             AND (active.relowner <> inactive.relowner
               OR active.relacl IS DISTINCT FROM inactive.relacl)
         )
         OR EXISTS (
           SELECT 1 FROM pg_class
           WHERE oid IN ('files'::regclass, '${previous}'::regclass)
             AND (relrowsecurity OR relhastriggers OR relhasrules OR relhassubclass OR relispartition)
         )
         OR EXISTS (
           SELECT 1 FROM pg_constraint
           WHERE conrelid IN ('files'::regclass, '${previous}'::regclass) AND contype NOT IN ('p', 'n')
         )
         OR EXISTS (
           SELECT 1 FROM pg_attribute
           WHERE attrelid IN ('files'::regclass, '${previous}'::regclass) AND attacl IS NOT NULL
         )
         OR EXISTS (
           SELECT 1 FROM pg_depend
           WHERE refclassid = 'pg_class'::regclass
             AND refobjid IN ('files'::regclass, '${previous}'::regclass)
             AND classid = 'pg_rewrite'::regclass
         )`,
      [fullpath],
    );
    if (incompatible.rowCount) {
      if (!this.warnedAboutFallback) {
        this.logger.warn(
          'WEBJS archive rotation requires dedicated WAHA-managed tables; using standard file storage.',
        );
        this.warnedAboutFallback = true;
      }
      return super.persistStagedFile(conn, fullpath, createdAt, metadata);
    }

    this.warnedAboutFallback = false;
    await conn.query(`TRUNCATE ${previous}`);
    await super.persistStagedFile(
      conn,
      fullpath,
      createdAt,
      metadata,
      previous,
    );
    // All three renames commit together. Existing readers and older WAHA
    // versions keep using "files" to find the newest successful backup.
    await conn.query(`
      ALTER TABLE files RENAME TO webjs_swapping_files;
      ALTER TABLE ${previous} RENAME TO files;
      ALTER TABLE webjs_swapping_files RENAME TO ${previous};
    `);
  }

  async delete(fullpath: string) {
    // Switching the flag off still needs to erase both copies on logout.
    await this.knex.transaction(async (trx) => {
      await trx.raw(lockRotation);
      await trx(this.tableName)
        .where('fullpath', fullpath)
        .del();
      if (await trx.schema.hasTable(previous)) {
        await trx(previous)
          .where('fullpath', fullpath)
          .del();
      }
    });
  }
}
