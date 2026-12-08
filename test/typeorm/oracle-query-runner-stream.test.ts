import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';
import { Readable } from 'stream';

import oracledb from 'oracledb';
import { describe, expect, it, vi } from 'vitest';

import { OracleAdapter } from '../../src/adapters/oracle/oracle-adapter.js';
import { DataSource } from '../../src/typeorm/data-source/DataSource.js';
import { OracleDriver } from '../../src/typeorm/driver/oracle/OracleDriver.js';
import { OracleQueryRunner } from '../../src/typeorm/driver/oracle/OracleQueryRunner.js';
import { createLogger } from '../support/helpers.js';

describe('OracleQueryRunner stream fetch handler', (): void => {
  it('passes the instance handler registered by OracleAdapter to queryStream', async (): Promise<void> => {
    type TFetchTypeHandler = NonNullable<
      oracledb.ExecuteOptions['fetchTypeHandler']
    >;

    const sourceDate = new Date('2026-07-16T09:30:45.123Z');
    let registeredFetchTypeHandler: TFetchTypeHandler | undefined;
    const queryStream = vi.fn(
      (
        _query: string,
        _parameters: Array<unknown>,
        executionOptions: oracledb.ExecuteOptions
      ): Readable => {
        const metadata = {
          name: 'CREATED_AT',
          dbType: oracledb.DB_TYPE_DATE,
        } as oracledb.Metadata<unknown>;
        const fetchType = executionOptions.fetchTypeHandler?.(metadata);
        const value: unknown = fetchType?.converter
          ? (fetchType.converter(sourceDate) as unknown)
          : sourceDate;
        return Readable.from([{ [metadata.name]: value }]);
      }
    );
    const oracleConnection = {
      callTimeout: 0,
      queryStream,
    };
    const dataSource = {
      options: { replication: { master: {} } },
      logger: {
        logQuery: vi.fn(),
        logQueryError: vi.fn(),
      },
      subscribers: [],
    };
    const driver = {
      connection: dataSource,
      options: {},
      oracle: { OUT_FORMAT_OBJECT: oracledb.OUT_FORMAT_OBJECT, thin: true },
      setFetchTypeHandler: vi.fn((handler: TFetchTypeHandler): void => {
        registeredFetchTypeHandler = handler;
      }),
      getFetchTypeHandler: vi.fn(() => registeredFetchTypeHandler),
      obtainMasterConnection: vi.fn().mockResolvedValue(oracleConnection),
    };
    Object.assign(dataSource, { driver });

    const adapter = new OracleAdapter(dataSource as never, createLogger(), {
      isNeedRegisterDefaultSerializers: false,
      caseStrategy: {
        transformColumnName: (value: string): string => value.toLowerCase(),
      },
    });
    adapter.setSerializer({
      serializerType: 'DATE',
      strategy: ({ value }): string =>
        `serialized:${(value as Date).toISOString()}`,
    });
    adapter.registerFetchHandlerHook();

    const queryRunner = new OracleQueryRunner(driver as never, 'master');
    const stream = await queryRunner.stream('select created_at from events');
    const rows: Array<unknown> = [];
    for await (const row of stream) rows.push(row);

    expect(driver.getFetchTypeHandler).toHaveBeenCalledOnce();
    expect(queryStream).toHaveBeenCalledWith(
      'select created_at from events',
      [],
      expect.objectContaining({
        fetchTypeHandler: registeredFetchTypeHandler,
      })
    );
    expect(rows).toEqual([
      {
        created_at: 'serialized:2026-07-16T09:30:45.123Z',
      },
    ]);
  });

  it.each(['query', 'stream'] as const)(
    'restores the Thick %s caller context and forwards the complete rowset',
    async (operation): Promise<void> => {
      const context = new AsyncLocalStorage<string>();
      const nativeCallback = context.run(
        'native',
        () => new AsyncResource('oracle-native-fetch')
      );
      const firstColumn: oracledb.Metadata<unknown> = {
        name: 'ID',
        dbType: oracledb.DB_TYPE_NUMBER,
      };
      const rowset = [firstColumn, { ...firstColumn }];
      const fetchContexts: Array<string | undefined> = [];
      const handler = vi.fn(
        (
          column: oracledb.Metadata<unknown>,
          columns?: ReadonlyArray<oracledb.Metadata<unknown>>
        ): undefined => {
          expect(column).toBe(firstColumn);
          expect(columns).toBe(rowset);
          const label = context.getStore();
          fetchContexts.push(label);
          if (label === 'kit') throw new Error('kit collision');
        }
      );
      /** Simulates the native addon calling JS with its own async scope. */
      function fetchInNativeScope(options: oracledb.ExecuteOptions): void {
        const fetchTypeHandler = options.fetchTypeHandler;
        if (!fetchTypeHandler) throw new Error('Expected a fetch handler');
        nativeCallback.runInAsyncScope(() => {
          // The driver passes its rowset as an additional JavaScript argument.
          Reflect.apply(fetchTypeHandler, undefined, [firstColumn, rowset]);
        });
      }

      const connection = {
        callTimeout: 0,
        async execute(
          _query: string,
          _parameters: Array<unknown>,
          options: oracledb.ExecuteOptions
        ): Promise<{ rows: Array<{ ID: number }> }> {
          fetchInNativeScope(options);
          return { rows: [{ ID: 1 }] };
        },
        queryStream(
          _query: string,
          _parameters: Array<unknown>,
          options: oracledb.ExecuteOptions
        ): Readable {
          return Readable.from(
            (function* (): Generator<{ ID: number }> {
              fetchInNativeScope(options);
              yield { ID: 1 };
            })()
          );
        },
      };
      const dataSource = new DataSource({
        type: 'oracle',
        driver: { ...oracledb, thin: false },
      });
      const driver = dataSource.driver;
      if (!(driver instanceof OracleDriver)) throw new Error('Expected Oracle');
      driver.setFetchTypeHandler(handler);
      // The runner only needs the mock's execute, queryStream and callTimeout.
      vi.spyOn(driver, 'obtainMasterConnection').mockResolvedValue(
        connection as oracledb.Connection
      );
      const queryRunner = new OracleQueryRunner(driver, 'master');

      /** Runs the operation and consumes any stream outside the caller scope. */
      async function run(label: string): Promise<Array<unknown>> {
        const sql = 'SELECT 1 AS ID FROM dual';
        if (operation === 'query') {
          return context.run(label, () =>
            queryRunner.query<Array<unknown>>(sql)
          );
        }
        const stream = await context.run(label, () => queryRunner.stream(sql));
        const rows: Array<unknown> = [];
        for await (const row of stream) rows.push(row);
        return rows;
      }

      try {
        await expect(run('kit')).rejects.toThrow('kit collision');
        await expect(run('direct')).resolves.toEqual([{ ID: 1 }]);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(fetchContexts).toEqual(['kit', 'direct']);
      } finally {
        nativeCallback.emitDestroy();
      }
    }
  );
});
