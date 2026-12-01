import { parsePsql } from '@waha/core/storage/psql/PsqlConnectionConfig';

describe('parsePsql', () => {
  const base = 'postgres://user:pass@localhost:5432/db';

  it('disables SSL for sslmode=disable', () => {
    expect(parsePsql(`${base}?sslmode=disable`).ssl).toBe(false);
  });

  it('encrypts without verifying by default and for sslmode=require', () => {
    expect(parsePsql(base).ssl).toEqual({ rejectUnauthorized: false });
    expect(parsePsql(`${base}?sslmode=require`).ssl).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('verifies the certificate for sslmode=verify-ca and verify-full', () => {
    expect(parsePsql(`${base}?sslmode=verify-ca`).ssl).toEqual({
      rejectUnauthorized: true,
    });
    expect(parsePsql(`${base}?sslmode=verify-full`).ssl).toEqual({
      rejectUnauthorized: true,
    });
  });
});
