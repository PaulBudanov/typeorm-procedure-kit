import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = await mkdtemp(join(tmpdir(), 'typeorm-procedure-kit-'));
const maxPackedBytes = 1_500_000;
const maxUnpackedBytes = 7_000_000;
// ESM and CommonJS each need a declaration tree with the matching module kind.
const maxEntryCount = 2_250;
const publicEntryPoints = [
  'index',
  'nest/index',
  'typeorm/index',
  'typeorm-extend/index',
];
const requiredPackagePaths = [
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'LICENSE.md',
  'README.md',
  'THIRD_PARTY_NOTICES.md',
  'dist/cjs/package.json',
  ...publicEntryPoints.flatMap((entryPoint) => [
    `dist/cjs/${entryPoint}.js`,
    `dist/cjs/${entryPoint}.d.ts`,
    `dist/esm/${entryPoint}.js`,
    `dist/types/${entryPoint}.d.ts`,
  ]),
  'docs/MIGRATION_V3.md',
  'docs/MIGRATION_V4.md',
  'docs/TYPEORM_FORK.md',
  'package.json',
];
const minimumPostgresPeers = { pg: '8.5.1', 'pg-query-stream': '4.12.0' };
const minimumNest12 = '12.0.1';
const sourcePackageJson = JSON.parse(
  await readFile(join(projectRoot, 'package.json'), 'utf8')
);
const supportedScenarios = new Set([
  'combined',
  'vendor-neutral',
  'postgres',
  'postgres-min',
  'oracle',
  'nest10',
  'nest11',
  'nest12-min',
  'nest12',
]);
const scenario =
  process.env.PROCEDURE_KIT_CONSUMER_SCENARIO ?? process.argv[2] ?? 'combined';
const isNest12 = scenario === 'nest12-min' || scenario === 'nest12';

if (!supportedScenarios.has(scenario)) {
  throw new Error(
    `Unknown package consumer scenario "${scenario}". Expected one of: ${Array.from(supportedScenarios).join(', ')}`
  );
}

function run(command, args, cwd = projectRoot) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (result.error || result.status !== 0) {
    throw new Error(
      [
        `${command} ${args.join(' ')} failed with exit code ${result.status}`,
        result.error?.message,
        result.stdout,
        result.stderr,
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  return result.stdout;
}

function parseJson(value, description) {
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`${description} is not valid JSON`, { cause: error });
  }
}

/**
 * Packs the project into the temporary directory and checks its contents and size.
 * @returns {{ filename: string, tarballPath: string }} Archive name and path.
 * @throws {Error} If packing fails or the archive violates package requirements.
 */
function packProject() {
  const results = parseJson(
    run('npm', [
      'pack',
      '--ignore-scripts',
      '--json',
      '--pack-destination',
      tempRoot,
      '--cache',
      join(tempRoot, 'npm-cache'),
    ]),
    'npm pack output'
  );
  if (!Array.isArray(results) || results.length !== 1) {
    throw new Error('npm pack must return exactly one package result');
  }

  const packResult = results[0];
  if (
    !packResult ||
    typeof packResult !== 'object' ||
    typeof packResult.filename !== 'string' ||
    typeof packResult.size !== 'number' ||
    typeof packResult.unpackedSize !== 'number' ||
    typeof packResult.entryCount !== 'number' ||
    !Array.isArray(packResult.files)
  ) {
    throw new Error('npm pack returned an invalid package result');
  }
  if (
    packResult.size > maxPackedBytes ||
    packResult.unpackedSize > maxUnpackedBytes ||
    packResult.entryCount > maxEntryCount
  ) {
    throw new Error(
      `Package exceeds its size budget: ${packResult.size} packed bytes, ${packResult.unpackedSize} unpacked bytes, ${packResult.entryCount} entries`
    );
  }

  const entries = new Set(packResult.files.map((file) => file.path));
  for (const requiredPath of requiredPackagePaths) {
    if (!entries.has(requiredPath)) {
      throw new Error(`Packed package is missing ${requiredPath}`);
    }
  }

  for (const entry of entries) {
    if (
      entry === 'SBOM.cdx.json' ||
      entry.startsWith('.github/') ||
      entry.startsWith('reports/') ||
      entry.startsWith('scripts/') ||
      entry.startsWith('src/') ||
      entry.endsWith('.map') ||
      (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) ||
      entry.toLowerCase().includes('tsbuildinfo') ||
      entry === '.env' ||
      entry.startsWith('.env.')
    ) {
      throw new Error(`Packed package contains forbidden path ${entry}`);
    }
  }

  return {
    filename: packResult.filename,
    tarballPath: join(tempRoot, packResult.filename),
  };
}

/**
 * Verifies that the consumer installation contains all required package files.
 * @param {string} packageRoot - Root of the installed package.
 * @throws {Error} If a required file cannot be found or accessed.
 */
async function validateInstalledPackage(packageRoot) {
  for (const requiredPath of requiredPackagePaths) {
    if (!(await pathExists(join(packageRoot, requiredPath)))) {
      throw new Error(`Installed package is missing ${requiredPath}`);
    }
  }
}

/**
 * Reads a dependency version installed at the root of the given project.
 * @param {string} packageName - Name of the installed dependency.
 * @param {string} installationRoot - Project directory containing node_modules.
 * @returns {Promise<string>} The installed package version.
 */
async function getInstalledVersion(
  packageName,
  installationRoot = projectRoot
) {
  const packageJson = JSON.parse(
    await readFile(
      join(installationRoot, 'node_modules', packageName, 'package.json'),
      'utf8'
    )
  );
  return packageJson.version;
}

async function pathExists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

/** Returns the dependency versions or ranges for the isolated consumer. */
async function getScenarioDependencies() {
  if (scenario === 'postgres-min') return minimumPostgresPeers;
  if (isNest12) {
    const version =
      scenario === 'nest12-min' ? minimumNest12 : `^${minimumNest12}`;
    return { '@nestjs/common': version, '@nestjs/core': version };
  }

  const dependencies = {};

  if (scenario === 'combined' || scenario === 'postgres') {
    dependencies.pg = await getInstalledVersion('pg');
    dependencies['pg-query-stream'] =
      await getInstalledVersion('pg-query-stream');
  }
  if (scenario === 'combined' || scenario === 'oracle') {
    dependencies.oracledb = await getInstalledVersion('oracledb');
  }
  if (scenario === 'combined') {
    dependencies['@nestjs/common'] =
      await getInstalledVersion('@nestjs/common');
  } else if (scenario === 'nest10') {
    dependencies['@nestjs/common'] = '^10.4.16';
  } else if (scenario === 'nest11') {
    dependencies['@nestjs/common'] = '^11.0.16';
  }

  return dependencies;
}

function shouldImportNest() {
  return scenario === 'combined' || scenario.startsWith('nest');
}

/** Indicates whether the consumer should load the PostgreSQL driver and adapter. */
function shouldLoadPostgres() {
  return (
    scenario === 'combined' ||
    scenario === 'postgres' ||
    scenario === 'postgres-min'
  );
}

function shouldLoadOracle() {
  return scenario === 'combined' || scenario === 'oracle';
}

/** Returns whether the given runtime package belongs in this consumer. */
function expectedRuntimePeer(packageName) {
  if (packageName === 'pg') return shouldLoadPostgres();
  if (packageName === 'pg-query-stream') return shouldLoadPostgres();
  if (packageName === 'oracledb') return shouldLoadOracle();
  if (packageName === '@nestjs/common') return shouldImportNest();
  if (packageName === '@nestjs/core') return isNest12;
  return false;
}

try {
  const { filename, tarballPath } = packProject();

  const consumerRoot = join(tempRoot, 'consumer');
  // The compatibility package's own version differs from the compiler it exposes.
  const ts6 = ts.version;
  const ts7 = await getInstalledVersion('@typescript/native-7');
  assert.match(ts6, /^6\./);
  assert.match(ts7, /^7\./);
  await mkdir(consumerRoot, { recursive: true });
  await writeFile(
    join(consumerRoot, 'package.json'),
    `${JSON.stringify(
      {
        private: true,
        type: 'module',
        dependencies: await getScenarioDependencies(),
        devDependencies: {
          '@types/node': await getInstalledVersion('@types/node'),
          typescript: ts7,
          typescript6: `npm:typescript@${ts6}`,
        },
      },
      null,
      2
    )}\n`
  );
  const installArguments = [
    'install',
    tarballPath,
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--package-lock=false',
    '--logs-max=0',
    '--update-notifier=false',
    '--cache',
    join(tempRoot, 'npm-cache'),
  ];
  if (process.env.PROCEDURE_KIT_CONSUMER_OFFLINE === '1') {
    installArguments.push('--offline');
  }
  run('npm', installArguments, consumerRoot);

  const installedPackageJson = JSON.parse(
    await readFile(
      join(
        consumerRoot,
        'node_modules',
        'typeorm-procedure-kit',
        'package.json'
      ),
      'utf8'
    )
  );
  if (installedPackageJson.version !== sourcePackageJson.version) {
    throw new Error(
      `Expected package version ${sourcePackageJson.version}, received ${installedPackageJson.version}`
    );
  }
  if (installedPackageJson.private !== undefined) {
    throw new Error('Published package manifest must not contain private');
  }
  await validateInstalledPackage(
    join(consumerRoot, 'node_modules', 'typeorm-procedure-kit')
  );

  for (const runtimePeer of [
    'pg',
    'pg-query-stream',
    'oracledb',
    '@nestjs/common',
    '@nestjs/core',
  ]) {
    const isInstalled = await pathExists(
      join(consumerRoot, 'node_modules', ...runtimePeer.split('/'))
    );
    if (isInstalled !== expectedRuntimePeer(runtimePeer)) {
      throw new Error(
        `${scenario} consumer ${
          isInstalled ? 'unexpectedly installed' : 'is missing'
        } runtime peer ${runtimePeer}`
      );
    }
  }

  if (isNest12) {
    for (const peer of ['@nestjs/common', '@nestjs/core']) {
      const version = await getInstalledVersion(peer, consumerRoot);
      console.log(`${scenario} installed ${peer}@${version}`);
      if (scenario === 'nest12-min') assert.equal(version, minimumNest12);
      else assert.match(version, /^12\./);
    }
    const checkResolution = `
      import assert from 'node:assert/strict';
      import { createRequire } from 'node:module';
      import { resolve, sep } from 'node:path';
      import { fileURLToPath } from 'node:url';

      const require = createRequire(import.meta.url);
      const root = resolve('node_modules') + sep;
      for (const name of ['typeorm-procedure-kit/nestjs', '@nestjs/common', '@nestjs/core']) {
        const esm = fileURLToPath(import.meta.resolve(name));
        const cjs = require.resolve(name);
        assert.ok(esm.startsWith(root), esm);
        assert.ok(cjs.startsWith(root), cjs);
      }
    `;
    run('node', ['--input-type=module', '-e', checkResolution], consumerRoot);
  }

  if (scenario === 'postgres-min') {
    for (const [peer, version] of Object.entries(minimumPostgresPeers)) {
      const installedVersion = await getInstalledVersion(peer, consumerRoot);
      if (installedVersion !== version) {
        throw new Error(
          `Expected ${peer}@${version}, received ${peer}@${installedVersion}`
        );
      }
    }
  }

  const baseSubpaths = [
    'typeorm-procedure-kit',
    'typeorm-procedure-kit/typeorm',
    'typeorm-procedure-kit/typeorm-extend',
  ];
  for (const subpath of baseSubpaths) {
    run(
      'node',
      ['--input-type=module', '-e', `await import('${subpath}')`],
      consumerRoot
    );
    run('node', ['-e', `require('${subpath}')`], consumerRoot);
  }

  if (isNest12) {
    // Each format gets its own process. Only the database boundary is stubbed.
    const nestSmoke = `
      const { TypeOrmProcedureKitNestModule: KitModule, TypeOrmProcedureKitNestService: Service } = kit;
      const config = {
        logger: { module: console },
        config: {
          type: 'postgres',
          master: { host: 'localhost', port: 5432, database: 'db', username: 'user', password: '' },
          poolSize: 1,
          parseInt8AsNumber: false,
        },
      };
      const injections = [
        [kit.InjectCallProcedure, kit.CALL_PROCEDURE],
        [kit.InjectCallSql, kit.CALL_SQL],
        [kit.InjectGetDataSource, kit.GET_DATA_SOURCE],
        [kit.InjectMakeNotify, kit.MAKE_NOTIFY],
        [kit.InjectUnlistenNotify, kit.UNLISTEN_NOTIFY],
        [kit.InjectSetSerializer, kit.SET_SERIALIZER],
        [kit.InjectDeleteSerializer, kit.DELETE_SERIALIZER],
        [kit.InjectDeleteAllSerializers, kit.DELETE_ALL_SERIALIZERS],
      ];
      class Client {
        /** Captures the methods injected by the importing module. */
        constructor(...methods) {
          this.methods = methods;
        }
      }
      for (const [index, [decorate]] of injections.entries()) {
        decorate()(Client, undefined, index);
      }
      common.Injectable()(Client);

      /** Starts an independent application with the given registration. */
      function start(registration) {
        class App {}
        common.Module({ imports: [registration], providers: [Client] })(App);
        return NestFactory.createApplicationContext(App, { logger: false, abortOnError: false });
      }

      /** Exercises both registrations, including awaited shutdown and failed startup. */
      async function checkNest() {
        const key = Symbol('settings');
        class Settings {}
        common.Module({
          providers: [{ provide: key, useValue: config }],
          exports: [key],
        })(Settings);
        let factoryReady = false;
        const asyncRegistration = KitModule.forRootAsync({
          imports: [Settings],
          inject: [key],
          /** Resolve the injected configuration on the next event loop turn. */
          async useFactory(resolved) {
            assert.strictEqual(resolved, config);
            await delay();
            factoryReady = true;
            return resolved;
          },
        });

        for (const registration of [KitModule.forRoot(config), asyncRegistration]) {
          const events = [];
          const calls = [];
          Service.prototype.initDatabase = async () => {
            if (registration === asyncRegistration) assert.ok(factoryReady);
            await delay();
            events.push('init');
          };
          Service.prototype.destroy = async () => {
            await delay();
            events.push('close');
          };
          Service.prototype.call = async (name, args) => {
            calls.push([name, args]);
            return { rows: [], outBinds: {} };
          };
          const app = await start(registration);
          try {
            assert.deepEqual(events, ['init']);
            assert.strictEqual(app.get(Service), app.get(kit.DATABASE_SERVICE_TOKEN));
            const { methods } = app.get(Client);
            for (const [index, [, token]] of injections.entries()) {
              assert.equal(typeof methods[index], 'function');
              assert.strictEqual(methods[index], app.get(token));
            }
            await methods[0]('pkg.run', { id: 4 });
            assert.deepEqual(calls, [['pkg.run', { id: 4 }]]);
          } finally {
            await app.close();
          }
          assert.deepEqual(events, ['init', 'close']);
        }

        const failure = new Error('Database initialization failed');
        Service.prototype.initDatabase = async () => { throw failure; };
        await assert.rejects(start(KitModule.forRoot(config)), (error) => error === failure);
      }
    `;
    const esmNestSmoke = `
      import assert from 'node:assert/strict';
      import { setImmediate as delay } from 'node:timers/promises';
      import * as common from '@nestjs/common';
      import { NestFactory } from '@nestjs/core';
      import * as kit from 'typeorm-procedure-kit/nestjs';
      ${nestSmoke}
      await checkNest();
    `;
    const cjsNestSmoke = `
      const assert = require('node:assert/strict');
      const { setImmediate: delay } = require('node:timers/promises');
      const common = require('@nestjs/common');
      const { NestFactory } = require('@nestjs/core');
      const kit = require('typeorm-procedure-kit/nestjs');
      ${nestSmoke}
      // An unresolved promise alone cannot keep a CommonJS process alive.
      process.exitCode = 1;
      checkNest().then(() => { process.exitCode = 0; }, console.error);
    `;
    run('node', ['--input-type=module', '-e', esmNestSmoke], consumerRoot);
    run('node', ['-e', cjsNestSmoke], consumerRoot);
    console.log(
      'NestJS ESM and CJS passed forRoot, forRootAsync, DI, shutdown and failed startup.'
    );
  } else if (shouldImportNest()) {
    run(
      'node',
      [
        '--input-type=module',
        '-e',
        "await import('typeorm-procedure-kit/nestjs')",
      ],
      consumerRoot
    );
    run(
      'node',
      ['-e', "require('typeorm-procedure-kit/nestjs')"],
      consumerRoot
    );
  }

  if (shouldLoadPostgres()) {
    const postgresSmoke = `
      const dataSource = new DataSource({ type: 'postgres' });
      if (dataSource.driver.postgres instanceof Promise) {
        throw new Error('PostgresDriver received a Promise instead of pg');
      }
      if (typeof dataSource.driver.postgres?.Pool !== 'function') {
        throw new Error('PostgresDriver did not receive the pg module');
      }

      async function checkPostgresAdapter() {
        const kit = new TypeOrmProcedureKit({
          logger: { module: console },
          config: {
            type: 'postgres',
            master: {
              host: 'localhost',
              port: 5432,
              database: 'consumer_test',
              username: 'consumer',
              password: '',
            },
            poolSize: 1,
            parseInt8AsNumber: false,
          },
        });
        const initialize = DataSource.prototype.initialize;
        // The kit loads its adapter and installs result hooks before initializing the DataSource.
        // Stub that last step so the real adapter is constructed without opening a connection.
        DataSource.prototype.initialize = async function () {
          return this;
        };
        try {
          await kit.initDatabase();
          const { postgres, typeOverrides } = kit.dataSource.driver;
          const oid = postgres.types.builtins.VARCHAR;
          const parseDefault = postgres.types.getTypeParser(oid);
          assert.equal(typeOverrides.getTypeParser(oid)('invoice'), 'invoice');
          kit.setSerializer({
            serializerType: 'VARCHAR',
            strategy: ({ value }) => 'serialized:' + value,
          });
          assert.equal(typeOverrides.getTypeParser(oid)('invoice'), 'serialized:invoice');
          assert.equal(postgres.types.getTypeParser(oid), parseDefault);
          kit.deleteSerializer({ serializerType: 'VARCHAR' });
          assert.equal(typeOverrides.getTypeParser(oid)('invoice'), 'invoice');
        } finally {
          DataSource.prototype.initialize = initialize;
          await kit.destroy();
        }
      }
    `;
    const esmPostgresSmoke = `
      import assert from 'node:assert/strict';
      import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';
      import { DataSource } from 'typeorm-procedure-kit/typeorm';
      ${postgresSmoke}
      await checkPostgresAdapter();
    `;
    const cjsPostgresSmoke = `
      const assert = require('node:assert/strict');
      const { TypeOrmProcedureKit } = require('typeorm-procedure-kit');
      const { DataSource } = require('typeorm-procedure-kit/typeorm');
      ${postgresSmoke}
      checkPostgresAdapter().catch((error) => {
        console.error(error);
        process.exitCode = 1;
      });
    `;
    run('node', ['--input-type=module', '-e', esmPostgresSmoke], consumerRoot);
    run('node', ['-e', cjsPostgresSmoke], consumerRoot);

    const packageRoot = join(
      consumerRoot,
      'node_modules',
      'typeorm-procedure-kit'
    );
    const externalEsmEntry = join(tempRoot, 'external-postgres.mjs');
    const externalCjsEntry = join(tempRoot, 'external-postgres.cjs');
    await writeFile(
      externalEsmEntry,
      `const { DataSource } = await import(${JSON.stringify(
        join(packageRoot, 'dist/esm/typeorm/index.js')
      )});\nnew DataSource({ type: 'postgres' });\n`
    );
    await writeFile(
      externalCjsEntry,
      `const { DataSource } = require(${JSON.stringify(
        join(packageRoot, 'dist/cjs/typeorm/index.js')
      )});\nnew DataSource({ type: 'postgres' });\n`
    );
    run('node', [externalEsmEntry], tempRoot);
    run('node', [externalCjsEntry], tempRoot);
  }

  if (shouldLoadOracle()) {
    const esmOracleSmoke = `
      const { DataSource } = await import('typeorm-procedure-kit/typeorm');
      const dataSource = new DataSource({ type: 'oracle' });
      if (dataSource.driver.oracle instanceof Promise) {
        throw new Error('OracleDriver received a Promise instead of oracledb');
      }
      if (typeof dataSource.driver.oracle?.createPool !== 'function') {
        throw new Error('OracleDriver did not receive the oracledb module');
      }
    `;
    const cjsOracleSmoke = `
      const { DataSource } = require('typeorm-procedure-kit/typeorm');
      const dataSource = new DataSource({ type: 'oracle' });
      if (dataSource.driver.oracle instanceof Promise) {
        throw new Error('OracleDriver received a Promise instead of oracledb');
      }
      if (typeof dataSource.driver.oracle?.createPool !== 'function') {
        throw new Error('OracleDriver did not receive the oracledb module');
      }
    `;
    run('node', ['--input-type=module', '-e', esmOracleSmoke], consumerRoot);
    run('node', ['-e', cjsOracleSmoke], consumerRoot);
  }

  const nestTypes = `
declare const config: IModuleConfig;
nest.TypeOrmProcedureKitNestModule.forRoot(config);
nest.TypeOrmProcedureKitNestModule.forRootAsync({
  inject: ['cfg'],
  useFactory: async (resolved: IModuleConfig) => resolved,
});

class Client {
  /** Receives the procedure method from Nest. */
  constructor(@nest.InjectCallProcedure() readonly call: nest.TCallProcedure) {}
}
void Client;
`;
  await writeFile(
    join(consumerRoot, 'consumer.ts'),
    `import type {
  IModuleConfig,
  IProcedureResult,
  TSerializerInput,
} from 'typeorm-procedure-kit';
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';
import type { DataSource } from 'typeorm-procedure-kit/typeorm';

type ProcedureRow = { id: number };
type ProcedurePayload = { value: number };
type ProcedureOut = {
  outCursor: Array<ProcedureRow>;
  status: number;
};

export function callProcedure(
  kit: TypeOrmProcedureKit
): Promise<IProcedureResult<ProcedureRow, ProcedureOut>> {
  return kit.call<ProcedureRow, ProcedurePayload, ProcedureOut>(
    'pkg.run',
    { value: 1 }
  );
}

export function serializeDate(input: TSerializerInput<'DATE'>): string {
  return [
    input.serializerType,
    input.value instanceof Date ? input.value.toISOString() : input.value,
    input.context?.source ?? 'unknown',
  ].join(':');
}

export type ConsumerConfig = IModuleConfig;
export type ConsumerDataSource = DataSource;
export type { TEntityTargets } from 'typeorm-procedure-kit/typeorm-extend';
${
  shouldImportNest()
    ? `import * as nest from 'typeorm-procedure-kit/nestjs';
export type { TCallProcedure } from 'typeorm-procedure-kit/nestjs';
${nestTypes}`
    : ''
}
`
  );
  await writeFile(
    join(consumerRoot, 'consumer.cts'),
    `import kitPackage = require('typeorm-procedure-kit');
import typeormPackage = require('typeorm-procedure-kit/typeorm');
import typeormExtendPackage = require('typeorm-procedure-kit/typeorm-extend');

const acceptDeclarationTypes = (
  _config: kitPackage.IModuleConfig,
  _result: kitPackage.IProcedureResult<unknown>,
  _dataSource: typeormPackage.DataSource
): void => {};

void [
  kitPackage.TypeOrmProcedureKit,
  typeormPackage.DataSource,
  typeormExtendPackage.ExtendEntity,
  acceptDeclarationTypes,
];
`
  );
  if (shouldImportNest()) {
    await writeFile(
      join(consumerRoot, 'nest-consumer.cts'),
      `import type { IModuleConfig } from 'typeorm-procedure-kit';
import nest = require('typeorm-procedure-kit/nestjs');
${nestTypes}`
    );
  }
  // Both packages provide a tsc binary. Invoke each explicitly, independent of npm link order.
  const compilers = new Map([
    [join(consumerRoot, 'node_modules/typescript/bin/tsc'), ts7],
    [join(consumerRoot, 'node_modules/typescript6/bin/tsc'), ts6],
  ]);
  for (const [compiler, version] of compilers) {
    assert.equal(
      run(process.execPath, [compiler, '--version'], consumerRoot).trim(),
      `Version ${version}`
    );
  }
  for (const moduleMode of ['Node16', 'NodeNext']) {
    const include = ['consumer.ts', 'consumer.cts'];
    // Node16 cannot model require(esm) for Nest 12. Keep all other CJS checks.
    if (shouldImportNest() && !(isNest12 && moduleMode === 'Node16')) {
      include.push('nest-consumer.cts');
    }
    const compilerOptions = {
      target: 'ES2022',
      strict: true,
      noEmit: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
      skipLibCheck: false,
      types: ['node'],
      verbatimModuleSyntax: true,
      experimentalDecorators: shouldImportNest(),
      module: moduleMode,
      moduleResolution: moduleMode,
    };
    await writeFile(
      join(consumerRoot, 'tsconfig.json'),
      JSON.stringify({ compilerOptions, include }, null, 2)
    );
    for (const [compiler, version] of compilers) {
      run(
        process.execPath,
        [compiler, '-p', 'tsconfig.json', '--pretty', 'false'],
        consumerRoot
      );
      console.log(
        `Strict TypeScript ${version} ${moduleMode} passed for ${include.join(', ')}`
      );
    }
  }

  console.log(
    `Package consumer smoke passed for ${filename} (${scenario}): ESM, CJS, peer isolation and tarball hygiene.`
  );
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
