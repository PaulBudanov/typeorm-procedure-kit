import oracledb from 'oracledb';
import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { OracleSerializer } from '../../src/adapters/oracle/oracle-serializer.js';
import { PostgresSerializer } from '../../src/adapters/postgres/postgres-serializer.js';
import { DataSource } from '../../src/typeorm/data-source/DataSource.js';
import { OracleDriver } from '../../src/typeorm/driver/oracle/OracleDriver.js';
import { PostgresDriver } from '../../src/typeorm/driver/postgres/PostgresDriver.js';
import { StringUtilities } from '../../src/utils/string-utilities.js';
import { createLogger } from '../support/helpers.js';

type TFetchTypeHandler = ReturnType<OracleSerializer['createFetchTypeHandler']>;

const oracleSchemaSql = `SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AS "schema_name" FROM dual`;
const oracleDatabaseSql = `SELECT SYS_CONTEXT('USERENV','DB_NAME') AS "db_name" FROM dual`;
const oracleUserSql = 'SELECT 1 AS "User-ID" FROM dual';
const catalogPrefix = '/* typeorm catalog */ ';
const postgresUserSql = `SELECT 'original'::varchar AS "User-ID"`;

const strategies = [
  {
    name: 'camelCase',
    transformColumnName: (name: string): string =>
      StringUtilities.toCamelCase(name),
    expected: 'userId',
  },
  {
    name: 'lowerCase',
    transformColumnName: (name: string): string =>
      StringUtilities.toLowerCase(name),
    expected: 'user-id',
  },
  {
    name: 'snakeCase',
    transformColumnName: (name: string): string =>
      StringUtilities.toSnakeCase(name),
    expected: 'user_id',
  },
];

/** Provides native Oracle rows consumed by the ordinary catalog readers. */
function oracleRows(sql: string): Array<Record<string, unknown>> {
  if (sql === oracleSchemaSql) return [{ schema_name: 'APP' }];
  if (sql === oracleDatabaseSql) return [{ db_name: 'ORCL' }];
  if (sql === oracleUserSql) return [{ 'User-ID': 1 }];
  if (sql.includes('FROM "ALL_TABLES"'))
    return [{ TABLE_NAME: 'USERS', OWNER: 'APP' }];
  if (sql.includes('FROM "ALL_TAB_COLS"'))
    return [
      {
        TABLE_NAME: 'USERS',
        OWNER: 'APP',
        COLUMN_NAME: 'USER_ID',
        DATA_TYPE: 'NUMBER',
        DATA_PRECISION: null,
        DATA_SCALE: null,
        NULLABLE: 'N',
      },
    ];
  if (
    sql.includes('FROM "ALL_INDEXES"') ||
    sql.includes('FROM "ALL_CONSTRAINTS"')
  )
    return [];
  throw new Error(`Unexpected Oracle fixture statement: ${sql}`);
}

/** Installs a fake physical connection that models Thin metadata reuse by SQL text. */
function createOracleRunner(transformColumnName: (name: string) => string) {
  const dataSource = new DataSource({
    type: 'oracle',
    driver: { ...oracledb, thin: true },
  });
  const { driver } = dataSource;
  if (!(driver instanceof OracleDriver))
    throw new TypeError('Expected the Oracle driver');
  const serializer = new OracleSerializer(createLogger(), {
    isNeedRegisterDefaultSerializers: false,
    caseStrategy: { transformColumnName },
  });
  driver.setFetchTypeHandler(serializer.createFetchTypeHandler());
  const metadataBySql = new Map<string, Array<oracledb.Metadata<unknown>>>();
  const execute = vi.fn(
    async (
      sql: string,
      _parameters: oracledb.BindParameters,
      options: { fetchTypeHandler?: TFetchTypeHandler }
    ) => {
      const source = sql.startsWith(catalogPrefix)
        ? sql.slice(catalogPrefix.length)
        : sql;
      const rows = oracleRows(source);
      let columns = metadataBySql.get(sql);
      if (!columns) {
        columns = Object.keys(rows[0] ?? {}).map((name) => ({
          name,
          dbColumnName: name,
        }));
        metadataBySql.set(sql, columns);
      }
      for (const column of columns) options.fetchTypeHandler?.(column, columns);
      return {
        rows: rows.map((row) => {
          const values = Object.values(row);
          return Object.fromEntries(
            columns.map(
              (column, index) => [column.name, values[index]] as const
            )
          );
        }),
      };
    }
  );
  // The runtime exports this constructor, which @types/oracledb only declares as an interface.
  const { Connection } = oracledb as typeof oracledb & {
    Connection: new () => oracledb.Connection;
  };
  const connection = Object.assign(new Connection(), {
    execute,
    close: vi.fn().mockResolvedValue(undefined),
  });
  vi.spyOn(driver, 'obtainMasterConnection').mockResolvedValue(connection);

  return { runner: dataSource.createQueryRunner(), metadataBySql };
}

/** Provides untransformed rows for PostgreSQL bootstrap and table introspection. */
function postgresRows(sql: string): Array<Record<string, unknown>> {
  if (sql === 'SELECT * FROM current_schema()')
    return [{ current_schema: 'public' }];
  if (sql === 'SELECT * FROM current_database()')
    return [{ current_database: 'app_db' }];
  if (sql === postgresUserSql) return [{ 'User-ID': 'original' }];
  if (sql.includes('FROM "information_schema"."tables"'))
    return [{ table_schema: 'public', table_name: 'users' }];
  if (sql.includes('FROM "information_schema"."columns"'))
    return [
      {
        table_schema: 'public',
        table_name: 'users',
        column_name: 'user_id',
        regtype: 'integer',
        is_nullable: 'NO',
      },
    ];
  if (
    sql.includes('relispartition') ||
    sql.includes('FROM "pg_constraint"') ||
    sql.includes('JOIN "pg_index"') ||
    sql.includes('JOIN "pg_constraint"')
  )
    return [];
  throw new Error(`Unexpected PostgreSQL fixture statement: ${sql}`);
}

/** Models the query-level parser override and the pool's application parser. */
function createPostgresRunner(transformColumnName: (name: string) => string) {
  const dataSource = new DataSource({ type: 'postgres' });
  const { driver } = dataSource;
  if (!(driver instanceof PostgresDriver))
    throw new TypeError('Expected the PostgreSQL driver');
  const serializer = new PostgresSerializer(createLogger(), {
    isNeedRegisterDefaultSerializers: false,
    caseStrategy: { transformColumnName },
  });
  serializer.setSerializer({
    serializerType: 'VARCHAR',
    strategy: ({ value }) => `serialized:${String(value)}`,
  });
  const overrides = serializer.getTypeOverrides();
  driver.configureResultHandling(overrides, (rows, fields) =>
    serializer.transformRows(rows, fields)
  );
  const query = vi.fn(
    async (statement: string | pg.QueryConfig<Array<unknown>>) => {
      const sql = typeof statement === 'string' ? statement : statement.text;
      const types =
        typeof statement === 'string'
          ? overrides
          : (statement.types ?? overrides);
      const parseVarchar = types.getTypeParser(pg.types.builtins.VARCHAR);
      const rows = postgresRows(sql).map((record) =>
        Object.fromEntries(
          Object.entries(record).map(([name, value]) => [
            name,
            (name === 'column_name' || name === 'User-ID') &&
            typeof value === 'string'
              ? parseVarchar(value)
              : value,
          ])
        )
      );
      return { rows, rowCount: rows.length, command: 'SELECT' };
    }
  );
  const release = vi.fn();
  const client = Object.assign(new pg.Client({ types: overrides }), {
    query,
    release,
  });
  vi.spyOn(driver, 'obtainMasterConnection').mockResolvedValue([
    client,
    release,
  ]);

  return dataSource.createQueryRunner();
}

describe('fork catalog queries with kit result hooks', (): void => {
  it.each(strategies)(
    'keeps Oracle names native and consumer rows mapped with $name',
    async ({ transformColumnName, expected }): Promise<void> => {
      const { runner, metadataBySql } = createOracleRunner(transformColumnName);

      try {
        await expect(runner.query(oracleSchemaSql)).resolves.toEqual([
          { [transformColumnName('schema_name')]: 'APP' },
        ]);
        await expect(runner.getCurrentSchema()).resolves.toBe('APP');
        await expect(runner.getCurrentDatabase()).resolves.toBe('ORCL');
        await expect(runner.getTable('USERS')).resolves.toMatchObject({
          name: 'USERS',
          columns: [{ name: 'USER_ID' }],
        });
        await expect(runner.query(oracleSchemaSql)).resolves.toEqual([
          { [transformColumnName('schema_name')]: 'APP' },
        ]);
        await expect(runner.query(oracleUserSql)).resolves.toEqual([
          { [expected]: 1 },
        ]);
        expect(metadataBySql.get(oracleSchemaSql)).toBeDefined();
        expect(metadataBySql.get(catalogPrefix + oracleSchemaSql)).toEqual([
          { name: 'schema_name', dbColumnName: 'schema_name' },
        ]);
      } finally {
        await runner.release();
      }
    }
  );

  it.each(strategies)(
    'keeps PostgreSQL catalog names and values native with $name',
    async ({ transformColumnName, expected }): Promise<void> => {
      const runner = createPostgresRunner(transformColumnName);

      try {
        await expect(runner.getCurrentSchema()).resolves.toBe('public');
        await expect(runner.getCurrentDatabase()).resolves.toBe('app_db');
        await expect(runner.hasTable('users')).resolves.toBe(true);
        await expect(runner.getTable('users')).resolves.toMatchObject({
          name: 'users',
          columns: [{ name: 'user_id' }],
        });
        await expect(runner.query(postgresUserSql)).resolves.toEqual([
          { [expected]: 'serialized:original' },
        ]);
      } finally {
        await runner.release();
      }
    }
  );
});
