import { randomBytes } from 'node:crypto';

import oracledb from 'oracledb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OracleQueryRunner } from '../../src/typeorm/driver/oracle/OracleQueryRunner.js';
import { EntitySchema } from '../../src/typeorm/index.js';

import {
  createOracleIntegrationSettings,
  withKit,
  withOracleConnection,
} from './database-integration.helpers.js';

const settings = createOracleIntegrationSettings();
const suffix = randomBytes(4).toString('hex');
const catalogTable = `TPK_IT_CATALOG_${suffix.toUpperCase()}`;
const syncTable = `TPK_IT_CATALOG_SYNC_${suffix.toUpperCase()}`;
const mixedCaseTable = `TPK_IT_Catalog_Mix_${suffix}`;
const schemaSql =
  "SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AS \"schema_name\" FROM dual";
const sessionSql = `SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AS "s",
                           SYS_CONTEXT('USERENV','DB_NAME') AS "db" FROM dual`;
const outFormat = { outFormat: oracledb.OUT_FORMAT_OBJECT };

/** Returns the Oracle settings for the environment-gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('Oracle integration settings are missing');
  return settings;
}

/** Creates metadata for one physical table with explicit names unaffected by naming strategy. */
function createEntity(tableName: string, idColumn: string): EntitySchema {
  return new EntitySchema({
    name: tableName,
    tableName,
    columns: {
      id: { type: 'number', name: idColumn, primary: true },
    },
  });
}

describe.skipIf(!settings)(
  'Oracle fork catalog integration',
  { timeout: 60_000 },
  (): void => {
    beforeAll(async (): Promise<void> => {
      await withOracleConnection(requireSettings(), (connection) =>
        connection.execute(
          `CREATE TABLE ${catalogTable} (
             ID NUMBER PRIMARY KEY,
             DISPLAY_NAME VARCHAR2(40) NOT NULL
           )`,
          [],
          outFormat
        )
      );
    }, 60_000);

    afterAll(async (): Promise<void> => {
      await withOracleConnection(requireSettings(), async (connection) => {
        for (const tableName of [catalogTable, syncTable, mixedCaseTable]) {
          await connection.execute(
            `BEGIN
               EXECUTE IMMEDIATE 'DROP TABLE "${tableName}" PURGE';
             EXCEPTION WHEN OTHERS THEN
               IF SQLCODE != -942 THEN RAISE; END IF;
             END;`,
            [],
            outFormat
          );
        }
      });
    }, 60_000);

    it('reads physical names and preserves consumer casing on the same connection', async (): Promise<void> => {
      const session = await withOracleConnection(
        requireSettings(),
        async (connection) => {
          const result = await connection.execute<{ s: string; db: string }>(
            sessionSql,
            [],
            outFormat
          );
          const [row] = result.rows ?? [];
          if (!row) throw new Error('Oracle did not return session metadata');
          return row;
        }
      );

      await withKit(
        requireSettings(),
        { outKeyTransformCase: 'camelCase', poolSize: 1 },
        async (kit) => {
          const { dataSource } = kit;
          expect(dataSource.driver.schema).toBe(session.s);
          const runner = dataSource.createQueryRunner();
          try {
            if (!(runner instanceof OracleQueryRunner)) {
              throw new Error('Expected the bundled Oracle query runner');
            }
            // Reuse the exact statement and connection on both sides of the catalog call.
            await expect(runner.query(schemaSql)).resolves.toEqual([
              { schemaName: session.s },
            ]);
            await expect(runner.getCurrentSchema()).resolves.toBe(session.s);
            await expect(runner.query(schemaSql)).resolves.toEqual([
              { schemaName: session.s },
            ]);
            await expect(runner.getCurrentDatabase()).resolves.toBe(session.db);

            await expect(runner.hasTable(catalogTable)).resolves.toBe(true);
            await expect(
              runner.hasColumn(catalogTable, 'DISPLAY_NAME')
            ).resolves.toBe(true);
            const table = await runner.getTable(catalogTable);
            expect(table?.name).toBe(catalogTable);
            expect(table?.schema).toBe(session.s);
            expect(table?.columns.map(({ name }) => name).sort()).toEqual([
              'DISPLAY_NAME',
              'ID',
            ]);
          } finally {
            await runner.release();
          }
        }
      );
    });

    it('synchronizes the same entity across two starts', async (): Promise<void> => {
      const entity = createEntity(syncTable, 'ID');
      await withKit(
        requireSettings(),
        { outKeyTransformCase: 'camelCase', identifierQuoting: 'enabled' },
        async (kit) => {
          const { dataSource } = kit;
          dataSource.setOptions({ entities: [entity], synchronize: true });

          await dataSource.destroy();
          await dataSource.initialize();
          await dataSource.getRepository(entity).insert({ id: 17 });
          await dataSource.destroy();
          await dataSource.initialize();
          await expect(
            dataSource.getRepository(entity).find()
          ).resolves.toEqual([{ id: 17 }]);
        }
      );
    });

    it('creates a case-sensitive table through synchronization even when QueryBuilder quoting is disabled', async (): Promise<void> => {
      const entity = createEntity(mixedCaseTable, 'Mixed_Id');
      await withKit(
        requireSettings(),
        { outKeyTransformCase: 'camelCase', identifierQuoting: 'disabled' },
        async (kit) => {
          const { dataSource } = kit;
          dataSource.setOptions({ entities: [entity], synchronize: true });
          await dataSource.destroy();
          await dataSource.initialize();
          await dataSource.query(
            `INSERT INTO "${mixedCaseTable}" ("Mixed_Id") VALUES (:1)`,
            [23]
          );

          const repository = dataSource.getRepository(entity);
          await expect(
            repository.createQueryBuilder('entry').getMany()
          ).rejects.toThrow('ORA-00942');

          dataSource.setOptions({ identifierQuoting: 'enabled' });
          await expect(
            repository.createQueryBuilder('entry').getMany()
          ).resolves.toEqual([{ id: 23 }]);
        }
      );
    });
  }
);
