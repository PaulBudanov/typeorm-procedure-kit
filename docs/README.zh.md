# typeorm-procedure-kit

在 Node.js 和 TypeScript 中按名称调用 Oracle PL/SQL 包和 PostgreSQL 模式中的存储过程。工具包在启动时读取已配置过程的参数元数据。可以按名称或位置传参，返回的 REF CURSOR 行和 `OUT` 值使用普通对象表示。

工具包还可以在事务中执行参数化 SQL、监听数据库变更，并提供 NestJS 模块和兼容 TypeORM 的内置 ORM。该 ORM 支持 Oracle 和 PostgreSQL。

<p align="center">
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="npm 版本" src="https://img.shields.io/npm/v/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="npm 每月下载量" src="https://img.shields.io/npm/dm/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="包含 TypeScript 类型" src="https://img.shields.io/npm/types/typeorm-procedure-kit?color=3178c6&logo=typescript"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Node.js 版本" src="https://img.shields.io/node/v/typeorm-procedure-kit?color=339933&logo=node.js"></a>
  <a href="../LICENSE.md"><img alt="许可证" src="https://img.shields.io/npm/l/typeorm-procedure-kit?color=0ea5e9"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="CI 工作流" src="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="使用 CodeQL 和 npm audit 进行安全检查" src="https://img.shields.io/badge/security-CodeQL%20%2B%20npm%20audit-2563eb?logo=github"></a>
  <a href="https://socket.dev/npm/package/typeorm-procedure-kit"><img alt="Socket 软件包评分" src="https://socket.dev/api/badge/npm/package/typeorm-procedure-kit"></a>
  <a href="#支持的版本"><img alt="Oracle and PostgreSQL" src="https://img.shields.io/badge/databases-Oracle%20%7C%20PostgreSQL-336791"></a>
  <a href="#nestjs-集成"><img alt="NestJS 10、11 和 12" src="https://img.shields.io/badge/NestJS-10%20%7C%2011%20%7C%2012-e0234e?logo=nestjs"></a>
</p>

## 翻译

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md)

## 目录

- [主要功能](#主要功能)
- [支持的版本](#支持的版本)和[安装](#安装)
- [快速开始](#快速开始)中的 [PostgreSQL](#postgresql-快速开始)与 [Oracle](#oracle-快速开始)示例
- [升级到 v4](#升级到-v4)
- [配置结构](#配置结构)和[支持的数据库](#支持的数据库)
- [存储过程](#存储过程)和[原生 SQL 事务](#原生-sql-事务)
- [通知](#通知)和[序列化器](#序列化器)
- [NestJS 集成](#nestjs-集成)和[内置 TypeORM 兼容 API](#内置-typeorm-兼容-api)
- [常见问题](#常见问题)和[常见错误](#常见错误)

## 主要功能

- **按名称调用存储过程。** `db.call('billing.find_invoices', { customer_id: 42 })` 根据数据库元数据绑定过程参数。
- **读取游标结果行和 `OUT` 值。** Oracle `SYS_REFCURSOR` 和 PostgreSQL `refcursor` 参数返回结果行。每个游标及其他 `OUT`、`IN OUT` 值分别保存在 `outBinds` 中。
- **绑定结构化值。** 可以用普通对象为 Oracle 包规范中声明的 PL/SQL `RECORD` 参数和 PostgreSQL 命名复合类型传值。
- **执行参数化 SQL。** 两种数据库的 `db.callSqlTransaction()` 都支持命名占位符，并沿用过程调用的事务和错误处理方式。
- **监听数据库变更。** PostgreSQL `LISTEN/NOTIFY` 和 Oracle Thick 模式下的持续查询通知（CQN）使用专用连接，并提供健康检查和恢复机制。通知也可用于刷新过程元数据。
- **使用 NestJS 和内置 ORM。** 本包包含 NestJS 模块、基于 TypeORM 0.3.28 的分支，以及用于区分数据库实体的扩展装饰器。发布包附带 ESM、CommonJS 和 TypeScript 声明。npm 发布已配置来源证明。[TypeORM 分支维护说明](TYPEORM_FORK.md)

## 适用场景

当 Node.js 或 NestJS 服务需要调用已有的 Oracle 或 PostgreSQL 存储过程时，可以使用同一套 API 传参、读取游标结果及转换输出键名。如果服务部署在两种数据库上，可以为各数据库定义各自的实体变体，同时沿用同一套 API。

## 适用范围与限制

- 内置 ORM 支持 Oracle 和 PostgreSQL。`call()` 读取当前 Oracle 模式内 PL/SQL 包中的过程，以及已配置 PostgreSQL 模式中的过程。调用数据库函数请使用[原生 SQL](#原生-sql-事务)。
- 每次调用 `call()` 或 `callSqlTransaction()` 都使用一个独立事务。需要将多条语句放在同一事务中时，请使用内置 DataSource 的事务 API。
- 请自行声明结果行、输入和输出的 TypeScript 类型。工具包在启动时读取数据库元数据。
- 支持的结构化参数和 Oracle Thick 模式要求分别见[存储过程](#存储过程)和 [Oracle CQN](#oracle-持续查询通知)。
- 内置 ORM 提供运行时模式管理和迁移 API。CLI 和上游兼容性见[分支维护说明](TYPEORM_FORK.md)。

## 方案对比

| 任务         | 直接使用 `oracledb` 或 `pg`                                                          | 上游 TypeORM                       | `typeorm-procedure-kit`                                                          |
| ------------ | ------------------------------------------------------------------------------------ | ---------------------------------- | -------------------------------------------------------------------------------- |
| 调用过程     | 编写 PL/SQL 块或 `CALL` 语句并提供绑定参数                                           | 通过 `DataSource.query()` 执行语句 | 向 `db.call()` 传入过程名称和参数                                                |
| 读取游标结果 | Oracle 返回需要读取和关闭的结果集。PostgreSQL 在同一事务中对命名 portal 执行 `FETCH` | 使用底层数据库的游标 API           | 从 `result.rows` 读取合并后的结果行，从 `result.outBinds` 分别读取每个游标的结果 |
| ORM          | 使用驱动提供的数据库 API                                                             | TypeORM 自身的运行时及 CLI         | 内置基于 TypeORM 0.3 的运行时，包含 Oracle 与 PostgreSQL 适配器                  |

## 支持的版本

| 组件                      | 要求                                                                                                                  | 仓库验证                                         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Node.js                   | `>=20`                                                                                                                | CI 矩阵包含 20、22 和 24                         |
| PostgreSQL 驱动 `pg`      | `^8.5.1`                                                                                                              | PostgreSQL 集成测试使用锁文件中的 8.x            |
| Oracle 驱动 `oracledb`    | `^6.0.0 \|\| ^7.0.0`                                                                                                  | Oracle 集成测试使用 7.x，覆盖 Thin 和 Thick 模式 |
| `@nestjs/common`（可选）  | `^10.4.16 \|\| ^11.0.16 \|\| ^12.0.1`                                                                                 | 安装测试覆盖 NestJS 10、11 和 12                |
| `pg-query-stream`（可选） | `^4.12.0`                                                                                                             | PostgreSQL 流式 API                              |
| PostgreSQL                | 11 引入存储过程，14 引入纯 `OUT` 参数                                                                                 | 使用 PostgreSQL 16 进行集成测试                  |
| Oracle Database           | PL/SQL `RECORD` 参数需要 12.1 或更高版本。客户端发起的 CQN 需要 Oracle Database 与 Oracle Client 均为 19.4 或更高版本 | 使用 Oracle Database Free 23.26 进行集成测试     |

本包使用 TypeScript 7 构建，发布包中的类型声明通过 TypeScript 6 和 7 的检查。
发布的 ESM 和 CommonJS 构建以 ES2022 为目标。使用实体装饰器时，请在 TypeScript 中启用装饰器。应用使用 NestJS 时，请安装 `@nestjs/core`。

## 安装

安装工具包及对应数据库的驱动。

PostgreSQL

```bash
npm install typeorm-procedure-kit pg
```

Oracle

```bash
npm install typeorm-procedure-kit oracledb@7
```

使用 PostgreSQL 流式 API（如 `SelectQueryBuilder.stream()` 或 `QueryRunner.stream()`）时，请安装 `pg-query-stream`。

```bash
npm install pg-query-stream
```

## 快速开始

以应用连接数据库所用的用户执行对应数据库的 SQL。示例为客户 42 创建并读取发票。请在新建的开发模式中运行，并将连接配置换成你的数据库设置。

### PostgreSQL 快速开始

```sql
CREATE SCHEMA billing;

CREATE TABLE billing.invoices (
  invoice_id integer PRIMARY KEY,
  customer_id integer NOT NULL,
  status text NOT NULL
);

INSERT INTO billing.invoices VALUES (1, 42, 'paid');

CREATE PROCEDURE billing.find_invoices(
  IN p_customer_id integer,
  INOUT p_invoices refcursor
)
LANGUAGE plpgsql
AS $$
BEGIN
  OPEN p_invoices FOR
    SELECT invoice_id, status FROM billing.invoices
    WHERE customer_id = p_customer_id;
END;
$$;
```

工具包会为省略的 `INOUT refcursor` 参数生成 portal 名称，并在同一事务中读取结果行、关闭 portal。

```ts
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';

const db = new TypeOrmProcedureKit({
  logger: { module: console },
  config: {
    type: 'postgres',
    parseInt8AsNumber: false,
    master: {
      host: 'localhost',
      port: 5432,
      username: 'app',
      password: process.env.POSTGRES_PASSWORD ?? '',
      database: 'app_db',
    },
    poolSize: 2,
    packagesSettings: {
      packages: ['billing'],
      procedureObjectList: { findInvoices: 'billing.find_invoices' },
    },
  },
});

type InvoiceRow = { invoiceId: number; status: string };
type InvoiceResult = { pInvoices: Array<InvoiceRow> };

try {
  await db.initDatabase();
  const result = await db.call<
    InvoiceRow,
    { customer_id: number },
    InvoiceResult
  >('billing.find_invoices', { customer_id: 42 });

  console.log(result.rows); // [{ invoiceId: 1, status: 'paid' }]
  console.log(result.outBinds.pInvoices); // [{ invoiceId: 1, status: 'paid' }]
} finally {
  await db.destroy();
}
```

### Oracle 快速开始

请使用 SQL\*Plus、SQLcl 或其他支持以 `/` 分隔 PL/SQL 语句的客户端执行下面的包定义。

```sql
CREATE TABLE invoices (
  invoice_id NUMBER(10) PRIMARY KEY,
  customer_id NUMBER(10) NOT NULL,
  status VARCHAR2(20) NOT NULL
);

INSERT INTO invoices VALUES (1, 42, 'paid');
COMMIT;

CREATE OR REPLACE PACKAGE billing AS
  PROCEDURE find_invoices(
    p_customer_id IN NUMBER,
    p_invoices OUT SYS_REFCURSOR,
    p_invoice_count OUT NUMBER
  );
END billing;
/

CREATE OR REPLACE PACKAGE BODY billing AS
  PROCEDURE find_invoices(
    p_customer_id IN NUMBER,
    p_invoices OUT SYS_REFCURSOR,
    p_invoice_count OUT NUMBER
  ) IS
  BEGIN
    OPEN p_invoices FOR
      SELECT invoice_id, status FROM invoices
      WHERE customer_id = p_customer_id;
    SELECT COUNT(*) INTO p_invoice_count FROM invoices
      WHERE customer_id = p_customer_id;
  END find_invoices;
END billing;
/
```

`master.database` 表示 Oracle 服务名。工具包根据包元数据绑定 `OUT SYS_REFCURSOR` 和标量 `OUT` 参数。

```ts
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';

const db = new TypeOrmProcedureKit({
  logger: { module: console },
  config: {
    type: 'oracle',
    master: {
      host: 'localhost',
      port: 1521,
      username: 'app',
      password: process.env.ORACLE_PASSWORD ?? '',
      database: 'FREEPDB1',
    },
    poolSize: 2,
    packagesSettings: {
      packages: ['billing'],
      procedureObjectList: { findInvoices: 'billing.find_invoices' },
    },
  },
});

type InvoiceRow = { invoiceId: number; status: string };
type InvoiceResult = { pInvoices: Array<InvoiceRow>; pInvoiceCount: number };

try {
  await db.initDatabase();
  const result = await db.call<
    InvoiceRow,
    { customer_id: number },
    InvoiceResult
  >('billing.find_invoices', { customer_id: 42 });

  console.log(result.rows); // [{ invoiceId: 1, status: 'paid' }]
  console.log(result.outBinds.pInvoices); // [{ invoiceId: 1, status: 'paid' }]
  console.log(result.outBinds.pInvoiceCount); // 1
} finally {
  await db.destroy();
}
```

## 导入入口

```ts
import { TypeOrmProcedureKit } from 'typeorm-procedure-kit';
import type { IModuleConfig } from 'typeorm-procedure-kit';

import { TypeOrmProcedureKitNestModule } from 'typeorm-procedure-kit/nestjs';

import { Entity, Column, PrimaryColumn } from 'typeorm-procedure-kit/typeorm';

import {
  AbstractTypeormRepository,
  ExtendColumn,
  ExtendEntity,
  ExtendPrimaryColumn,
  ExtendPrimaryGeneratedColumn,
} from 'typeorm-procedure-kit/typeorm-extend';
```

| 导入路径                               | 用途                                                  |
| -------------------------------------- | ----------------------------------------------------- |
| `typeorm-procedure-kit`                | `TypeOrmProcedureKit`、公共类型、常量和工具函数       |
| `typeorm-procedure-kit/nestjs`         | NestJS 模块、服务和方法注入装饰器                     |
| `typeorm-procedure-kit/typeorm`        | 内置 TypeORM 兼容装饰器、DataSource、仓储和查询构建器 |
| `typeorm-procedure-kit/typeorm-extend` | 实体元数据扩展装饰器及各数据库专用的仓储辅助类        |

本包管理的实体应从 `typeorm-procedure-kit/typeorm` 导入 TypeORM API。该入口提供本包在内部使用的 TypeORM 兼容 API。

## 从 TypeORM 迁移

先替换导入路径。

```ts
// before
import { Entity, Column } from 'typeorm';

// after
import { Entity, Column } from 'typeorm-procedure-kit/typeorm';
```

之后可逐步采用存储过程、仓储辅助工具、多数据库实体继承、通知、序列化器和数据库专用仓储。

本包保留 TypeORM 兼容的开发方式，并为 Oracle 和 PostgreSQL 提供专用功能及更严格的类型。

## 升级到 v4

升级前请阅读 [v4 迁移指南](MIGRATION_V4.md)。

- 输出列名冲突时，`call()` 和 `callSqlTransaction()` 返回的 Promise 会拒绝。直接使用 DataSource 或 ORM 查询时会记录警告并返回结果。Oracle 的此项检查需要 node-oracledb 6.9.0 或更高版本。
- 同一过程参数同时使用两个别名（例如 `amount` 和 `p_amount`）会报错。绑定前，请将 DTO 的 getter 值复制到对象自身的属性。原生 SQL 的占位符按不区分大小写的方式查找键，每个占位符都需要对象自己的键，显式传入的 `undefined` 绑定为 SQL `NULL`。
- 返回 Promise 的工具包方法均通过拒绝 Promise 报告错误，包括因生命周期状态禁止调用的情况。
- Oracle 序列化器也适用于受支持的标量 `OUT` 和 `IN OUT` 参数。`CHAR` 和 `VARCHAR` 序列化器也会处理查询返回的 `NCHAR` 和 `NVARCHAR2` 列。`BINARY` 覆盖 `RAW` 与 `BLOB`。工具包在每次执行时设置对象行格式，并保留全局 `oracledb.outFormat`。
- Oracle CQN 需要 Thick 模式。Thin 模式下配置[动态元数据刷新](#动态刷新过程元数据)时，工具包启动时不创建订阅。
- 根入口使用显式导出。请将 PostgreSQL 通知类型更新为 `INotifyPackageCallbackPostgres` 和 `IPostgresNotifyRestoreSettings`。包装错误时使用 `ServerError.ensure()`。旧别名 `ServerError.ENSURE_SERVER_ERROR()` 已弃用，在 v4 中仍可使用。已移除的导出见迁移指南。

从 v2 升级时，请先参阅 [v3 迁移指南](MIGRATION_V3.md)。

## API 一览

| 任务                             | API                                                                        |
| -------------------------------- | -------------------------------------------------------------------------- |
| 初始化数据库访问                 | `new TypeOrmProcedureKit(settings)`、`initDatabase()`                      |
| 调用存储过程                     | `db.call<T>(name, params, options?)`                                       |
| 在事务中执行原生 SQL             | `db.callSqlTransaction<T>(sql, params?, options?)`                         |
| 订阅通知                         | `db.makeNotify<T>(options, oracleOptions?)`                                |
| 取消订阅                         | `db.unlistenNotify(channel)`                                               |
| 管理序列化器                     | `db.setSerializer()`、`db.deleteSerializer()`、`db.deleteAllSerializers()` |
| 访问 DataSource 或 EntityManager | `db.dataSource`、`db.getEntityManager()`                                   |
| 正常关闭                         | `db.destroy()`、`db.registerShutdownHandlers()`                            |

## 配置结构

使用 `IModuleConfig` 对象配置工具包。

```ts
import type { IModuleConfig, ILoggerModule } from 'typeorm-procedure-kit';

const logger: ILoggerModule = {
  error: (message, ...optionalParams) =>
    console.error(message, ...optionalParams),
  log: (message, ...optionalParams) => console.log(message, ...optionalParams),
  warn: (message, ...optionalParams) =>
    console.warn(message, ...optionalParams),
};

const settings: IModuleConfig = {
  logger: {
    module: logger,
    typeormLogLevels: ['query', 'error', 'warn', 'migration'],
  },
  isRegisterShutdownHandlers: true,
  config: {
    type: 'postgres',
    parseInt8AsNumber: true,
    master: {
      host: 'localhost',
      port: 5432,
      username: 'app',
      password: 'secret',
      database: 'app_db',
    },
    poolSize: 10,
    appName: 'procedure-service',
    sessionTimeZone: 'UTC',
    maxQueryExecutionTime: 30_000,
    outKeyTransformCase: 'camelCase',
    isNeedRegisterDefaultSerializers: true,
    packagesSettings: {
      packages: ['billing'],
      procedureObjectList: {
        createInvoice: 'billing.create_invoice',
        findInvoices: 'billing.find_invoices',
      },
      isNeedDynamicallyUpdatePackagesInfo: true,
      listenEventName: 'package_changed',
    },
  },
  entity: {
    isNeedEntitySync: false,
    entityPath: ['dist/entities/*.js'],
  },
  migration: {
    isNeedMigrationStart: false,
    migrationPath: ['dist/migrations/*.js'],
  },
};
```

通用选项如下。

- `master` 指定主库的连接凭据。
- `slaves` 指定用于 TypeORM 复制模式的可选只读副本。
- `poolSize` 指定连接池大小。
- `appName` 指定传递给已支持驱动的应用名称。
- `sessionTimeZone` 指定经过验证的数据库会话时区，如 `UTC`、`Europe/Moscow` 或 `+03:00`，默认值为 `UTC`。PostgreSQL 将该值写入连接池中每条连接的启动参数。Oracle 在新建物理连接时通过连接池的会话回调设置。应用 SQL 未更改时区时，复用连接会保留该设置。
- `maxQueryExecutionTime` 是传递给底层 DataSource 的慢查询阈值。超出阈值的查询会被记录，仍然可以继续执行。
- `logger.typeormLogLevels` 指定通过 `logger.module` 输出的 TypeORM 日志级别。可用值为 `query`、`error`、`schema`、`info`、`warn`、`migration` 或 `all`。
- `logger.bindingLogMode` 控制绑定参数在日志中的显示方式。默认的 `metadata-only` 隐藏所有值。`redact-by-name` 兼容模式会显示未被敏感名称规则识别的值。显式选择 `unsafe-values` 可能暴露凭据和个人数据。
- `queryTimeoutMs` 指定以毫秒计的可选查询超时，必须是正整数。PostgreSQL 将它作为 `statement_timeout` 传给 `pg` 连接池，限制每条语句的执行时间。Oracle 将它设为每条已获取物理连接的 `oracledb` `connection.callTimeout`，限制每次数据库往返。配置阶段会拒绝无效值、小数和超出有效范围的值。
- `resourceLimits` 用于限制结果读取和通知处理。默认值为 `maxProcedureRows: 100000`、`maxProcedureBytes: 67108864`（64 MiB）、`maxMetadataRows: 10000`、`maxLobBytes: 16777216`（16 MiB）、`maxNotificationQueue: 1000`，以及 `maxNotificationRows: 10000`，即每个 Oracle CQN 事件最多包含 10000 个不同的 ROWID。`maxProcedureBytes` 按逻辑数据量进行近似计算。堆内存、网络传输大小和驱动实际分配的内存可能与它不同。省略某项或将其设为 `undefined` 会使用默认值。其余显式值必须是正的安全整数。
  在 Oracle 中，`maxLobBytes` 限制工具包读取的标量 `CLOB` 和 `BLOB` 输出参数，其中 `CLOB` 按 UTF-8 字节计数。SQL 查询和 REF CURSOR 结果行中的 LOB 列在工具包收到数据前已由驱动完整读取，因此不受这个单一 LOB 上限约束。
- `outKeyTransformCase` 可设为 `camelCase`、`lowerCase` 或 `snakeCase`，默认为 `camelCase`。
- `isNeedRegisterDefaultSerializers` 用于启用默认日期和时间序列化器，默认为 `false`。
- `entity` 控制实体发现和可选的模式同步。
- `migration` 控制迁移发现和是否在启动时执行。
- `isRegisterShutdownHandlers` 为独立进程注册信号处理程序。第一次收到信号后，工具包移除信号处理程序，等待 `destroy()` 完成，再次发送原信号，保留进程的标准信号退出行为。

PostgreSQL 选项如下。

- `parseInt8AsNumber` 是 PostgreSQL 配置类型的必填项，以 `parseInt8` 传给内置驱动。设为 `true` 时，`node-postgres` 将 `int8` 解析为 JavaScript 数字。大于 `Number.MAX_SAFE_INTEGER` 的值可能丢失精度。默认驱动解析结果为字符串。
- `packagesSettings.listenEventName` 用于替换元数据刷新默认监听的 `db_object_event` 通道。

Oracle 选项如下。

- `libraryPath` 是可选的 Oracle Client 库目录。设置后会启用 node-oracledb Thick 模式。也可以在 `initDatabase()` 前调用 `oracledb.initOracleClient()`，以便复用已启用的 Thick 模式。在 Linux 上，配置系统库搜索路径，然后调用不带 `libDir` 的 `initOracleClient()`。[node-oracledb 初始化文档](https://node-oracledb.readthedocs.io/en/v6.7.2/user_guide/initialization.html)
- `clientInitiated`、旧版的 `cqnPort` 等 Oracle CQN 选项通过 `makeNotify()` 的第二个参数传入。

`packagesSettings.packages` 应使用实际数据库包或模式的小写名称。`procedureObjectList` 的值必须是实际过程名，例如 `billing.find_invoices`。其键仅用于标记配置项，调用时仍使用实际过程名。

`call()` 接受 `package.procedure` 或 `schema.procedure`。仅配置一个包或模式时，可省略前缀，直接使用 `procedure`。

## 内置大小写策略

`outKeyTransformCase` 为原生结果键和内置 TypeORM 兼容的列命名提供统一的大小写策略。

| 配置值      | 数据库键示例                    | 输出键    |
| ----------- | ------------------------------- | --------- |
| `camelCase` | `USER_ID`、`user_id`、`user id` | `userId`  |
| `snakeCase` | `USER_ID`、`userId`、`User Id`  | `user_id` |
| `lowerCase` | `USER_ID`、`User_Id`            | `user_id` |

## 支持的数据库

| 数据库     | 适配器支持                                   |
| ---------- | -------------------------------------------- |
| PostgreSQL | 过程元数据、原生 SQL、LISTEN/NOTIFY、ORM API |
| Oracle     | 包元数据、原生 SQL、CQN、ORM API             |

## 存储过程

```ts
const result = await db.call<InvoiceRow>('billing.find_invoices', {
  customer_id: 42,
});

console.log(result.rows);
console.log(result.outBinds);
```

`initDatabase()` 从已配置的包或模式中加载过程元数据。数据库用户必须有权读取这些元数据。使用 `call()` 前需要配置 `config.packagesSettings`。

### 绑定过程参数

过程入参可用对象、数组、`null` 或 `undefined` 表示。运行时会拒绝字符串、数字等标量。对象键使用数据库参数名的小写形式，可以省略开头的 `p_`。例如，`p_customer_id` 可用 `customer_id` 或 `p_customer_id` 传值。大小写转换策略只影响输出键。未知的输入键会被忽略，因此使用 `customerId` 时，`p_customer_id` 未获得传入值，最终绑定为 SQL `NULL`。

命名参数只从对象自己的属性读取。同一参数同时使用两个别名会报错。`null` 表示已提供参数，并绑定为 SQL `NULL`。`undefined` 视为未提供参数。工具包会拒绝与参数匹配的继承 getter、类方法或原型属性。请显式复制 getter 值，如 `{ ...dto, amount: dto.amount }`。`Object.prototype` 的成员（如 `toString`）和类自带的 `constructor` 属性会被忽略。

数组按位置绑定。缺失的元素、`null` 或 `undefined` 绑定为 SQL `NULL`。如需使用 `Map` 中的命名值，先用 `Object.fromEntries(map)` 转成对象。如需将 `Set` 的值按位置绑定，先用 `Array.from(set)` 转成数组。工具包会拒绝直接传入这两种集合。

### 绑定结构化参数

命名结构化参数使用普通对象。Oracle 包规范中的 PL/SQL `RECORD` 参数和 PostgreSQL 命名复合类型或表行类型参数支持 `IN`、`OUT` 和 `INOUT`。缺少的已声明字段绑定为 SQL `NULL`。未知或冲突的字段名会报错。结构化输出以普通对象保存在 `outBinds` 中，字段名由 `outKeyTransformCase` 转换。

绑定 Oracle PL/SQL `RECORD` 需 Oracle Database 12.1 或更高版本。Thick 模式还要求 Oracle Client 12.1 或更高版本，并须满足所安装驱动的版本要求。node-oracledb 7 需要 Oracle Client 19c 或更高版本。Oracle 支持标量 `NUMBER` 及其数值子类型、`BOOLEAN`、`CHAR`、`NCHAR`、`VARCHAR2`、`NVARCHAR2`、`RAW`、`DATE`、`TIMESTAMP` 及其时区变体、`CLOB` 和 `BLOB`。加载 Oracle PL/SQL `RECORD` 元数据时，工具包会拒绝 `CLOB` 和 `BLOB` 等 LOB 字段。

嵌套结构化值与结构化数组均不受支持。Oracle 不支持索引表、VARRAY、嵌套表等集合，也不支持对象类型、匿名或局部记录及 `%ROWTYPE`。标量绑定不支持 `NCLOB`、`BFILE`、`LONG`、`ROWID`、`JSON`、`VECTOR`、`XMLTYPE`、时间间隔等类型。PostgreSQL 不支持动态 PL/pgSQL `RECORD` 和匿名 `ROW(...)`。受支持的标量数组会以原生数组形式传给 PostgreSQL 驱动。

### 读取游标结果行和输出参数

`call()` 成功时返回 `IProcedureResult`。

```ts
interface IProcedureResult<TRow, TOut extends Record<string, unknown>> {
  rows: Array<TRow>;
  outBinds: TOut;
}
```

`rows` 按过程元数据中的顺序合并各 REF CURSOR 的结果行。`outBinds` 保存每个游标和标量 `OUT` 或 `INOUT` 值，并按 `outKeyTransformCase` 转换键名。仅返回标量的过程会得到空的 `rows` 数组。`callSqlTransaction()` 仍直接返回结果行数组。

如果 PostgreSQL `refcursor` 的 `IN` 或 `INOUT` 参数未提供 portal 名称，工具包会自动生成。PostgreSQL 要求纯 `OUT refcursor` 以 `NULL` 传入，因此存储过程必须显式命名并打开该 portal。工具包会拒绝匹配 `<unnamed portal ...>` 的所有服务器结果，包括 `<unnamed portal 1>`。可用的 portal 名称最多 63 个 UTF-8 字节，执行 `FETCH` 和 `CLOSE` 前会安全地为名称添加引号。每批最多读取 1000 行，以便逐批检查行数和字节数上限。

Oracle `NUMBER` 及其 SQL 数值子类型（如 `INTEGER`、`DECIMAL`、`NUMERIC`、`FLOAT`、`REAL` 和 `DOUBLE PRECISION`）在标量输出、`RECORD` 字段和 REF CURSOR 行中以 JavaScript 数字返回。要精确保留超出 JavaScript 数字精度的位数，请用 `TO_CHAR` 将结果转成字符串。如果驱动支持 BigInt 绑定，可用 `bigint` 精确传入整数。

Oracle 为定长 `CHAR` 和 `NCHAR` 标量输出补齐的空格会保留。使用 Thin 模式时，标量 `NCHAR` 的 `OUT` 和 `IN OUT` 绑定的 `maxSize` 上限为 8191。

## 原生 SQL 事务

```ts
await db.callSqlTransaction<{ total: number }>(
  'SELECT COUNT(*) AS total FROM invoices WHERE customer_id = :CUSTOMER_ID',
  { CUSTOMER_ID: 42 },
  { mode: 'master' }
);
```

`:userId`、`:USER_ID` 等占位符会在 `params` 的自有键中匹配，忽略字母大小写。键缺失或来自继承时，会在执行 SQL 之前报错。显式传入 `null` 或 `undefined` 均绑定为 SQL `NULL`。多个大小写不同的键匹配同一占位符时，如果其中有多个值不为 `undefined`，则视为冲突。SQL 中没有使用的键会被忽略。

PostgreSQL 将命名占位符改写为位置参数，并为每次出现的占位符分配一个位置。重复名称绑定相同的值。Oracle 使用驱动提供的命名绑定。字符串字面量、带引号的标识符和注释中的占位符形式会被忽略。数组切片的边界是列时，请在冒号后加空格，如 `tags[1: n]`。Oracle JSON 分隔符也应如此书写，如 `JSON_OBJECT('id' : id)`。工具包拒绝 `:...ids` 等展开语法。在 PostgreSQL 中，可用 `WHERE id = ANY(:ids)` 将整个数组绑定为一个值。

执行选项如下。

- `mode` 指定 `master` 或 `slave`，默认为 `master`。
- `optionsCommands` 指定主查询前在同一事务中执行的受限设置命令。每项必须是一条允许的命令，且不能包含注释或语句分隔符。PostgreSQL 支持 `SET LOCAL ROLE`、`SET LOCAL search_path`、`SET LOCAL TIME ZONE`、带命名空间的 `SET LOCAL app.*` 和受支持的 `SET TRANSACTION` 形式。Oracle 只接受受支持的 `NLS_*` 格式设置，工具包会记录原设置，并在连接返回池之前将其恢复。恢复失败时会丢弃该物理连接。Oracle 会话时区通过 `sessionTimeZone` 配置。
- `queryId` 是用于日志和包装后数据库错误的自定义标识。
- `errorEnvelopeKeys` 用于自定义错误信封的键或为本次调用禁用检测。详见[数据库错误信封](#数据库错误信封)。

## 通知

恢复延迟以整数毫秒计。`retryDelayMs` 可取 `0..2_147_483_647`，`retryAfterMaxDelayMs` 可取 `100..2_147_483_647`。值无效时，注册订阅会抛出 `RangeError`。`retryAfterMaxDelayMs` 的最小值确保重置重试计数后，两轮重试之间有一定间隔。

### PostgreSQL LISTEN/NOTIFY

```ts
const channel = await db.makeNotify<{ invoiceId: number }>({
  sql: 'LISTEN invoice_changed',
  notifyCallback: (payload) => {
    console.log(payload);
  },
});

await db.unlistenNotify(channel);
```

PostgreSQL 适配器会尝试把通知负载解析为 JSON。解析失败时将原字符串传给回调，空负载则以 `{}` 传入。监听器使用专用连接，定期检查连接状态，并在连接丢失后尝试恢复。同一个通道的恢复尝试不会并行执行。合法且不带引号的通道名会转换为小写，带引号的名称会保留原有大小写。形似错误信封的负载仍作为普通数据传给回调。

### Oracle 持续查询通知

使用 node-oracledb 6 或 7 时，CQN 需要 Thick 模式及 `CHANGE NOTIFICATION` 权限。可设置 `libraryPath`，也可在 `initDatabase()` 前调用 `oracledb.initOracleClient()`。Thin 模式下，`makeNotify()` 会在打开订阅连接之前拒绝。

```ts
import oracledb from 'oracledb';

const channel = await db.makeNotify<Array<{ ID: number }>>(
  {
    sql: 'SELECT ID, STATUS FROM BILLING.INVOICES',
    notifyCallback: (rows) => {
      console.log(rows);
    },
  },
  {
    operations: oracledb.CQN_OPCODE_ALL_OPS,
    qos: oracledb.SUBSCR_QOS_ROWIDS,
    timeout: 60 * 60,
    clientInitiated: true,
  }
);

await db.unlistenNotify(channel);
```

Oracle 订阅使用内部生成的名称。CQN 报告变更的 ROWID 后，适配器会重新查询变更行并将它们传给回调，同时保留原查询选取的列和筛选条件。为确保按 ROWID 重新查询的结果可预测且范围受控，Oracle CQN SQL 仅允许使用单表 `SELECT`，可以带表别名和 `WHERE`。表联接、集合运算、分组、排序和嵌套查询均会在建立连接前被拒绝。

工具包会监控 Oracle 订阅，并在 CQN 注销、关闭事件、连接错误或连接无声中断后尝试恢复。重新读取的行即使形似错误信封，也会作为数据传给回调。默认的 `clientInitiated: true` 要求 Oracle Database 与 Oracle Client 均为 19.4 或更高版本。使用服务器发起的订阅时，请设置 `clientInitiated: false`，并在部署环境需要数据库回调端口时指定 `cqnPort`。

在 Oracle Database Free 23.26.0、node-oracledb 7.0.0 和 Instant Client 23.26.2 Thick 模式下，直接使用驱动对同一张表创建了两个客户端发起的订阅。取消其中一个订阅后，数据库中的两条注册均被移除，另一条订阅也停止接收通知。

### 动态刷新过程元数据

同时满足以下条件时才会启用动态刷新。

- 已配置 `packagesSettings`。
- `packagesSettings.packages` 非空。
- `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` 为 `true`。

事件中指定的包或模式已配置时，工具包会重新读取该对象的过程元数据。匹配通知字段名时不区分大小写。工具包会对格式错误的通知记录警告，并忽略配置列表之外的名称。哪些 DDL 操作会发出事件，由数据库端的查询或触发器决定。

PostgreSQL 默认监听 `db_object_event`，也可通过 `listenEventName` 指定其他通道。请发送 JSON 对象，在字符串字段 `object` 中填写模式名。其余字段（如 `event`）会被忽略。例如，数据库模式变更导致过程签名变化后，可执行下面的 SQL。

```sql
SELECT pg_notify('db_object_event', json_build_object('object', 'billing')::text);
```

Oracle 默认查询监视 `SOLUTION_ROOT.DB_OBJECT_LOG` 中满足 `ACTION='REPLACE'` 和 `TYPE='PACKAGE'` 的行。该表只在提供这种日志的部署中存在。请用 `metadataNotificationSql` 选择当前部署的事件来源，或增加其他要监视的操作。Oracle 从每个变更行读取字符串列 `NAME`。Thin 模式下，`initDatabase()` 会加载一次元数据，记录动态刷新已关闭，并继续启动。

`packagesSettings.procedureMetadataSql` 和 `packagesSettings.metadataNotificationSql` 供开发者配置可信 SQL。请使用静态 SQL 或仅用经审核的常量拼接 SQL，避免使用用户输入来构造配置内容。

`packagesSettings.procedureMetadataSql` 可替换两种数据库的默认过程元数据查询。SQL 必须包含 `:PACKAGE_NAME`，并返回 `procedure_name`、`argument_name`、`argument_type`、`order`、`mode` 和可选的 `size`。这些列名从 snake_case 转为 camelCase 后必须兼容 `IProcedureArgumentBase`。PostgreSQL 的重载过程还必须返回 `specific_name`。Oracle 过程应返回 `owner`、`subprogram_id` 和 `overload`。工具包拒绝无法区分的重载元数据。参数模式必须为 `IN`、`OUT` 或 `INOUT`（也可写为 `IN/OUT`）。`order` 和 `size` 必须是有效整数。内置查询最多读取 `maxMetadataRows + 1` 行，用于识别超限结果。自定义查询的结果也受上限约束。从无界数据源读取时，建议在数据库端加上行数限制，避免一次性读取超大的结果集。

`packagesSettings.metadataNotificationSql` 可替换默认的元数据刷新订阅 SQL。PostgreSQL 需要完整的 `LISTEN ...` 命令。Oracle 需要符合上述单表约束的 CQN `SELECT ...` 查询。省略、空字符串或仅含空白字符时使用适配器的默认值，其他值会先去掉首尾空白。

## 序列化器

可启用内置序列化器。

```ts
const settings = {
  config: {
    // ...
    isNeedRegisterDefaultSerializers: true,
  },
};
```

启用 `isNeedRegisterDefaultSerializers` 后会使用以下格式。

- `DATE` 使用 `yyyy-MM-dd HH:mm:ss`，精确到秒。
- `TIMESTAMP` 使用 `yyyy-MM-dd HH:mm:ss.SSS`，精确到毫秒。
- `TIMESTAMP_TZ` 使用 UTC 格式 `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`。
- `TIMESTAMP_LTZ` 使用 UTC 格式 `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`。

日期和时间序列化策略接受驱动返回的原生 `Date`，也接受严格符合 SQL 或 ISO 格式的字符串。带时区的字符串必须包含 `Z` 或数值偏移。输入的小数秒最多按纳秒精度校验，JavaScript 输出统一精确到毫秒。处理夏令时和时区转换时，以输入中的明确偏移或会话时区为准。缺少时区且含义不明确的输入不会被当成带时区的时间戳。

可注册和移除自定义序列化器。

```ts
db.setSerializer({
  serializerType: 'JSON',
  strategy: ({ serializerType, value, context }) => {
    console.log(serializerType, context?.source, context?.databaseType);
    return typeof value === 'string' ? JSON.parse(value) : value;
  },
});

const serializers = db.serializerReadOnlyMapping;

db.deleteSerializer({ serializerType: 'JSON' });
db.deleteAllSerializers();
```

每个序列化策略接收 `{ serializerType, value, context? }`。`context` 可包含来源 `source`（`fetch`、`scalar-out` 或 `manual`）、数据库、列名或输出参数名以及数据库原生类型。`null` 和 `undefined` 均直接归一化为 `null`，不会调用序列化策略。

支持的序列化类型为 `DATE`、`TIMESTAMP`、`TIMESTAMP_TZ`、`TIMESTAMP_LTZ`、`BOOLEAN`、`CHAR`、`VARCHAR`、`JSON`、`BINARY` 和 `XML`。`setSerializer()` 和 `deleteSerializer()` 会拒绝非对象选项和未知类型，其中包括 `toString` 等继承名称。注册时必须提供函数类型的策略。删除某个受支持但未注册的类型不会产生变化。在 Oracle 中注册 `XML` 需要 node-oracledb 6.3.0 或更高版本。

`serializerReadOnlyMapping` 是不可变快照。调用它的 `set`、`delete` 或 `clear` 会抛出错误。注册表未变化时，多次读取会返回同一快照。后续注册不会修改旧快照。

运行时的作用范围如下。

- 每个工具包实例拥有独立的序列化器注册表。PostgreSQL 将类型解析器配置在自己的连接池上。`JSON` 适用于 JSON 和 JSONB。删除该项会恢复两者的解析器。
- Oracle DataSource 在每次执行时使用对象行格式，只对应用查询附加读取处理程序。单独使用 node-oracledb 的调用方仍可使用原来的全局 `oracledb.outFormat`。
- 两种驱动都使用原生目录结果进行模式发现、同步和迁移检查。普通 DataSource 和 ORM 查询仍使用该实例配置的大小写策略和序列化器。

在 Oracle 中，`CHAR` 序列化器适用于 `CHAR` 与 `NCHAR`，`VARCHAR` 适用于 `VARCHAR2` 与 `NVARCHAR2`。它们会处理查询列、REF CURSOR 行、标量输出参数和受支持的 `RECORD` 字段。标量 `BOOLEAN` 输出及元数据中标为 `PL/SQL BOOLEAN` 的输出使用 `BOOLEAN` 策略。`BINARY` 适用于查询得到的 `RAW` 和 `BLOB` 列，也适用于这两种类型的标量输出。`BLOB` 以 `Buffer` 传给策略。

Oracle 的读取处理程序对 REF CURSOR 行和普通查询行都只执行一次列名转换和序列化。游标没有可用的列元数据时，工具包会记录警告，并原样返回驱动提供的行。如果读取游标失败，工具包会释放已读取行中发现的剩余 LOB 句柄。

在 `call()` 和 `callSqlTransaction()` 中，两种适配器都会拒绝原始列名冲突及大小写转换后的冲突，即使查询结果有零行。请为列使用彼此不同的别名。直接使用 DataSource、EntityManager、仓储、QueryBuilder 或流式操作时，发现冲突会记录警告并返回结果。Oracle 的此项检查需要 node-oracledb 6.9.0 或更高版本。较早的驱动版本使用自己的列命名规则，工具包不进行此项检查。如果驱动提供所有列的元数据，Oracle Thin 模式下重复执行同一条语句时，输出键保持一致。

`DateFormatter.convertTimeZone()` 默认包含数值偏移，如 `2024-01-02T03:00:00.000+03:00`。UTC 序列化器继续使用 `Z` 后缀。

## NestJS 集成

使用 **NestJS 12** 时，请在应用中安装相同版本的 `@nestjs/common` 和 `@nestjs/core`，最低版本为 12.0.1。请使用 Node.js 20.x（至少 20.19）、22.x（至少 22.12）或 24.x。CommonJS 需要[支持 `require(esm)`](https://docs.nestjs.com/migration-guide)。

在 NestJS 12 中对 `typeorm-procedure-kit/nestjs` 进行严格类型检查时，CommonJS 项目应将 TypeScript 的 `module` 和 `moduleResolution` 都设为 `NodeNext`。ESM 项目可使用 `Node16` 或 `NodeNext`。

```ts
import { Logger, Module } from '@nestjs/common';
import { TypeOrmProcedureKitNestModule } from 'typeorm-procedure-kit/nestjs';
import type { IModuleConfig } from 'typeorm-procedure-kit';

const config: IModuleConfig['config'] = {
  type: 'postgres',
  parseInt8AsNumber: true,
  master: {
    host: 'localhost',
    port: 5432,
    username: 'app',
    password: 'secret',
    database: 'app_db',
  },
  poolSize: 10,
};

@Module({
  imports: [
    TypeOrmProcedureKitNestModule.forRoot({
      logger: { module: new Logger('TypeOrmProcedureKit') },
      config,
    }),
  ],
})
export class AppModule {}
```

异步配置示例如下。

```ts
TypeOrmProcedureKitNestModule.forRootAsync({
  isGlobal: true,
  useFactory: async (): Promise<IModuleConfig> => ({
    logger: { module: new Logger('TypeOrmProcedureKit') },
    config,
  }),
});
```

同步配置时，可将 `true` 作为 `forRoot()` 的第二个参数，使模块在全局可用。Nest 服务在 `onModuleInit()` 中初始化数据库，并在应用关闭时调用 `destroy()`。在 Nest 应用中，请启用 `app.enableShutdownHooks()` 并保持 `isRegisterShutdownHandlers` 关闭。两套关闭机制同时运行时，进程可能在其他 Nest provider 完成清理前退出。

NestJS 入口还提供用于注入单个方法和延迟获取 DataSource 的装饰器。

| 装饰器                          | 对应调用                                     |
| ------------------------------- | -------------------------------------------- |
| `@InjectCallProcedure()`        | `TypeOrmProcedureKit.call()`                 |
| `@InjectCallSql()`              | `TypeOrmProcedureKit.callSqlTransaction()`   |
| `@InjectGetDataSource()`        | `() => TypeOrmProcedureKit.dataSource`       |
| `@InjectMakeNotify()`           | `TypeOrmProcedureKit.makeNotify()`           |
| `@InjectUnlistenNotify()`       | `TypeOrmProcedureKit.unlistenNotify()`       |
| `@InjectSetSerializer()`        | `TypeOrmProcedureKit.setSerializer()`        |
| `@InjectDeleteSerializer()`     | `TypeOrmProcedureKit.deleteSerializer()`     |
| `@InjectDeleteAllSerializers()` | `TypeOrmProcedureKit.deleteAllSerializers()` |

## 内置 TypeORM 兼容 API

`typeorm-procedure-kit/typeorm` 入口导出装饰器、DataSource、EntityManager、仓储、查询构建器及相关类型。运行时来自持续维护的 TypeORM 兼容分支，主要服务于 Oracle 和 PostgreSQL。0.3.28 基线来自导入时的上游清单。[分支来源和同步政策](TYPEORM_FORK.md)

请使用文档列出的入口，避免从内置 TypeORM 文件的内部路径导入。SQL 标签模板会自动将标量转换为参数。`SqlTagUtils` 会拒绝返回 SQL 文本的 TypeORM 风格回调。迁移时，经审核的可信 SQL 片段使用 `unsafeRawSql()`，动态标识符使用 `sqlIdentifier()`，参数列表使用 `sqlParameterList()`。回调返回非空数组时，仍会将数组展开为参数列表。

内置 API 还包含以下增强。

- 对仓储、查询构建器和实体管理器应用更严格的类型约束。
- 让更多实体元数据支持泛型。
- 让 `FindOptionsWhere`、`DeepPartial` 和 `QueryPartialEntity` 的类型对应本包导出的实体结构。
- `EntityMetadata.propertiesMap` 提供 TypeORM 属性路径，包括关联关系。`EntityMetadata.databasePropertiesMap` 提供应用命名策略和显式 `@Column({ name })` 设置后的数据库列名。
- 默认使用 `identifierQuoting: 'disabled'`，物理数据库名、模式名、表名和列名不加引号，自动生成的别名仍使用引号。可以在工具包配置或直接创建的 DataSource 中设为 `identifierQuoting: 'enabled'`，也可以为单个查询构建器调用 `setIdentifierQuoting('enabled')`。`escape(name)` 始终显式为标识符添加引号。

Oracle 同步时会创建带引号的物理名称。若同步创建的表名或列名含有小写字母，请在 QueryBuilder 中启用 `identifierQuoting: 'enabled'`。Oracle 会按大写解析不带引号的名称。

## TypeORM 扩展装饰器

`typeorm-procedure-kit/typeorm-extend` 导出以下内容。

- `ExtendEntity`
- `ExtendColumn`
- `ExtendPrimaryColumn`
- `ExtendPrimaryGeneratedColumn`
- `AbstractTypeormRepository`

共享的基础实体如下。

```ts
import { Entity, PrimaryColumn } from 'typeorm-procedure-kit/typeorm';

@Entity()
export abstract class UserBase {
  @PrimaryColumn()
  public abstract readonly id: number;
}
```

面向具体数据库的实体变体如下。

```ts
import {
  ExtendEntity,
  ExtendPrimaryColumn,
} from 'typeorm-procedure-kit/typeorm-extend';

@ExtendEntity()
export class UserOracle extends UserBase {
  @ExtendPrimaryColumn({ type: 'number' })
  declare public readonly id: number;
}

@ExtendEntity()
export class UserPostgres extends UserBase {
  @ExtendPrimaryColumn({ type: 'int8' })
  declare public readonly id: number;
}
```

仅在显式提供 `unique` 时，`ExtendColumn` 才会更改唯一性约束。复合约束和基于函数的实体约束会保留，继承的单列 `UNIQUE` 不会重复创建。若只在子实体中移除继承的 `UNIQUE`，操作会在更改元数据前抛出错误。可以将公共字段放在不带唯一性约束的基类，将 `UNIQUE` 声明在需要它的具体实体上。使用 `unique: false` 可以移除实体自身定义的单列 `UNIQUE`。

下面是仓储辅助类的用法。

```ts
import type { DataSource, EntityTarget } from 'typeorm-procedure-kit/typeorm';
import { AbstractTypeormRepository } from 'typeorm-procedure-kit/typeorm-extend';

class UserRepository extends AbstractTypeormRepository<
  UserBase,
  EntityTarget<UserBase>
> {
  public constructor(getDataSource: () => DataSource) {
    super(
      getDataSource,
      AbstractTypeormRepository.createEntityTargetFactory({
        oracle: UserOracle,
        postgres: UserPostgres,
      })
    );
  }

  public findById(id: number): Promise<UserBase | null> {
    const { alias, builder, propertyPaths } = this.buildBaseQueryContext('u');

    return builder.where(`${alias}.${propertyPaths.id} = :id`, { id }).getOne();
  }
}
```

`propertyPaths` 是根据实体元数据生成的 TypeORM 属性路径映射，包含关联关系。可在 `where`、`leftJoin`、`orderBy`、`take`、`skip` 等 QueryBuilder 属性表达式中使用。关联字段可通过点号访问，例如 `propertyPaths.additionalMessage.isDeleted` 会解析为 `additionalMessage.isDeleted`。

`property` 是兼容 `EntityMetadata.databasePropertiesMap` 的数据库列路径映射，只用于需要数据库真实列名的原生 SQL 片段。可通过点号访问已连接别名的关联字段，例如 `property.additionalMessage.isDeleted` 会解析为 `IS_DELETED`。

仓储映射为映射的列和关联关系提供直接的类型化访问。运行时结构取决于 ORM 元数据。JSON 或数组列仍以列名字符串表示，循环关联会在终止路径处停止，或略过对应条目。

如果原有代码通过 `property` 获取 QueryBuilder 属性路径，或通过 `databaseProperty` 获取数据库列名，升级会改变其行为。请改用 `propertyPaths` 获取 QueryBuilder 路径，用 `property` 获取原生 SQL 中的列名。

## 访问 EntityManager 和 DataSource

```ts
const manager = await db.getEntityManager('master');

try {
  const rows = await manager.query('SELECT 1 AS value');
  console.log(rows);
} finally {
  await db.releaseEntityManager(manager);
}

const dataSource = db.dataSource;
const adapter = db.databaseAdapter;
```

`getEntityManager()` 接受 `master` 或 `slave`。未配置只读副本时，指定 `slave` 会记录警告并使用主库连接。

## 关闭

应用停止时，请调用 `destroy()`。

```ts
await db.destroy();
```

`destroy()` 会取消通知订阅、销毁 DataSource 的连接池，并清空过程和命名缓存。部分清理失败时会以 `AggregateError` 拒绝。关闭期间或关闭后再次调用 `destroy()`，都会返回首次调用的 Promise。并发调用 `initDatabase()` 也会共用正在执行的初始化 Promise。

开始关闭后，`call()`、`callSqlTransaction()`、`makeNotify()` 和 `getEntityManager()` 等异步操作会以 `TypeOrmProcedureKit is shutting down or destroyed` 拒绝。读取 `dataSource` 等同步操作会抛出异常。

可以设置 `isRegisterShutdownHandlers: true` 自动注册进程信号处理程序，也可自行调用 `db.registerShutdownHandlers()`。这些处理程序适用于独立进程。清理结束后会重新发送原信号。清理期间再次收到信号时，会按 Node.js 的默认行为终止进程。框架管理的应用应在自己的生命周期钩子中调用 `destroy()`。

## 常见问题

### 如何读取过程游标？

在 Oracle 中，声明 `OUT SYS_REFCURSOR` 并让工具包绑定。在 PostgreSQL 中，`INOUT refcursor` 可使用工具包生成的 portal 名称。若声明纯 `OUT refcursor`，打开 portal 之前必须显式命名。`result.rows` 包含合并后的结果行，`result.outBinds` 按参数名保存各游标的结果。参见 [Oracle 示例](#oracle-快速开始)与 [PostgreSQL 示例](#postgresql-快速开始)。

### 如何调用 PostgreSQL 函数？

使用原生 SQL，例如 `db.callSqlTransaction('SELECT billing.invoice_total(:customer_id)', { customer_id: 42 })`。过程调用 API 使用的是 `CALL`。

### 为什么过程参数得到了 NULL？

请使用数据库参数名的小写形式，可以带 `p_` 前缀，也可以省略它。例如，`p_customer_id` 可用 `customer_id` 传值。传入类实例时，请将继承得到的值复制到对象自己的属性中。参见[绑定过程参数](#绑定过程参数)。

### 需要 Oracle Instant Client 吗？

Thin 模式下调用存储过程和执行参数化 SQL 无需安装 Instant Client。如要使用 [CQN](#oracle-持续查询通知)，请安装 Oracle Client 并启用 Thick 模式。

### 能否与上游 TypeORM 在同一进程中使用？

本包未验证与上游 `typeorm` 或 `@nestjs/typeorm` 在同一进程中运行，因此不支持这种用法。本包管理的实体和装饰器应通过 `typeorm-procedure-kit/typeorm` 导入。参见[分支维护说明](TYPEORM_FORK.md)。

### 如何在 NestJS 中使用？

从 `typeorm-procedure-kit/nestjs` 导入 `TypeOrmProcedureKitNestModule`，调用 `forRoot()` 或 `forRootAsync()`。服务通过 NestJS 生命周期钩子初始化和关闭工具包。请启用 `app.enableShutdownHooks()`，并保持 `isRegisterShutdownHandlers` 关闭。参见 [NestJS 集成](#nestjs-集成)。

### 过程变更时如何刷新元数据？

将 `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` 设为 `true`，并让数据库通知工具包哪个模式或包发生了变更。PostgreSQL 通知负载和 Oracle CQN 查询的格式见[动态刷新过程元数据](#动态刷新过程元数据)。

## 常见错误

- 遇到 `TypeOrmProcedureKit is not initialized` 时，请先调用 `await initDatabase()`，再使用运行时方法。
- 遇到 `Procedure packages are not configured` 时，请在使用 `call()` 前设置 `config.packagesSettings`。
- 遇到 `Procedure or package with name '...' not found` 时，请检查名称格式、`procedureObjectList` 和数据库元数据的可见性。
- 遇到 `Payload for call procedure must be an object or array or undefined or null` 时，请确认传给 `call()` 的负载不是标量。
- 遇到 `Conflicting Oracle procedure payload keys: "amount" and "p_amount"` 时，每个参数只提供一个别名即可。PostgreSQL 的同类错误会使用自己的数据库名称。
- 遇到 `Raw SQL placeholder :id has no value in params; supplied keys: none` 时，请在参数对象自身添加占位符对应的键。错误中只会列出键名。
- 遇到 `Unsafe SQL identifier for ...` 时，请确认过程、游标或通知通道的名称符合所支持的标识符格式。

### 数据库错误信封

当一行同时含有错误码键（`error_code`、`err_code`、`errorCode` 或 `errCode`）、错误文本键（`error_text`、`err_text`、`errorText` 或 `errText`），且错误码表示失败时，工具包会将该行识别为数据库错误信封。零、全零字符串、空白或缺失的错误码表示成功。对于结果行数组，只会在数组仅有一行，或第一行与第二行的键集合不同时，检查第一行。工具包还会检查过程顶层的 `outBinds`，不会检查嵌套对象或通知数据。

如果业务列也使用这些名称，可在执行选项中更改错误键，或传入空键列表来关闭本次调用的检测。

```ts
const rows = await db.callSqlTransaction(
  'SELECT error_code, error_text FROM import_log',
  {},
  { errorEnvelopeKeys: { errorCodeKeys: [] } }
);
```

数据库异常会使事务回滚。应用错误信封在提交后才检查，所以调用被拒绝时，写入可能已经提交。

## 参与贡献

开发检查及手动 PostgreSQL 结果物化基准测试见[贡献指南](../CONTRIBUTING.md)。基准测试命令为 `npm run benchmark:postgres-materialization`。使用问题可在 [GitHub Discussions](https://github.com/PaulBudanov/typeorm-procedure-kit/discussions) 中提出。

## 许可证

[MIT](../LICENSE.md)。
