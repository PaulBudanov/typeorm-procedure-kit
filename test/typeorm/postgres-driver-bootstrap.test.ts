import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { DataSource } from '../../src/typeorm/data-source/DataSource.js';
import { PostgresDriver } from '../../src/typeorm/driver/postgres/PostgresDriver.js';

/** Supplies an observable pool and client without opening a network connection. */
function createPoolFixture(connectionError?: Error) {
  const pool = new pg.Pool();
  const release = vi.fn<pg.PoolClient['release']>();
  const client = Object.assign(new pg.Client(), { release });
  const connect = vi.spyOn(pool, 'connect').mockImplementation((callback) => {
    callback(connectionError, connectionError ? undefined : client, release);
  });
  const end = vi.spyOn(pool, 'end');

  return { pool, client, connect, release, end };
}

/** Uses the ordinary DataSource driver factory with injected test pools. */
function createDataSource(
  createPool: (options: pg.PoolConfig) => pg.Pool,
  replicaHosts: Array<string> = []
) {
  const dataSource = new DataSource({
    type: 'postgres',
    driver: new Proxy(pg, {
      get(target, property, receiver): unknown {
        if (property === 'Pool') {
          return function testPool(options: pg.PoolConfig): pg.Pool {
            return createPool(options);
          };
        }
        return Reflect.get(target, property, receiver);
      },
    }),
    host: 'master',
    ...(replicaHosts.length > 0
      ? {
          replication: {
            master: { host: 'master' },
            slaves: replicaHosts.map((host) => ({ host })),
          },
        }
      : {}),
  });
  const { driver } = dataSource;
  if (!(driver instanceof PostgresDriver))
    throw new TypeError('Expected the PostgreSQL driver');

  return { dataSource, driver };
}

/** Makes bootstrap reads borrow a physical client while keeping SQL out of the fixture. */
function stubMetadata(driver: PostgresDriver, schemaError?: Error) {
  const runner = driver.createQueryRunner('master');
  const getVersion = vi
    .spyOn(runner, 'getVersion')
    .mockImplementation(async () => {
      await runner.connect();
      return '16.4';
    });
  vi.spyOn(runner, 'getCurrentDatabase').mockResolvedValue('database');
  const getSchema = vi.spyOn(runner, 'getCurrentSchema');
  if (schemaError) getSchema.mockRejectedValue(schemaError);
  else getSchema.mockResolvedValue('app');

  return { runner, getVersion, release: vi.spyOn(runner, 'release') };
}

describe('PostgreSQL driver bootstrap', (): void => {
  it('returns a replica failure promptly and closes both ready and late pools', async (): Promise<void> => {
    const creationError = new Error('replica probe failed');
    const ready = createPoolFixture();
    const failed = createPoolFixture(creationError);
    const late = createPoolFixture();
    let finishProbe: (() => void) | undefined;
    let finishClose: (() => void) | undefined;
    late.connect.mockImplementationOnce((callback) => {
      finishProbe = () => callback(undefined, late.client, late.release);
    });
    late.end.mockImplementationOnce((callback) => {
      finishClose = callback;
    });
    const createPool = vi
      .fn<(options: pg.PoolConfig) => pg.Pool>()
      .mockReturnValueOnce(ready.pool)
      .mockReturnValueOnce(failed.pool)
      .mockReturnValueOnce(late.pool);
    const { dataSource, driver } = createDataSource(createPool, [
      'ready',
      'failed',
      'late',
    ]);
    const startupOutcome = dataSource
      .initialize()
      .catch((error: unknown) => error);

    try {
      expect(
        await Promise.race([
          startupOutcome,
          new Promise<string>((resolve) =>
            setImmediate(() => resolve('pending'))
          ),
        ])
      ).toBe(creationError);

      expect(ready.end).toHaveBeenCalledOnce();
      expect(failed.end).toHaveBeenCalledOnce();
      expect(late.end).not.toHaveBeenCalled();
      await expect(dataSource.initialize()).rejects.toThrow(
        'still in progress'
      );
    } finally {
      finishProbe?.();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    try {
      expect(late.release).toHaveBeenCalledOnce();
      expect(late.end).toHaveBeenCalledOnce();
      await expect(dataSource.initialize()).rejects.toThrow(
        'still in progress'
      );
    } finally {
      finishClose?.();
    }
    expect(createPool.mock.calls.map(([options]) => options.host)).toEqual([
      'ready',
      'failed',
      'late',
    ]);
    expect(driver.master).toBeUndefined();
    expect(driver.slaves).toEqual([]);
    expect(dataSource.isInitialized).toBe(false);
  });

  it('closes the failed primary pool and every successful replica pool', async (): Promise<void> => {
    const creationError = new Error('primary probe failed');
    const first = createPoolFixture();
    const second = createPoolFixture();
    const failed = createPoolFixture(creationError);
    const createPool = vi
      .fn<(options: pg.PoolConfig) => pg.Pool>()
      .mockReturnValueOnce(first.pool)
      .mockReturnValueOnce(second.pool)
      .mockReturnValueOnce(failed.pool);
    const { dataSource, driver } = createDataSource(createPool, [
      'first',
      'second',
    ]);

    await expect(dataSource.initialize()).rejects.toBe(creationError);

    expect(createPool.mock.calls.map(([options]) => options.host)).toEqual([
      'first',
      'second',
      'master',
    ]);
    for (const fixture of [first, second, failed]) {
      expect(fixture.end).toHaveBeenCalledOnce();
    }
    expect(driver.master).toBeUndefined();
    expect(driver.slaves).toEqual([]);
  });

  it('reports a late replica cleanup failure once and retains the pool for disconnect', async (): Promise<void> => {
    const creationError = new Error('replica probe failed');
    const failed = createPoolFixture(creationError);
    const late = createPoolFixture();
    let finishProbe: (() => void) | undefined;
    late.connect.mockImplementationOnce((callback) => {
      finishProbe = () => callback(undefined, late.client, late.release);
    });
    late.end.mockImplementationOnce(() => {
      throw new Error('late pool close failed');
    });
    const createPool = vi
      .fn<(options: pg.PoolConfig) => pg.Pool>()
      .mockReturnValueOnce(failed.pool)
      .mockReturnValueOnce(late.pool);
    const { dataSource, driver } = createDataSource(createPool, [
      'failed',
      'late',
    ]);
    const log = vi.spyOn(dataSource.logger, 'log');

    try {
      await expect(dataSource.initialize()).rejects.toBe(creationError);
    } finally {
      finishProbe?.();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    expect(log).toHaveBeenCalledExactlyOnceWith(
      'warn',
      'Failed to close a PostgreSQL replica pool after failed startup. The pool was retained for cleanup.'
    );
    expect(late.end).toHaveBeenCalledOnce();
    expect(driver.master).toBeUndefined();
    expect(driver.slaves).toEqual([]);
    await driver.disconnect();
    expect(late.end).toHaveBeenCalledTimes(2);
    expect(failed.end).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
  });

  it('releases the runner, discards partial metadata and initializes again after a catalog failure', async (): Promise<void> => {
    const metadataError = new Error('schema read failed');
    const failed = createPoolFixture();
    const healthy = createPoolFixture();
    const createPool = vi
      .fn<(options: pg.PoolConfig) => pg.Pool>()
      .mockReturnValueOnce(failed.pool)
      .mockReturnValueOnce(healthy.pool);
    const { dataSource, driver } = createDataSource(createPool);
    const first = stubMetadata(driver, metadataError);
    const second = stubMetadata(driver);
    vi.spyOn(driver, 'createQueryRunner')
      .mockReturnValueOnce(first.runner)
      .mockReturnValueOnce(second.runner);

    await expect(dataSource.initialize()).rejects.toBe(metadataError);

    expect(first.release).toHaveBeenCalledOnce();
    expect(failed.release).toHaveBeenCalledTimes(2);
    expect(failed.end).toHaveBeenCalledOnce();
    expect(driver.connectedQueryRunners).toEqual([]);
    expect(driver.master).toBeUndefined();
    expect(driver.version).toBeUndefined();
    expect(driver.database).toBeUndefined();
    expect(driver.searchSchema).toBeUndefined();

    await expect(dataSource.initialize()).resolves.toBe(dataSource);

    expect(second.getVersion).toHaveBeenCalledOnce();
    expect(second.release).toHaveBeenCalledOnce();
    expect(driver.master).toBe(healthy.pool);
    expect(driver.schema).toBe('app');
    expect(driver.version).toBe('16.4');
    expect(driver.database).toBe('database');
    expect(healthy.end).not.toHaveBeenCalled();

    await dataSource.destroy();

    expect(healthy.end).toHaveBeenCalledOnce();
    expect(failed.end).toHaveBeenCalledOnce();
  });

  it('retains failed cleanup for retry and preserves the metadata and runner errors', async (): Promise<void> => {
    const metadataError = new Error('schema read failed');
    const releaseError = new Error('runner release reported a failure');
    const cleanupError = new Error('pool close failed');
    const failed = createPoolFixture();
    failed.end.mockImplementationOnce(() => {
      throw cleanupError;
    });
    failed.release
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw releaseError;
      });
    const { dataSource, driver } = createDataSource(() => failed.pool);
    const first = stubMetadata(driver, metadataError);
    vi.spyOn(driver, 'createQueryRunner').mockReturnValue(first.runner);

    await expect(dataSource.initialize()).rejects.toMatchObject({
      cause: metadataError,
      errors: [metadataError, releaseError, cleanupError],
    });

    expect(first.release).toHaveBeenCalledOnce();
    expect(failed.end).toHaveBeenCalledOnce();
    expect(driver.master).toBeUndefined();
    expect(driver.slaves).toEqual([]);
    expect(driver.connectedQueryRunners).toEqual([]);
    await driver.disconnect();
    expect(failed.end).toHaveBeenCalledTimes(2);
  });

  it('retries a failed probe pool closure before allocating a replacement pool', async (): Promise<void> => {
    const creationError = new Error('pool probe failed');
    const cleanupError = new Error('pool close failed');
    const failed = createPoolFixture(creationError);
    failed.end.mockImplementationOnce(() => {
      throw cleanupError;
    });
    const healthy = createPoolFixture();
    const createPool = vi
      .fn<(options: pg.PoolConfig) => pg.Pool>()
      .mockReturnValueOnce(failed.pool)
      .mockImplementationOnce(() => {
        expect(failed.pool.ended).toBe(true);
        return healthy.pool;
      });
    const { dataSource, driver } = createDataSource(createPool);
    const bootstrap = stubMetadata(driver);
    vi.spyOn(driver, 'createQueryRunner').mockReturnValueOnce(bootstrap.runner);

    await expect(dataSource.initialize()).rejects.toMatchObject({
      cause: creationError,
      errors: [creationError, cleanupError],
    });

    expect(failed.end).toHaveBeenCalledOnce();
    expect(driver.master).toBeUndefined();
    expect(driver.slaves).toEqual([]);

    await expect(dataSource.initialize()).resolves.toBe(dataSource);

    expect(failed.end).toHaveBeenCalledTimes(2);
    expect(driver.master).toBe(healthy.pool);
    await dataSource.destroy();
    expect(healthy.end).toHaveBeenCalledOnce();
  });
});
