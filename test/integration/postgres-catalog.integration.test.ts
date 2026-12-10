import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { TypeOrmProcedureKit } from '../../src/index.js';
import { PostgresQueryRunner } from '../../src/typeorm/driver/postgres/PostgresQueryRunner.js';
import { EntitySchema } from '../../src/typeorm/index.js';

import {
  createPostgresIntegrationSettings,
  withKit,
  withPostgresClient,
} from './database-integration.helpers.js';

import type { IModuleConfig } from '../../src/index.js';
import type { PoolConfig } from 'pg';

const settings = createPostgresIntegrationSettings();
const suffix = randomBytes(4).toString('hex');
const schema = `tpk_it_catalog_${suffix}`;
const catalogTable = `tpk_it_catalog_entries_${suffix}`;
const syncTable = 'sync_entries';
const migratedTable = 'tpk_it_catalog_migrated';
const currentSchemaSql = 'SELECT * FROM current_schema()';
const migrationPath = fileURLToPath(
  new URL('./fixtures/postgres-catalog-migration.mjs', import.meta.url)
);

/** Returns the PostgreSQL settings for the environment-gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('PostgreSQL integration settings are missing');
  return settings;
}

describe.skipIf(!settings)(
  'PostgreSQL fork catalog integration',
  { timeout: 60_000 },
  (): void => {
    beforeAll(async (): Promise<void> => {
      await withPostgresClient(requireSettings(), (client) =>
        client.query(`CREATE SCHEMA ${schema}`)
      );
    }, 60_000);

    afterAll(async (): Promise<void> => {
      await withPostgresClient(requireSettings(), (client) =>
        client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
      );
    }, 60_000);

    it('loads physical names and bypasses hostile serializers while preserving consumer queries', async (): Promise<void> => {
      const { database } = requireSettings().config.master;
      await withKit(
        requireSettings(),
        { outKeyTransformCase: 'camelCase', poolSize: 1 },
        async (kit) => {
          const { dataSource } = kit;
          const [session] = await dataSource.query<Array<{ s: string }>>(
            'SELECT current_schema() AS s'
          );
          if (!session) throw new Error('PostgreSQL did not return a schema');
          expect(dataSource.driver.schema).toBe(session.s);
          expect(dataSource.driver.database).toBe(database);
          const serializeVarchar = vi.fn(() => 'serialized varchar');
          const serializeBoolean = vi.fn(() => 'serialized boolean');
          kit.setSerializer({
            serializerType: 'VARCHAR',
            strategy: serializeVarchar,
          });
          kit.setSerializer({
            serializerType: 'BOOLEAN',
            strategy: serializeBoolean,
          });

          const runner = dataSource.createQueryRunner();
          let isTableCreated = false;
          try {
            if (!(runner instanceof PostgresQueryRunner)) {
              throw new Error('Expected the bundled PostgreSQL query runner');
            }
            await expect(runner.query(currentSchemaSql)).resolves.toEqual([
              { currentSchema: session.s },
            ]);
            await expect(runner.getCurrentSchema()).resolves.toBe(session.s);
            await expect(runner.query(currentSchemaSql)).resolves.toEqual([
              { currentSchema: session.s },
            ]);
            await expect(runner.getCurrentDatabase()).resolves.toBe(database);
            await runner.query(`
              CREATE TABLE ${catalogTable} (
                id integer PRIMARY KEY,
                display_name varchar(40) NOT NULL,
                is_active boolean NOT NULL
              )
            `);
            isTableCreated = true;
            await expect(runner.hasTable(catalogTable)).resolves.toBe(true);
            await expect(
              runner.hasColumn(catalogTable, 'display_name')
            ).resolves.toBe(true);
            const table = await runner.getTable(catalogTable);
            expect(table?.name).toBe(catalogTable);
            expect(table?.schema).toBe(session.s);
            expect(table?.columns.map(({ name }) => name).sort()).toEqual([
              'display_name',
              'id',
              'is_active',
            ]);
            expect(serializeVarchar).not.toHaveBeenCalled();
            expect(serializeBoolean).not.toHaveBeenCalled();

            await expect(
              runner.query(
                "SELECT 'label'::varchar AS display_name, TRUE AS is_active"
              )
            ).resolves.toEqual([
              {
                displayName: 'serialized varchar',
                isActive: 'serialized boolean',
              },
            ]);
            expect(serializeVarchar).toHaveBeenCalledTimes(1);
            expect(serializeBoolean).toHaveBeenCalledTimes(1);
          } finally {
            try {
              if (isTableCreated) {
                await runner.query(
                  `DROP TABLE ${catalogTable}`,
                  undefined,
                  true
                );
              }
            } finally {
              await runner.release();
            }
          }
        }
      );
    });

    it('synchronizes the same entity across two starts', async (): Promise<void> => {
      const entity = new EntitySchema({
        name: syncTable,
        tableName: syncTable,
        schema,
        columns: {
          id: { type: 'integer', primary: true },
          displayName: {
            type: 'varchar',
            length: 40,
            name: 'display_name',
          },
        },
      });
      await withKit(
        requireSettings(),
        { outKeyTransformCase: 'camelCase' },
        async (kit) => {
          const { dataSource } = kit;
          dataSource.setOptions({ entities: [entity], synchronize: true });

          await dataSource.destroy();
          await dataSource.initialize();
          await dataSource
            .getRepository(entity)
            .insert({ id: 17, displayName: 'existing row' });
          await dataSource.destroy();
          await dataSource.initialize();
          await expect(
            dataSource.getRepository(entity).find()
          ).resolves.toEqual([{ id: 17, displayName: 'existing row' }]);
        }
      );
    });

    it('runs startup migrations once across kit instances and reverts the migration', async (): Promise<void> => {
      // The driver supplies explicit startup options, which take precedence over PGOPTIONS.
      // Append a search path to the real pool so the kit's fixed migrations table stays isolated.
      const { Pool } = pg;
      pg.Pool = class FixturePool extends Pool {
        /** Preserves the caller's options and isolates the migration history. */
        public constructor(options?: PoolConfig) {
          super({
            ...options,
            options:
              `${options?.options ?? ''} -c search_path=${schema},public`.trim(),
          });
        }
      };
      try {
        await verifyStartupMigrations();
      } finally {
        pg.Pool = Pool;
      }
    });
  }
);

/** Applies a fixture migration on startup, checks a second startup and reverts it. */
async function verifyStartupMigrations(): Promise<void> {
  const base = requireSettings();
  const options = {
    ...base,
    config: { ...base.config, outKeyTransformCase: 'camelCase' },
    migration: {
      isNeedMigrationStart: true,
      migrationPath: [migrationPath],
    },
  } satisfies IModuleConfig;
  const first = new TypeOrmProcedureKit(options);
  try {
    await first.initDatabase();
    expect(first.dataSource.driver.schema).toBe(schema);
    await expect(
      first.callSqlTransaction(`SELECT display_name FROM ${migratedTable}`)
    ).resolves.toEqual([{ displayName: 'catalog migration' }]);
  } finally {
    await first.destroy();
  }

  const second = new TypeOrmProcedureKit(options);
  try {
    await second.initDatabase();
    expect(second.dataSource.driver.schema).toBe(schema);
    await expect(second.dataSource.showMigrations()).resolves.toBe(false);
    await expect(
      second.callSqlTransaction(
        `SELECT count(*)::int AS row_count FROM migrations`
      )
    ).resolves.toEqual([{ rowCount: 1 }]);
    await second.dataSource.undoLastMigration();
    await expect(second.dataSource.showMigrations()).resolves.toBe(true);
    const runner = second.dataSource.createQueryRunner();
    try {
      await expect(runner.hasTable(migratedTable)).resolves.toBe(false);
    } finally {
      await runner.release();
    }
  } finally {
    await second.destroy();
  }
}
