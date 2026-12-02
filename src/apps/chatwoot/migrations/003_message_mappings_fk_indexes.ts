import { Knex } from 'knex';

// CONCURRENTLY can't run inside a transaction
exports.config = { transaction: false };

const TABLE = 'app_chatwoot_message_mappings';

/**
 * Drop first so an index left invalid by an interrupted build gets rebuilt on rerun
 */
async function createIndex(knex: Knex, name: string, column: string) {
  const concurrently = knex.client.config.client === 'pg' ? 'CONCURRENTLY' : '';
  await knex.raw(`DROP INDEX ${concurrently} IF EXISTS ${name}`);
  await knex.raw(
    `CREATE INDEX ${concurrently} ${name} ON ${TABLE} (${column})`,
  );
}

exports.up = async function (knex: Knex) {
  // Cascade deletes from messages look up mappings by these columns alone
  await createIndex(knex, 'map_wa_fk_idx', 'whatsapp_message_id');
  await createIndex(knex, 'map_cwt_fk_idx', 'chatwoot_message_id');
};

exports.down = async function (knex: Knex) {
  await knex.raw('DROP INDEX IF EXISTS map_wa_fk_idx');
  await knex.raw('DROP INDEX IF EXISTS map_cwt_fk_idx');
};
