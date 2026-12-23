import type { Chat } from '@adiwajshing/baileys';
import { SqlKVRepository } from '@waha/core/storage/sql/SqlKVRepository';
import { ChatAddressing, OverviewFilter } from '@waha/structures/chats.dto';
import { PaginationParams } from '@waha/structures/pagination.dto';
import { Knex } from 'knex';

export class SqlChatMethods {
  constructor(private repository: SqlKVRepository<any>) {}

  async getAllWithMessages(
    pagination: PaginationParams,
    broadcast: boolean,
    filter?: OverviewFilter,
    merge: boolean = true,
    addressing: ChatAddressing = ChatAddressing.PN,
  ): Promise<Chat[]> {
    const knex = this.repository.getKnex();
    const tableName = this.repository.table;
    let baseQuery = this.repository
      .select()
      .whereNotNull(`${tableName}.conversationTimestamp`);

    if (!merge) {
      baseQuery = this.applyNonMergedFilters(baseQuery, tableName, {
        broadcast,
        filter,
      });
      const pagedQuery = this.repository.pagination(baseQuery, pagination);
      const rows = await pagedQuery;
      return rows.map((row) => this.repository.parse(row));
    }

    const annotatedQuery = this.annotateWithPnJid(knex, baseQuery, {
      tableName,
      broadcast,
      filter,
    }).as('annotated_chats');

    const dedupedQuery = knex
      .select('*')
      .modify((query) => {
        if (addressing === ChatAddressing.LID) {
          query.select(knex.raw(`${this.buildLidJidExpr()} as lid_jid`));
        }
      })
      .from(
        knex
          .select(
            'annotated_chats.*',
            knex.raw(
              'ROW_NUMBER() OVER (PARTITION BY annotated_chats.primary_jid ORDER BY annotated_chats."conversationTimestamp" DESC, annotated_chats.primary_priority ASC) as __rownum',
            ),
          )
          .from(annotatedQuery)
          .as('ranked_chats'),
      )
      .where('__rownum', 1);

    const pagedQuery = this.repository.pagination(dedupedQuery, pagination);
    const rows = await pagedQuery;

    return rows.map((row) => {
      const chat = this.repository.parse(row);
      chat.id = row.lid_jid || row.primary_jid || chat.id;
      return chat;
    });
  }

  private annotateWithPnJid(
    knex: Knex,
    query: Knex.QueryBuilder,
    opts: {
      tableName: string;
      broadcast: boolean;
      filter?: OverviewFilter;
    },
  ) {
    const pnExpr = this.buildPnJidExpr(opts.tableName);
    let annotated = query
      .leftJoin('lid_map', 'lid_map.id', `${opts.tableName}.id`)
      .select(
        knex.raw(`${pnExpr} as primary_jid`),
        knex.raw(
          `CASE WHEN ${opts.tableName}.id LIKE '%@lid' THEN 1 ELSE 0 END as primary_priority`,
        ),
      );

    if (!opts.broadcast) {
      annotated = annotated
        .andWhereNot(`${opts.tableName}.id`, 'like', '%@broadcast')
        .andWhereNot(`${opts.tableName}.id`, 'like', '%@newsletter');
    }

    if (opts.filter?.ids && opts.filter.ids.length > 0) {
      annotated = annotated.andWhere((builder) => {
        builder
          .whereIn(`${opts.tableName}.id`, opts.filter.ids)
          .orWhereIn('lid_map.pn', opts.filter.ids)
          // Filter by lid - find the chat saved under the phone number too
          .orWhereIn(`${opts.tableName}.id`, this.selectPnsByLids(knex, opts))
          .orWhereIn('lid_map.pn', this.selectPnsByLids(knex, opts));
      });
    }

    return annotated;
  }

  private selectPnsByLids(knex: Knex, opts: { filter?: OverviewFilter }) {
    return knex
      .select('filter_lids.pn')
      .from('lid_map as filter_lids')
      .whereIn('filter_lids.id', opts.filter.ids)
      .whereNotNull('filter_lids.pn');
  }

  private buildLidJidExpr() {
    return `CASE WHEN ranked_chats.id LIKE '%@lid' THEN ranked_chats.id ELSE (SELECT MAX(lids.id) FROM lid_map lids WHERE lids.pn = ranked_chats.primary_jid) END`;
  }

  private buildPnJidExpr(tableName: string) {
    const column = `"${tableName}"."id"`;
    return `CASE WHEN ${column} LIKE '%@lid' THEN COALESCE(lid_map.pn, ${column}) ELSE ${column} END`;
  }

  private applyNonMergedFilters(
    query: Knex.QueryBuilder,
    tableName: string,
    opts: { broadcast: boolean; filter?: OverviewFilter },
  ) {
    let filtered = query;
    if (!opts.broadcast) {
      filtered = filtered
        .andWhereNot(`${tableName}.id`, 'like', '%@broadcast')
        .andWhereNot(`${tableName}.id`, 'like', '%@newsletter');
    }
    if (opts.filter?.ids && opts.filter.ids.length > 0) {
      filtered = filtered.whereIn(`${tableName}.id`, opts.filter.ids);
    }
    return filtered;
  }
}
