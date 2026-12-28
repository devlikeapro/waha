exports.LoadPaginator = () => {
  class Paginator {
    constructor(pagination) {
      this.pagination = pagination;
    }

    apply(data) {
      if (window.lodash.isEmpty(this.pagination)) {
        return data;
      }
      return this.limit(this.sort(data));
    }

    sort(data) {
      if (!this.pagination?.sortBy) {
        return data;
      }
      const value = window.lodash.property(this.pagination.sortBy);
      return window.lodash.orderBy(
        data,
        [(item) => value(item) == null, value],
        ['asc', this.pagination.sortOrder ?? 'asc'],
      );
    }

    limit(data) {
      const { offset = 0, limit } = this.pagination;
      if (!limit) {
        return offset ? data.slice(offset) : data;
      }
      return data.slice(offset, offset + limit);
    }
  }
  window.Paginator = Paginator;
};
