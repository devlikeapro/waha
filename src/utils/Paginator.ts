import { IJsonQuery } from '@waha/core/storage/sql/IJsonQuery';
import { PaginationParams, SortOrder } from '@waha/structures/pagination.dto';
import * as lodash from 'lodash';

export abstract class Paginator {
  constructor(protected readonly pagination: PaginationParams) {}

  apply<T>(data: T): T {
    if (lodash.isEmpty(this.pagination)) {
      return data;
    }
    return this.limit(this.sort(data));
  }

  protected abstract sort(data: any);

  protected abstract limit(data: any);
}

export class PaginatorInMemory extends Paginator {
  protected sort(data: any[]) {
    if (!this.pagination?.sortBy) {
      return data;
    }
    const value = lodash.property(this.pagination.sortBy);
    return lodash.orderBy(
      data,
      [(item) => value(item) == null, value],
      ['asc', this.pagination.sortOrder ?? 'asc'],
    );
  }

  protected limit(data: any[]) {
    const { offset = 0, limit } = this.pagination;
    if (!limit) {
      return offset ? data.slice(offset) : data;
    }
    return data.slice(offset, offset + limit);
  }
}

export class KnexPaginator extends Paginator {
  indexes: string[] = [];
  dataField: string = 'data';

  constructor(
    pagination: PaginationParams,
    protected jsonQuery: IJsonQuery,
    protected tableName?: string,
  ) {
    super(pagination);
    if (tableName) {
      this.dataField = `${tableName}.data`;
    }
  }

  protected sort(query: any) {
    if (!this.pagination?.sortBy) {
      return query;
    }
    const sortBy = this.pagination.sortBy;
    const direction = this.pagination.sortOrder || SortOrder.ASC;
    if (this.indexes.includes(sortBy)) {
      return query.orderBy(sortBy, direction);
    }

    // Make sure to sanitize sortBy to prevent SQL injection
    // sqlite3 doesn't support binding for column names and direction
    const sql = this.jsonQuery.sortBy(this.dataField, sortBy, direction);
    return query.orderByRaw(sql);
  }

  protected limit(query: any) {
    const limit = this.pagination.limit;
    const offset = this.pagination.offset;
    if (limit != null) {
      query = query.limit(limit);
    }
    if (offset != null) {
      query = query.offset(offset);
    }
    return query;
  }
}

export class MongoPaginator extends Paginator {
  protected sort(query: any) {
    if (!this.pagination?.sortBy) {
      return query;
    }
    const mongoDirection = this.pagination.sortOrder === 'asc' ? 1 : -1;
    return query.sort({ [this.pagination.sortBy]: mongoDirection });
  }

  protected limit(query: any) {
    const limit = this.pagination.limit;
    const offset = this.pagination.offset;
    if (limit != null) {
      query = query.limit(limit);
    }
    if (offset != null) {
      query = query.skip(offset);
    }
    return query;
  }
}
