import { SortOrder } from '@waha/structures/pagination.dto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { PaginatorInMemory } from './Paginator';

function browserPaginator(): typeof PaginatorInMemory {
  // WEBJS injects both functions into the page with Puppeteer.
  const page = { exports: {}, window: {} };
  for (const file of ['_lodash.js', '_Paginator.js']) {
    const path = require.resolve(`@waha/core/engines/webjs/${file}`);
    runInNewContext(readFileSync(path, 'utf8'), page);
  }
  return runInNewContext(
    'exports.LoadLodash(); exports.LoadPaginator(); window.Paginator',
    page,
  );
}

describe.each([
  ['server', PaginatorInMemory],
  ['WEBJS', browserPaginator()],
] as const)('%s pagination', (name, Paginator) => {
  it('orders groups by nested subject before taking a page', () => {
    const groups = [
      { groupMetadata: { subject: 'Charlie' } },
      { groupMetadata: { subject: 'Alpha' } },
      { groupMetadata: { subject: 'Bravo' } },
    ];
    const paginator = new Paginator({
      sortBy: 'groupMetadata.subject',
      offset: 1,
      limit: 1,
    });
    expect(paginator.apply(groups)).toEqual([groups[2]]);
  });

  it('orders serialized chat IDs descending', () => {
    const chats = [
      { id: { _serialized: '1@c.us' } },
      { id: { _serialized: '2@c.us' } },
    ];
    const paginator = new Paginator({
      sortBy: 'id._serialized',
      sortOrder: SortOrder.DESC,
    });
    expect(paginator.apply(chats)).toEqual([chats[1], chats[0]]);
  });

  it.each([SortOrder.ASC, SortOrder.DESC])(
    'keeps missing timestamps last for %s order',
    (order) => {
      const chats = [{ t: null }, { t: 0 }, { t: 2 }];
      const paginator = new Paginator({ sortBy: 't', sortOrder: order });
      const expected = order === SortOrder.ASC ? [0, 2, null] : [2, 0, null];
      expect(paginator.apply(chats).map((chat) => chat.t)).toEqual(expected);
    },
  );

  it('applies an offset without requiring a limit', () => {
    const paginator = new Paginator({ offset: 1 });
    expect(paginator.apply([1, 2, 3])).toEqual([2, 3]);
    expect(paginator.apply([1])).toEqual([]);
  });

  it('preserves the order of equal subjects and puts absent metadata last', () => {
    const first = { id: 1, groupMetadata: { subject: 'Team' } };
    const second = { id: 2, groupMetadata: { subject: 'Team' } };
    const groups = [{ id: 3 }, first, second];
    const paginator = new Paginator({ sortBy: 'groupMetadata.subject' });
    expect(paginator.apply(groups)).toEqual([first, second, { id: 3 }]);
    expect(groups[0].id).toBe(3);
  });
});
