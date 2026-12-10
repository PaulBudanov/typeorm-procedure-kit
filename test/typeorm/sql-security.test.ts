import oracledb from 'oracledb';
import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { DataSource } from '../../src/typeorm/data-source/DataSource.js';
import { OracleDriver } from '../../src/typeorm/driver/oracle/OracleDriver.js';
import { PostgresDriver } from '../../src/typeorm/driver/postgres/PostgresDriver.js';
import { EntityNotFoundError } from '../../src/typeorm/error/EntityNotFoundError.js';
import { QueryFailedError } from '../../src/typeorm/error/QueryFailedError.js';
import { replaceNamedParameters } from '../../src/typeorm/util/NamedParameterUtils.js';
import {
  buildSqlTag,
  sqlIdentifier,
  sqlParameterList,
  unsafeRawSql,
} from '../../src/typeorm/util/SqlTagUtils.js';

/** Provides an Oracle runner that records execution without opening a connection. */
function createOracleCatalogFixture() {
  const dataSource = new DataSource({ type: 'oracle' });
  const { driver } = dataSource;
  if (!(driver instanceof OracleDriver))
    throw new TypeError('Expected the Oracle driver');

  const execute = vi.fn().mockResolvedValue({ rows: [] });
  // The runtime exports this constructor, which @types/oracledb only declares as an interface.
  const { Connection } = oracledb as typeof oracledb & {
    Connection: new () => oracledb.Connection;
  };
  const connection = Object.assign(new Connection(), { execute });
  vi.spyOn(driver, 'obtainMasterConnection').mockResolvedValue(connection);

  return {
    queryRunner: dataSource.createQueryRunner(),
    execute,
    catalogPrefix: driver.oracle.thin ? '/* typeorm catalog */ ' : '',
  };
}

describe('SQL security hardening', (): void => {
  it('escapes embedded double quotes in driver identifiers', (): void => {
    const dataSource = new DataSource({ type: 'postgres' });

    expect(dataSource.driver.escape('x" FROM pg_sleep(5)--')).toBe(
      '"x"" FROM pg_sleep(5)--"'
    );
  });

  it('binds Postgres catalog lookup values instead of interpolating them', async (): Promise<void> => {
    const dataSource = new DataSource({ type: 'postgres' });
    const { driver } = dataSource;
    if (!(driver instanceof PostgresDriver))
      throw new TypeError('Expected the PostgreSQL driver');

    const query = vi.fn().mockResolvedValue({ rows: [] });
    const release = vi.fn();
    const client = Object.assign(new pg.Client(), { query, release });
    vi.spyOn(driver, 'obtainMasterConnection').mockResolvedValue([
      client,
      release,
    ]);
    const queryRunner = dataSource.createQueryRunner();
    vi.spyOn(queryRunner, 'getCurrentSchema').mockResolvedValue('public');

    await queryRunner.hasTable("users' OR pg_sleep(5) IS NULL --");

    expect(query).toHaveBeenCalledExactlyOnceWith({
      text: 'SELECT * FROM "information_schema"."tables" WHERE "table_schema" = $1 AND "table_name" = $2',
      values: ['public', "users' OR pg_sleep(5) IS NULL --"],
      types: driver.postgres.types,
    });
  });

  it('binds Oracle catalog lookup values instead of interpolating them', async (): Promise<void> => {
    const { queryRunner, execute, catalogPrefix } =
      createOracleCatalogFixture();

    await queryRunner.hasColumn("USERS' OR 1=1 --", "ID' OR 1=1 --");

    expect(execute).toHaveBeenCalledExactlyOnceWith(
      catalogPrefix +
        'SELECT "COLUMN_NAME" FROM "USER_TAB_COLS" WHERE "TABLE_NAME" = :1 AND "COLUMN_NAME" = :2',
      ["USERS' OR 1=1 --", "ID' OR 1=1 --"],
      expect.objectContaining({ autoCommit: true })
    );
  });

  it('keeps Oracle owner-qualified catalog binds in SQL occurrence order', async (): Promise<void> => {
    const { queryRunner, execute, catalogPrefix } =
      createOracleCatalogFixture();
    vi.spyOn(queryRunner, 'getCurrentDatabase').mockResolvedValue('ORCL');
    vi.spyOn(queryRunner, 'getCurrentSchema').mockResolvedValue('CURRENT_USER');

    await queryRunner.getTable('APP.USERS');

    expect(execute).toHaveBeenCalledExactlyOnceWith(
      catalogPrefix +
        'SELECT "TABLE_NAME", "OWNER" FROM "ALL_TABLES" WHERE ("OWNER" = :1 AND "TABLE_NAME" = :2)',
      ['APP', 'USERS'],
      expect.objectContaining({ autoCommit: true })
    );
  });

  it('does not replace named parameters inside dialect-specific string literals', (): void => {
    const seenKeys: Array<string> = [];
    const sql = [
      "SELECT E'it\\'s :id'",
      "U&'value :id'",
      "q'[it's :id]'",
      "Q'[it's :id]'",
      "nq'{national :id}'",
      "Nq'<national :id>'",
      "nQ'(national :id)'",
      "NQ'!national :id!'",
      ':id::uuid',
    ].join(', ');

    const rewritten = replaceNamedParameters(sql, ({ key }) => {
      seenKeys.push(key);
      return '?';
    });

    expect(seenKeys).toEqual(['id']);
    expect(rewritten).toBe(
      "SELECT E'it\\'s :id', U&'value :id', q'[it's :id]', Q'[it's :id]', nq'{national :id}', Nq'<national :id>', nQ'(national :id)', NQ'!national :id!', ?::uuid"
    );
  });

  it('does not replace named parameters inside nested Postgres block comments', (): void => {
    const seenKeys: Array<string> = [];
    const sql = 'SELECT /* outer /* inner :ignored */ :ignored */ :id';

    const rewritten = replaceNamedParameters(sql, ({ key }) => {
      seenKeys.push(key);
      return '?';
    });

    expect(seenKeys).toEqual(['id']);
    expect(rewritten).toBe(
      'SELECT /* outer /* inner :ignored */ :ignored */ ?'
    );
  });

  it('requires explicit raw SQL helpers in sql tagged templates', (): void => {
    const dataSource = new DataSource({ type: 'postgres' });
    const driver = dataSource.driver;

    expect(
      buildSqlTag({
        driver,
        strings: [
          'select * from ',
          ' where id in (',
          ') and ',
          ' = ',
          '',
        ] as never,
        expressions: [
          sqlIdentifier('public', 'users'),
          sqlParameterList([1, 2]),
          sqlIdentifier('status'),
          'active',
        ],
      })
    ).toEqual({
      query:
        'select * from "public"."users" where id in ($1, $2) and "status" = $3',
      parameters: [1, 2, 'active'],
    });

    expect(
      buildSqlTag({
        driver,
        strings: ['select * from users where id in (', ')'] as never,
        expressions: [(): Array<number> => [1, 2]],
      })
    ).toEqual({
      query: 'select * from users where id in ($1, $2)',
      parameters: [1, 2],
    });

    expect(() =>
      buildSqlTag({
        driver,
        strings: ['select ', ''] as never,
        expressions: [(): string => '1'],
      })
    ).toThrow('Only non-empty arrays are supported as function return values');

    expect(() =>
      buildSqlTag({
        driver,
        strings: ['select * from users where id in (', ')'] as never,
        expressions: [(): Array<never> => []],
      })
    ).toThrow('function which returned an empty array');

    expect(() =>
      buildSqlTag({
        driver,
        strings: ['select * from users where id in (', ')'] as never,
        expressions: [sqlParameterList([])],
      })
    ).toThrow('is an empty parameter list');

    expect(
      buildSqlTag({
        driver,
        strings: ['select ', ''] as never,
        expressions: [unsafeRawSql('count(*)')],
      })
    ).toEqual({ query: 'select count(*)', parameters: [] });
  });

  it('redacts criteria in entity not found errors', (): void => {
    const error = new EntityNotFoundError('User', {
      resetToken: 'secret-token',
    });

    expect(error.message).toContain('"resetToken":"[REDACTED]"');
    expect(error.message).not.toContain('secret-token');
  });

  it('keeps QueryFailedError raw parameters out of enumerable serialization', (): void => {
    const driverError = Object.assign(
      new Error('secret-password database failed'),
      {
        code: '23505',
        detail: 'secret-password violates a constraint',
        internalQuery: 'select secret-password',
      }
    );
    const error = new QueryFailedError(
      'select * from users where password = $1',
      ['secret-password'],
      driverError
    );

    expect(error.query).toContain('password = $1');
    expect(error.message).toContain('secret-password');
    expect(error.parameters).toEqual(['secret-password']);
    expect((error as unknown as { code: string }).code).toBe('23505');
    expect((error as unknown as { detail: string }).detail).toContain(
      'secret-password'
    );
    expect(error.safeParameters).toBe('1 positional value(s)');
    expect(Object.keys(error)).not.toContain('parameters');
    expect(Object.keys(error)).not.toContain('code');
    expect(Object.keys(error)).not.toContain('detail');
    expect(Object.keys(error)).not.toContain('internalQuery');

    const serialized = JSON.stringify(error);
    expect(serialized).toContain('"code":"23505"');
    expect(serialized).toContain('"message":"Database query failed"');
    expect(serialized).not.toContain('secret-password');
    expect(serialized).not.toContain('password = $1');
    expect(serialized).not.toContain('internalQuery');
    expect(serialized).not.toContain('detail');
  });
});
