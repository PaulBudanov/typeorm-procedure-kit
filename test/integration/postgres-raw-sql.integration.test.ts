import { describe, expect, it } from 'vitest';

import { ServerError } from '../../src/index.js';

import {
  createPostgresIntegrationSettings,
  withKit,
} from './database-integration.helpers.js';

const settings = createPostgresIntegrationSettings();

/** Supplies the PostgreSQL settings to a case in this gated suite. */
function requireSettings(): NonNullable<typeof settings> {
  if (!settings) throw new Error('PostgreSQL integration settings are missing');
  return settings;
}

describe.skipIf(!settings)(
  'PostgreSQL raw SQL integration',
  { timeout: 60_000 },
  (): void => {
    it('binds each occurrence of a mixed-case name', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            'SELECT :userId::int AS first, :USERID::int AS second, :userId::int + 1 AS third',
            { userId: 7 }
          )
        ).resolves.toEqual([{ first: 7, second: 7, third: 8 }]);
      });
    });

    it('binds null and explicit undefined as SQL NULL', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            "SELECT COALESCE(:status::text, 'none') AS status, :missing::int IS NULL AS is_null",
            { status: undefined, missing: null }
          )
        ).resolves.toEqual([{ status: 'none', is_null: true }]);

        await expect(
          kit.callSqlTransaction('SELECT :id::int AS id', {
            id: undefined,
            ID: 2,
          })
        ).resolves.toEqual([{ id: 2 }]);
      });
    });

    it('rejects conflicting, missing and spread placeholders', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        const conflicting = kit.callSqlTransaction('SELECT :id::int AS id', {
          id: 1,
          ID: 2,
        });
        await expect(conflicting).rejects.toBeInstanceOf(ServerError);
        await expect(conflicting).rejects.toMatchObject({
          message:
            'Raw SQL placeholder :id has more than one value in params; supplied keys that differ only in letter case: "id", "ID"',
        });

        const missing = kit.callSqlTransaction('SELECT :missing::int AS id', {
          id: undefined,
          status: null,
        });
        await expect(missing).rejects.toBeInstanceOf(ServerError);
        await expect(missing).rejects.toMatchObject({
          message:
            'Raw SQL placeholder :missing has no value in params; supplied keys: "id", "status"',
        });

        const spread = kit.callSqlTransaction('SELECT 1 WHERE 1 IN (:...ids)', {
          ids: [1, 2],
        });
        await expect(spread).rejects.toBeInstanceOf(ServerError);
        await expect(spread).rejects.toMatchObject({
          message:
            'Raw SQL placeholder :...ids expands an array, which raw SQL does not support; bind the array to one placeholder instead, for example = ANY(:IDS) on PostgreSQL',
        });
      });
    });

    it('binds an array as one ANY parameter', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            'SELECT id FROM generate_series(1, 4) AS ids(id) WHERE id = ANY(:ids) ORDER BY id',
            { ids: [4, 2] }
          )
        ).resolves.toEqual([{ id: 2 }, { id: 4 }]);
      });
    });

    it('leaves array slices, casts, literals and comments as SQL', async (): Promise<void> => {
      await withKit(requireSettings(), {}, async (kit): Promise<void> => {
        await expect(
          kit.callSqlTransaction(
            `
            SELECT tags[1:2] AS numeric_slice, tags[1: n] AS named_slice,
                   ':quoted'::text AS quoted, $$ :dollar $$ AS dollar, :value::int AS bound
              FROM (VALUES (ARRAY['a', 'b', 'c'], 3)) AS source(tags, n)
              /* :block */ -- :line
          `,
            { value: 9 }
          )
        ).resolves.toEqual([
          {
            numeric_slice: ['a', 'b'],
            named_slice: ['a', 'b', 'c'],
            quoted: ':quoted',
            dollar: ' :dollar ',
            bound: 9,
          },
        ]);
      });
    });
  }
);
