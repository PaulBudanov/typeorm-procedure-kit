import { createRequire } from 'node:module';

import oracledb from 'oracledb';
import { describe, expect, it } from 'vitest';

import { OracleSerializer } from '../../src/adapters/oracle/oracle-serializer.js';
import { runInKitCall } from '../../src/utils/kit-call-context.js';
import { StringUtilities } from '../../src/utils/string-utilities.js';
import { createLogger } from '../support/helpers.js';

import type { ITestLogger } from '../support/helpers.js';

type TFetchTypeHandler = ReturnType<OracleSerializer['createFetchTypeHandler']>;

interface IResultSetColumn extends oracledb.Metadata<unknown> {
  converter?: (value: unknown) => unknown;
}

type TResultSetImplementation = new () => {
  _setup(
    options: {
      connection: { _impl: object };
      outFormat: number;
      fetchTypeHandler?: TFetchTypeHandler;
    },
    columns: Array<IResultSetColumn>
  ): void;
};

/** Checks the narrow driver-internal API used by this test fixture. */
function isResultSetImplementation(
  value: unknown
): value is TResultSetImplementation {
  if (typeof value !== 'function') return false;
  const prototype: unknown = value.prototype;
  return (
    typeof prototype === 'object' &&
    prototype !== null &&
    '_setup' in prototype &&
    typeof prototype._setup === 'function'
  );
}

const requireFromTest = createRequire(import.meta.url);
const RESULT_SET_IMPL: unknown = requireFromTest(
  'oracledb/lib/impl/resultset.js'
);

/** Builds the serializer used by each independent statement-cache fixture. */
function createSerializer(
  logger: ITestLogger,
  transformColumnName: (name: string) => string = (name): string =>
    StringUtilities.toCamelCase(name)
): OracleSerializer {
  return new OracleSerializer(logger, {
    isNeedRegisterDefaultSerializers: false,
    caseStrategy: { transformColumnName },
  });
}

/** Constructs the metadata objects stored in a Thin statement's query variables. */
function createColumns(...names: Array<string>): Array<IResultSetColumn> {
  return names.map((name) => ({
    name,
    dbColumnName: name,
    dbType: oracledb.DB_TYPE_VARCHAR,
  }));
}

/** Runs the real driver setup with a fresh array over the same cached columns. */
function runStatement(
  columns: Array<IResultSetColumn>,
  fetchTypeHandler?: TFetchTypeHandler
): Array<string> {
  if (!isResultSetImplementation(RESULT_SET_IMPL)) {
    throw new Error('Expected the node-oracledb result set setup API');
  }
  new RESULT_SET_IMPL()._setup(
    {
      connection: { _impl: {} },
      outFormat: oracledb.OUT_FORMAT_OBJECT,
      fetchTypeHandler,
    },
    [...columns]
  );
  return columns.map(({ name }) => name);
}

describe('Oracle fetch handler with reused statement metadata', (): void => {
  it('rejects a repeated duplicate in the kit and warns on both direct executions', async (): Promise<void> => {
    const logger = createLogger();
    const serializer = createSerializer(logger, (name): string =>
      name.toLowerCase()
    );
    const columns = createColumns('ID', 'ID');
    const collision =
      'Oracle result columns "ID" and "ID" have conflicting transformed name "id"';

    expect(runStatement(columns, serializer.createFetchTypeHandler())).toEqual([
      'id',
      'id_1',
    ]);
    await expect(
      runInKitCall(async () =>
        runStatement(columns, serializer.createFetchTypeHandler())
      )
    ).rejects.toThrow(collision);
    expect(runStatement(columns, serializer.createFetchTypeHandler())).toEqual([
      'id',
      'id_1',
    ]);
    expect(logger.warn.mock.calls).toEqual([[collision], [collision]]);
  });

  it.each([
    [
      ['COL_2', 'col2'],
      ['col2_1', 'col2'],
    ],
    [
      ['ID', 'ID', 'id_1'],
      ['id', 'id_2', 'id1'],
    ],
  ])(
    'preserves disambiguated names across repeated direct executions (%j)',
    (names, expected): void => {
      const logger = createLogger();
      const handler = createSerializer(logger).createFetchTypeHandler();
      const columns = createColumns(...names);

      expect(runStatement(columns, handler)).toEqual(expected);
      expect(runStatement(columns, handler)).toEqual(expected);
      expect(runStatement(columns, handler)).toEqual(expected);
      expect(logger.warn).toHaveBeenCalledTimes(3);
    }
  );

  it('preserves camel-case keys in single-column statements, including older metadata', (): void => {
    const logger = createLogger();
    const handler = createSerializer(logger).createFetchTypeHandler();
    const columns = [{ name: 'A_B_C', dbType: oracledb.DB_TYPE_VARCHAR }];

    expect(runStatement(columns, handler)).toEqual(['aBC']);
    expect(runStatement(columns, handler)).toEqual(['aBC']);
    expect(runStatement(createColumns('A_B_C'), handler)).toEqual(['aBC']);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('preserves the first-execution name supplied to converters', (): void => {
    const serializer = createSerializer(createLogger());
    serializer.setSerializer({
      serializerType: 'VARCHAR',
      strategy: ({ context }): string | undefined => context?.name,
    });
    const handler = serializer.createFetchTypeHandler();
    const columns = createColumns('ID', 'ID');

    runStatement(columns, handler);
    expect(columns[1]?.converter?.('value')).toBe('id_1');
    runStatement(columns, handler);
    expect(columns[1]?.converter?.('value')).toBe('id_1');
  });

  it('uses the database column names when the driver has already suffixed a duplicate', async (): Promise<void> => {
    const handler = createSerializer(createLogger()).createFetchTypeHandler();
    const columns = createColumns('ID', 'ID');

    expect(runStatement(columns)).toEqual(['ID', 'ID_1']);
    await expect(
      runInKitCall(async () => runStatement(columns, handler))
    ).rejects.toThrow(
      'Oracle result columns "ID" and "ID" have conflicting transformed name "id"'
    );
  });

  it('checks a collision against an unrenamed cursor on every execution', async (): Promise<void> => {
    const handler = createSerializer(createLogger()).createFetchTypeHandler();
    const columns = [
      { name: 'cursorId', dbType: oracledb.DB_TYPE_CURSOR },
      { name: 'CURSOR_ID', dbType: oracledb.DB_TYPE_VARCHAR },
    ];

    expect(runStatement(columns, handler)).toEqual(['cursorId', 'cursorId_1']);
    await expect(
      runInKitCall(async () => runStatement(columns, handler))
    ).rejects.toThrow(
      'Oracle result columns "cursorId" and "CURSOR_ID" have conflicting transformed name "cursorId"'
    );
    expect(runStatement(columns, handler)).toEqual(['cursorId', 'cursorId_1']);
  });
});
