import { randomBytes } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ServerError, TypeOrmProcedureKit } from '../../src/index.js';

import {
  createPostgresIntegrationSettings,
  withKit,
  withPostgresClient,
} from './database-integration.helpers.js';

const settings = createPostgresIntegrationSettings();
const schema = `tpk_it_runtime_${randomBytes(6).toString('hex')}`;
const limitedRole = `${schema}_limited`;
const procedures = {
  // The ASCII prefix and hexadecimal suffix produce a lowercase identifier.
  packages: [schema as Lowercase<string>],
  procedureObjectList: {
    temporalValues: `${schema}.temporal_values`,
    echoValue: `${schema}.echo_value`,
    largeCursor: `${schema}.large_cursor`,
    resultEnvelope: `${schema}.result_envelope`,
  },
};
const temporalSql = `
  SELECT DATE '2026-01-02' AS calendar_date,
         TIMESTAMP '2026-01-02 03:04:05.678' AS local_time,
         TIMESTAMPTZ '2026-01-02 03:04:05.678+03' AS zoned_time
`;
const serializedTemporalValues = {
  calendar_date: '2026-01-02 00:00:00',
  local_time: '2026-01-02 03:04:05.678',
  zoned_time: '2026-01-02T00:04:05.678Z',
};
const customSerializerSql = `
  SELECT true AS flag, '{"kind":"json"}'::json AS document,
         '{"kind":"jsonb"}'::jsonb AS binary_document,
         decode('00abff', 'hex') AS bytes
`;
const envelope = { error_code: 1, error_text: 'tpk boom' };

/** Supplies the PostgreSQL settings to an active case in this gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('PostgreSQL integration settings are missing');
  return settings;
}

/** Supplies an inherited property under the alias used by the echo procedure. */
class InheritedAmount {
  /** Returns the value exposed on the prototype. */
  public get amount(): number {
    return 17;
  }
}

describe.skipIf(!settings)(
  'PostgreSQL runtime integration',
  { timeout: 60_000 },
  (): void => {
    beforeAll(async (): Promise<void> => {
      await withPostgresClient(requireSettings(), async (client) => {
        await client.query(`
          CREATE SCHEMA "${schema}";
          CREATE TABLE "${schema}".transaction_rows (id integer PRIMARY KEY);

          CREATE PROCEDURE "${schema}".temporal_values(
            OUT calendar_date date,
            OUT local_time timestamp,
            OUT zoned_time timestamptz
          )
          LANGUAGE plpgsql AS $$
          BEGIN
            ${temporalSql.trim()} INTO calendar_date, local_time, zoned_time;
          END;
          $$;

          CREATE PROCEDURE "${schema}".echo_value(IN p_amount integer, OUT out_amount integer)
          LANGUAGE plpgsql AS $$
          BEGIN
            out_amount := p_amount;
          END;
          $$;

          CREATE PROCEDURE "${schema}".large_cursor(OUT out_cursor refcursor)
          LANGUAGE plpgsql AS $$
          BEGIN
            out_cursor := 'tpk_runtime_large';
            OPEN out_cursor FOR SELECT i AS step FROM generate_series(1, 2500) AS i ORDER BY i;
          END;
          $$;

          CREATE PROCEDURE "${schema}".result_envelope(
            IN p_error_rows integer,
            IN p_with_data boolean,
            OUT out_errors refcursor,
            OUT out_data refcursor
          )
          LANGUAGE plpgsql AS $$
          BEGIN
            out_errors := 'tpk_runtime_errors';
            out_data := 'tpk_runtime_data';
            OPEN out_errors FOR
              SELECT i AS error_code, 'tpk boom'::text AS error_text
              FROM generate_series(1, p_error_rows) AS i
              ORDER BY i;
            OPEN out_data FOR SELECT 8 AS value WHERE p_with_data;
          END;
          $$;
        `);
      });
    }, 60_000);

    afterAll(async (): Promise<void> => {
      await withPostgresClient(requireSettings(), async (client) => {
        await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      });
    }, 60_000);

    it('applies the default temporal serializers to SQL columns and scalar OUT arguments', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        {
          isNeedRegisterDefaultSerializers: true,
          packagesSettings: procedures,
        },
        async (kit): Promise<void> => {
          await expect(kit.callSqlTransaction(temporalSql)).resolves.toEqual([
            serializedTemporalValues,
          ]);
          await expect(
            kit.call(procedures.procedureObjectList.temporalValues)
          ).resolves.toEqual({ rows: [], outBinds: serializedTemporalValues });
        }
      );
    });

    it('applies custom BOOLEAN, JSON and BINARY serializers and restores both JSON parsers on deletion', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        kit.setSerializer({
          serializerType: 'BOOLEAN',
          strategy: ({ value }) => `boolean:${String(value)}`,
        });
        kit.setSerializer({
          serializerType: 'JSON',
          strategy: () => 'custom-json',
        });
        kit.setSerializer({
          serializerType: 'BINARY',
          strategy: ({ value }) =>
            typeof value === 'string' ? `binary:${value}` : 'binary:non-text',
        });

        const serializedValues = {
          flag: 'boolean:t',
          document: 'custom-json',
          binary_document: 'custom-json',
          bytes: 'binary:\\x00abff',
        };
        await expect(
          kit.callSqlTransaction(customSerializerSql)
        ).resolves.toEqual([serializedValues]);

        kit.deleteSerializer({ serializerType: 'JSON' });
        await expect(
          kit.callSqlTransaction(customSerializerSql)
        ).resolves.toEqual([
          {
            ...serializedValues,
            document: { kind: 'json' },
            binary_document: { kind: 'jsonb' },
          },
        ]);
      });
    });

    it('uses the same camelCase keys for direct and streamed queries', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        { outKeyTransformCase: 'camelCase' },
        async (kit): Promise<void> => {
          const sql = `
            SELECT i * 10 AS order_total, i AS "ORDER_SEQUENCE"
            FROM generate_series(1, 2) AS i ORDER BY i
          `;
          const expected = [
            { orderTotal: 10, orderSequence: 1 },
            { orderTotal: 20, orderSequence: 2 },
          ];
          await expect(kit.dataSource.query(sql)).resolves.toEqual(expected);

          const runner = kit.dataSource.createQueryRunner();
          try {
            const stream = await runner.stream(sql);
            await expect(stream.toArray()).resolves.toEqual(expected);
          } finally {
            await runner.release();
          }
        }
      );
    });

    it('materializes a named cursor across fetch batches in row order', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        { packagesSettings: procedures },
        async (kit): Promise<void> => {
          const expected = Array.from({ length: 2500 }, (_, index) => ({
            step: index + 1,
          }));
          await expect(
            kit.call(procedures.procedureObjectList.largeCursor)
          ).resolves.toEqual({
            rows: expected,
            outBinds: { out_cursor: expected },
          });
        }
      );
    });

    it('enforces the materialized row limit and releases the connection for the next call', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        {
          packagesSettings: procedures,
          poolSize: 1,
          resourceLimits: { maxProcedureRows: 2000 },
        },
        async (kit): Promise<void> => {
          await expect(
            kit.call(procedures.procedureObjectList.largeCursor)
          ).rejects.toMatchObject({
            message:
              'PostgreSQL procedure result exceeds resourceLimits.maxProcedureRows (2000)',
          });
          await expect(
            kit.callSqlTransaction('SELECT 1 AS value')
          ).resolves.toEqual([{ value: 1 }]);
        }
      );
    });

    it('recognizes leading error envelopes, preserves uniform rows and accepts an opt-out', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        { packagesSettings: procedures },
        async (kit): Promise<void> => {
          const name = procedures.procedureObjectList.resultEnvelope;
          const error = { message: 'Database error: tpk boom' };
          await expect(
            kit.call(name, { error_rows: 1, with_data: false })
          ).rejects.toMatchObject(error);
          await expect(
            kit.call(name, { error_rows: 1, with_data: true })
          ).rejects.toMatchObject(error);

          const uniformRows = [envelope, { ...envelope, error_code: 2 }];
          await expect(
            kit.call(name, { error_rows: 2, with_data: false })
          ).resolves.toEqual({
            rows: uniformRows,
            outBinds: { out_errors: uniformRows, out_data: [] },
          });

          const data = { value: 8 };
          await expect(
            kit.call(
              name,
              { error_rows: 1, with_data: true },
              { errorEnvelopeKeys: { errorCodeKeys: [] } }
            )
          ).resolves.toEqual({
            rows: [envelope, data],
            outBinds: { out_errors: [envelope], out_data: [data] },
          });
        }
      );
    });

    it('binds positional and own named arguments and rejects ambiguous or unreadable payloads', async (): Promise<void> => {
      await withKit(
        requireSettings(),
        { packagesSettings: procedures },
        async (kit): Promise<void> => {
          const name = procedures.procedureObjectList.echoValue;
          await expect(kit.call(name, [17])).resolves.toEqual({
            rows: [],
            outBinds: { out_amount: 17 },
          });
          await expect(
            kit.call(name, { amount: undefined, p_amount: 23 })
          ).resolves.toEqual({ rows: [], outBinds: { out_amount: 23 } });
          await expect(kit.call(name, { unknown: 17 })).resolves.toEqual({
            rows: [],
            outBinds: { out_amount: null },
          });
          await expect(
            kit.call(name, { amount: 17, p_amount: 23 })
          ).rejects.toMatchObject({
            message:
              'Conflicting PostgreSQL procedure payload keys: "amount" and "p_amount"',
          });
          await expect(
            kit.call(name, new InheritedAmount())
          ).rejects.toMatchObject({
            message:
              'Inherited PostgreSQL procedure payload key "amount" for argument "p_amount": only own properties are read, so pass it as an own property, for example by copying it into a plain object',
          });
          await expect(
            kit.call(name, new Map([['amount', 17]]))
          ).rejects.toMatchObject({
            message:
              'PostgreSQL procedure payload is a Map, whose entries are not read as argument keys; pass a plain object, for example Object.fromEntries(map)',
          });
        }
      );
    });

    it('rolls back a write if its SQL block raises an exception', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(`
            DO $$
            BEGIN
              INSERT INTO "${schema}".transaction_rows (id) VALUES (1);
              RAISE EXCEPTION 'tpk transaction failure';
            END;
            $$
          `)
        ).rejects.toMatchObject({
          cause: { code: 'P0001', message: 'tpk transaction failure' },
        });

        await withPostgresClient(requireSettings(), async (client) => {
          const result = await client.query(
            `SELECT id FROM "${schema}".transaction_rows WHERE id = $1`,
            [1]
          );
          expect(result.rows).toEqual([]);
        });
      });
    });

    it('reports an error envelope returned by INSERT after that write commits', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            `INSERT INTO "${schema}".transaction_rows (id) VALUES (:id)
             RETURNING 1 AS error_code, 'tpk boom' AS error_text`,
            { id: 2 }
          )
        ).rejects.toMatchObject({ message: 'Database error: tpk boom' });

        await withPostgresClient(requireSettings(), async (client) => {
          const result = await client.query(
            `SELECT id FROM "${schema}".transaction_rows WHERE id = $1`,
            [2]
          );
          expect(result.rows).toEqual([{ id: 2 }]);
        });
      });
    });

    it('preserves PostgreSQL SQLSTATE 53300 if the pool cannot open a replacement connection', async (): Promise<void> => {
      const currentSettings = requireSettings();
      const password = randomBytes(24).toString('hex');
      await withPostgresClient(currentSettings, async (control) => {
        const ddl = await control.query<{ statement: string }>(
          "SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', $1::text, $2::text) AS statement",
          [limitedRole, password]
        );
        const command = ddl.rows[0];
        if (!command)
          throw new Error('PostgreSQL did not format the fixture role');
        await control.query(command.statement);

        try {
          await withKit(
            currentSettings,
            {
              master: {
                ...currentSettings.config.master,
                username: limitedRole,
                password,
              },
              poolSize: 1,
            },
            async (kit): Promise<void> => {
              const sql = 'SELECT 42 AS value';
              await expect(kit.callSqlTransaction(sql)).resolves.toEqual([
                { value: 42 },
              ]);
              await control.query(
                `ALTER ROLE "${limitedRole}" CONNECTION LIMIT 0`
              );
              const terminated = await control.query<{ terminated: boolean }>(
                `SELECT pg_terminate_backend(pid, 5000) AS terminated
                 FROM pg_stat_activity WHERE usename = $1`,
                [limitedRole]
              );
              expect(terminated.rows).toEqual([{ terminated: true }]);

              // The driver's idle-client disconnect can arrive after the server response.
              // Poll only the read-only statement while the pool notices the dropped connection.
              await vi.waitFor(
                async (): Promise<void> => {
                  const failure = kit.callSqlTransaction(sql);
                  await expect(failure).rejects.toBeInstanceOf(ServerError);
                  await expect(failure).rejects.toMatchObject({
                    cause: { code: '53300' },
                  });
                },
                { timeout: 5000, interval: 50 }
              );
            }
          );
        } finally {
          await control.query(`DROP ROLE "${limitedRole}"`);
        }
      });
    });

    it('shares an in-flight initialization promise and rejects async calls after destroy', async (): Promise<void> => {
      const kit = new TypeOrmProcedureKit(requireSettings());

      try {
        const firstInitialization = kit.initDatabase();
        const secondInitialization = kit.initDatabase();
        expect(secondInitialization).toBe(firstInitialization);
        await firstInitialization;
      } finally {
        await kit.destroy();
      }

      const closed = {
        message: 'TypeOrmProcedureKit is shutting down or destroyed',
      };
      await expect(
        kit.call(procedures.procedureObjectList.echoValue)
      ).rejects.toMatchObject(closed);
      await expect(kit.callSqlTransaction('SELECT 1')).rejects.toMatchObject(
        closed
      );
      await expect(
        kit.makeNotify({ sql: 'LISTEN tpk_runtime', notifyCallback: vi.fn() })
      ).rejects.toMatchObject(closed);
      await expect(kit.getEntityManager()).rejects.toMatchObject(closed);
    });
  }
);
