# typeorm-procedure-kit

Вызывайте хранимые процедуры пакетов Oracle PL/SQL и схем PostgreSQL по имени из
Node.js и TypeScript. При запуске библиотека загружает метаданные параметров
настроенных процедур. Передавайте аргументы по имени или позиции и получайте
строки REF CURSOR и значения `OUT` в обычных объектах.

Библиотека также выполняет параметризованный SQL в транзакциях, подписывается на
изменения в базе данных и включает модуль для NestJS и TypeORM-совместимый ORM
для Oracle и PostgreSQL.

<p align="center">
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Версия в npm" src="https://img.shields.io/npm/v/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Скачивания с npm за месяц" src="https://img.shields.io/npm/dm/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Декларации типов" src="https://img.shields.io/npm/types/typeorm-procedure-kit?color=3178c6&logo=typescript"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Версия Node.js" src="https://img.shields.io/node/v/typeorm-procedure-kit?color=339933&logo=node.js"></a>
  <a href="../LICENSE.md"><img alt="Лицензия" src="https://img.shields.io/npm/l/typeorm-procedure-kit?color=0ea5e9"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="Проверки CI" src="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="Проверки безопасности с помощью CodeQL и npm audit" src="https://img.shields.io/badge/security-CodeQL%20%2B%20npm%20audit-2563eb?logo=github"></a>
  <a href="https://socket.dev/npm/package/typeorm-procedure-kit"><img alt="Оценка пакета на Socket" src="https://socket.dev/api/badge/npm/package/typeorm-procedure-kit"></a>
  <a href="#поддерживаемые-версии"><img alt="Oracle и PostgreSQL" src="https://img.shields.io/badge/databases-Oracle%20%7C%20PostgreSQL-336791"></a>
  <a href="#интеграция-с-nestjs"><img alt="NestJS 10, 11 и 12" src="https://img.shields.io/badge/NestJS-10%20%7C%2011%20%7C%2012-e0234e?logo=nestjs"></a>
</p>

## Переводы

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) ·
[中文](README.zh.md)

## Содержание

- [Возможности](#возможности)
- [Поддерживаемые версии](#поддерживаемые-версии) и [установка](#установка)
- [Быстрый старт](#быстрый-старт) для
  [PostgreSQL](#быстрый-старт-для-postgresql) и
  [Oracle](#быстрый-старт-для-oracle)
- [Обновление до v4](#обновление-до-v4)
- [Конфигурация](#конфигурация) и
  [поддерживаемые базы данных](#поддерживаемые-базы-данных)
- [Хранимые процедуры](#хранимые-процедуры) и
  [SQL-запросы в транзакциях](#sql-запросы-в-транзакциях)
- [Уведомления](#уведомления) и [сериализаторы](#сериализаторы)
- [Интеграция с NestJS](#интеграция-с-nestjs) и
  [встроенный ORM](#встроенный-typeorm-совместимый-api)
- [Частые вопросы](#частые-вопросы) и [ошибки](#частые-ошибки)

## Возможности

- **Вызов хранимых процедур по имени.**
  `db.call('billing.find_invoices', { customer_id: 42 })` связывает аргументы по
  метаданным базы данных.
- **Чтение строк курсоров и значений `OUT`.** Из параметров Oracle
  `SYS_REFCURSOR` и PostgreSQL `refcursor` библиотека извлекает строки. В
  `outBinds` доступны строки каждого курсора и остальные значения
  `OUT`/`IN OUT`.
- **Связывание составных аргументов.** Значения типов Oracle PL/SQL `RECORD`,
  объявленных в спецификации пакета, и именованных композитных типов PostgreSQL
  передаются обычными объектами.
- **Параметризованные SQL-запросы.** `db.callSqlTransaction()` принимает
  именованные параметры для обеих баз данных. Транзакции и ошибки обрабатываются
  по тем же правилам, что при вызове процедур.
- **Подписка на изменения.** PostgreSQL `LISTEN/NOTIFY` и Oracle Continuous
  Query Notification (CQN) в режиме Thick используют выделенные соединения с
  проверкой состояния и восстановлением подписок. Уведомления можно использовать
  для обновления метаданных процедур.
- **Интеграция с NestJS и встроенный ORM.** Пакет включает модуль NestJS,
  [форк на основе TypeORM 0.3.28](TYPEORM_FORK.md) и декораторы для расширения
  сущностей под конкретную СУБД. В поставку входят ESM, CommonJS и декларации
  TypeScript. Публикация в npm настроена с подтверждением происхождения сборки.

## Когда использовать

Библиотека подходит сервисам на Node.js или NestJS, которые вызывают уже
существующие процедуры в Oracle или PostgreSQL. Для аргументов, строк курсора и
преобразования регистра ключей используется единый API. В приложении, которое
развёртывается на обеих СУБД, можно описать варианты сущностей для каждой базы.

## Область применения и ограничения

- Встроенный ORM поддерживает Oracle и PostgreSQL. `call()` читает процедуры
  Oracle из пакетов PL/SQL текущей схемы и процедуры PostgreSQL из настроенных
  схем. Для функций базы данных используйте
  [SQL-запросы](#sql-запросы-в-транзакциях).
- Каждый вызов `call()` или `callSqlTransaction()` выполняется в отдельной
  транзакции. Для нескольких операций в одной транзакции используйте API
  транзакций встроенного DataSource.
- Типы строк, аргументов и выходных значений TypeScript объявляются в
  приложении. Библиотека загружает метаданные базы данных при запуске.
- Поддерживаемые составные аргументы описаны в разделе
  [Хранимые процедуры](#хранимые-процедуры). Требования к режиму Thick приведены
  в разделе
  [Уведомления об изменениях Oracle](#уведомления-об-изменениях-oracle-cqn).
- Во встроенном ORM доступны программные API схемы и миграций. Подробнее о CLI и
  совместимости с оригинальным TypeORM см.
  [сопровождение форка](TYPEORM_FORK.md).

## Сравнение с драйверами и TypeORM

| Задача                   | Напрямую через `oracledb` или `pg`                                                                                          | Оригинальный TypeORM                             | `typeorm-procedure-kit`                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Вызвать процедуру        | Написать блок PL/SQL или команду `CALL` и передать параметры                                                                | Выполнить инструкцию через `DataSource.query()`  | Передать имя процедуры и аргументы в `db.call()`                                          |
| Прочитать строки курсора | В Oracle прочитать и закрыть объект результата. В PostgreSQL выполнить `FETCH` для именованного портала в той же транзакции | Использовать курсорный API выбранной базы данных | Прочитать все строки в `result.rows`, а результаты отдельных курсоров в `result.outBinds` |
| Использовать ORM         | Драйверы предоставляют API базы данных                                                                                      | Среда исполнения и CLI TypeORM                   | Встроенная среда исполнения на основе TypeORM 0.3 с адаптерами Oracle и PostgreSQL        |

## Поддерживаемые версии

| Компонент                         | Требования                                                                                                                                                           | Проверки в репозитории                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Node.js                           | `>=20`                                                                                                                                                               | В матрице CI настроены версии 20, 22 и 24                         |
| Драйвер PostgreSQL `pg`           | `^8.5.1`                                                                                                                                                             | Интеграционные тесты используют версию 8.x из lock-файла          |
| Драйвер Oracle `oracledb`         | `^6.0.0 \|\| ^7.0.0`                                                                                                                                                 | Интеграционные тесты используют версию 7.x в режимах Thin и Thick |
| `@nestjs/common` (необязательно)  | `^10.4.16 \|\| ^11.0.16 \|\| ^12.0.1`                                                                                                                                | Проверка установленного пакета с NestJS 10, 11 и 12               |
| `pg-query-stream` (необязательно) | `^4.12.0`                                                                                                                                                            | API потокового чтения PostgreSQL                                  |
| PostgreSQL                        | Процедуры появились в версии 11, параметры `OUT` без входного значения в версии 14                                                                                   | Интеграционные тесты на PostgreSQL 16                             |
| Oracle Database                   | Для аргументов PL/SQL `RECORD` нужна версия 12.1 или новее. Для CQN с подключением по инициативе клиента нужны Oracle Database и Oracle Client версии 19.4 или новее | Интеграционные тесты на Oracle Database Free 23.26                |

Библиотеку собираем на TypeScript 7. Декларации типов в npm-пакете проверяем
на TypeScript 6 и 7.
Сборки ESM и CommonJS используют целевую версию ES2022. Если приложение
использует декораторы сущностей, включите их в конфигурации TypeScript.
Установите `@nestjs/core`, если приложение использует NestJS.

## Установка

Установите библиотеку вместе с драйвером для своей базы данных.

PostgreSQL

```bash
npm install typeorm-procedure-kit pg
```

Oracle

```bash
npm install typeorm-procedure-kit oracledb@7
```

Для потокового чтения в PostgreSQL через `SelectQueryBuilder.stream()` или
`QueryRunner.stream()` установите `pg-query-stream`.

```bash
npm install pg-query-stream
```

## Быстрый старт

Выполните SQL от имени пользователя, которого приложение использует для
подключения к базе. Примеры создают и читают счёт для клиента 42. Используйте
пустую схему для разработки и укажите параметры подключения к своей базе.

### Быстрый старт для PostgreSQL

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

Библиотека создаёт имя портала для параметра `INOUT refcursor`, значение
которого не передано. Она читает строки и закрывает портал в той же транзакции.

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

### Быстрый старт для Oracle

Выполните определения пакета в SQL\*Plus, SQLcl или другом клиенте, который
поддерживает `/` как разделитель инструкций PL/SQL.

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

В `master.database` укажите имя сервиса Oracle. Библиотека связывает
`OUT SYS_REFCURSOR` и скалярный параметр `OUT` по метаданным пакета.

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

## Точки импорта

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

| Путь импорта                           | Назначение                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| `typeorm-procedure-kit`                | `TypeOrmProcedureKit`, публичные типы, константы и вспомогательные функции            |
| `typeorm-procedure-kit/nestjs`         | Модуль и сервис NestJS, декораторы для внедрения методов                              |
| `typeorm-procedure-kit/typeorm`        | Встроенные TypeORM-совместимые декораторы, DataSource, репозитории и QueryBuilder     |
| `typeorm-procedure-kit/typeorm-extend` | Декораторы расширения метаданных сущностей и функции для репозиториев под разные СУБД |

Для сущностей, которыми управляет библиотека, импортируйте API TypeORM из
`typeorm-procedure-kit/typeorm`. Именно этот API используется внутри пакета.

## Переход с TypeORM

Замените импорты.

```ts
// before
import { Entity, Column } from 'typeorm';

// after
import { Entity, Column } from 'typeorm-procedure-kit/typeorm';
```

Затем при необходимости подключите вызовы хранимых процедур, функции
репозиториев, наследование сущностей для нескольких СУБД, уведомления и
сериализаторы.

## Обновление до v4

Перед обновлением прочитайте [руководство по миграции на v4](MIGRATION_V4.md).

- Совпадающие имена столбцов в результате приводят к отклонению промисов
  `call()` и `callSqlTransaction()`. Прямые запросы DataSource и ORM возвращают
  результат и записывают предупреждение. Для этой проверки в Oracle нужен
  node-oracledb 6.9.0 или новее.
- Передача аргумента процедуры сразу под двумя именами, например `amount` и
  `p_amount`, приводит к ошибке. Скопируйте значения геттеров DTO в собственные
  свойства объекта. Имена параметров SQL сопоставляются без учёта регистра.
  Каждому параметру нужен собственный ключ, а явное значение `undefined`
  связывается как SQL `NULL`.
- Методы, возвращающие промисы, передают ошибки через отклонение промиса,
  включая ошибки состояния библиотеки.
- Сериализаторы Oracle обрабатывают поддерживаемые скалярные значения `OUT` и
  `IN OUT`. Сериализаторы `CHAR` и `VARCHAR` получают столбцы `NCHAR` и
  `NVARCHAR2`, а `BINARY` обрабатывает и `RAW`, и `BLOB`. Библиотека задаёт
  объектный формат результата отдельно для каждого запроса и сохраняет текущее
  глобальное значение `oracledb.outFormat`.
- Для Oracle CQN нужен режим Thick. В режиме Thin
  [динамическое обновление метаданных](#динамическое-обновление-метаданных-процедур)
  отключается при запуске.
- Корневая точка входа публикует явный список экспортов. Используйте
  `INotifyPackageCallbackPostgres`, `IPostgresNotifyRestoreSettings` и
  `ServerError.ensure()`. Псевдоним `ServerError.ENSURE_SERVER_ERROR` остаётся
  доступным в v4. Удалённые экспорты перечислены в руководстве по миграции.

Обновляетесь с v2? См. [руководство по миграции на v3](MIGRATION_V3.md).

## Карта API

| Задача                                | API                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------- |
| Инициализировать доступ к базе        | `new TypeOrmProcedureKit(settings)`, `initDatabase()`                      |
| Вызвать хранимую процедуру            | `db.call<T>(name, params, options?)`                                       |
| Выполнить SQL-запрос в транзакции     | `db.callSqlTransaction<T>(sql, params?, options?)`                         |
| Подписаться на уведомления            | `db.makeNotify<T>(options, oracleOptions?)`                                |
| Отписаться от уведомлений             | `db.unlistenNotify(channel)`                                               |
| Управлять сериализаторами             | `db.setSerializer()`, `db.deleteSerializer()`, `db.deleteAllSerializers()` |
| Получить DataSource или EntityManager | `db.dataSource`, `db.getEntityManager()`                                   |
| Освободить ресурсы при остановке      | `db.destroy()`, `db.registerShutdownHandlers()`                            |

## Конфигурация

Настройки задаются объектом `IModuleConfig`.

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

Общие параметры

- `master` задаёт параметры подключения к основной базе данных.
- `slaves` задаёт дополнительные реплики для чтения средствами TypeORM.
- `poolSize` задаёт размер пула соединений.
- `appName` передаёт имя приложения драйверам, которые его поддерживают.
- `sessionTimeZone` задаёт часовой пояс сеанса базы данных. Например, `UTC`,
  `Europe/Moscow` или `+03:00`. По умолчанию используется `UTC`. PostgreSQL
  задаёт часовой пояс при установке каждого соединения пула. Oracle применяет
  его через обработчик сеанса при создании каждого физического соединения. При
  повторном использовании соединения настройка сохраняется, пока SQL приложения
  её не изменит.
- `maxQueryExecutionTime` задаёт порог медленных запросов в DataSource.
  Превышение порога фиксируется в журнале, запрос продолжает выполняться.
- `logger.typeormLogLevels` задаёт уровни журнала TypeORM, передаваемые в
  `logger.module`. Допустимы `query`, `error`, `schema`, `info`, `warn`,
  `migration` и `all`.
- `logger.bindingLogMode` определяет, какие значения параметров попадают в
  журнал. Безопасный режим по умолчанию `metadata-only` скрывает все значения.
  Режим совместимости `redact-by-name` показывает значения, чьи имена не
  распознаны как чувствительные. Явное включение `unsafe-values` может раскрыть
  учётные и персональные данные.
- `queryTimeoutMs` задаёт необязательный тайм-аут в целых положительных
  миллисекундах. PostgreSQL передаёт значение в пул `pg` как `statement_timeout`
  для всей инструкции. Oracle задаёт `oracledb` `connection.callTimeout` при
  получении физического соединения. В Oracle ограничивается время отдельного
  обмена с сервером. Дробные, недопустимые или выходящие за диапазон значения
  приводят к ошибке конфигурации.
- `resourceLimits` задаёт ограничения на объём материализации. Значения по
  умолчанию: `maxProcedureRows: 100000`, `maxProcedureBytes: 67108864` (64 МиБ),
  `maxMetadataRows: 10000`, `maxLobBytes: 16777216` (16 МиБ),
  `maxNotificationQueue: 1000` и `maxNotificationRows: 10000` различных Oracle
  CQN ROWID на событие. `maxProcedureBytes` приблизительно учитывает объём
  полезных данных. При пропуске параметра или значении `undefined` берётся
  значение по умолчанию. Остальные явно заданные значения должны быть
  положительными безопасными целыми числами. В Oracle `maxLobBytes` ограничивает
  скалярные выходные значения `CLOB` и `BLOB`, которые читает сама библиотека.
  Для `CLOB` учитываются байты UTF-8. Драйвер целиком читает столбцы LOB в
  строках SQL и REF CURSOR до их передачи библиотеке, и этот лимит к ним не
  применяется.
- `outKeyTransformCase` принимает `camelCase`, `lowerCase` или `snakeCase`. По
  умолчанию используется `camelCase`.
- `isNeedRegisterDefaultSerializers` включает стандартные сериализаторы даты и
  времени. По умолчанию равно `false`.
- `entity` задаёт пути поиска сущностей и параметры синхронизации.
- `migration` задаёт пути поиска миграций и их запуск при инициализации.
- `isRegisterShutdownHandlers` регистрирует обработчики сигналов для
  самостоятельного процесса. Первый сигнал снимает обработчики библиотеки,
  ожидает `destroy()` и повторно отправляет исходный сигнал, сохраняя
  стандартное завершение процесса.

Параметры PostgreSQL

- `parseInt8AsNumber` обязателен для конфигурации PostgreSQL и передаётся во
  встроенный драйвер как `parseInt8`. При `true` драйвер `pg` возвращает `int8`
  как число JavaScript. Значения больше `Number.MAX_SAFE_INTEGER` могут терять
  точность.
- `packagesSettings.listenEventName` при необходимости переопределяет канал
  `db_object_event` для обновления метаданных.

Параметры Oracle

- `libraryPath` задаёт необязательный каталог библиотек Oracle Client и включает
  режим Thick. Можно вызвать `oracledb.initOracleClient()` перед
  `initDatabase()`, чтобы библиотека использовала уже включённый Thick. В Linux
  настройте системный путь поиска библиотек и вызывайте `initOracleClient()` без
  `libDir`.
  [Инициализация node-oracledb](https://node-oracledb.readthedocs.io/en/v6.7.2/user_guide/initialization.html)
- Параметры Oracle CQN, например `clientInitiated` и `cqnPort`, передаются
  вторым аргументом `makeNotify()`.

В `packagesSettings.packages` перечислите имена существующих схем или пакетов в
нижнем регистре. В `procedureObjectList` укажите реальные имена процедур,
например `billing.find_invoices`. Ключи служат метками в конфигурации.

`call()` принимает `package.procedure` или `schema.procedure`. Если настроен
ровно один пакет или одна схема, достаточно указать имя процедуры.

## Преобразование регистра имён

Стратегия из `outKeyTransformCase` применяется к ключам строк результата и
именам столбцов во встроенном ORM.

| Значение    | Пример имени в базе             | Ключ результата |
| ----------- | ------------------------------- | --------------- |
| `camelCase` | `USER_ID`, `user_id`, `user id` | `userId`        |
| `snakeCase` | `USER_ID`, `userId`, `User Id`  | `user_id`       |
| `lowerCase` | `USER_ID`, `User_Id`            | `user_id`       |

## Поддерживаемые базы данных

| СУБД       | Возможности адаптера                                     |
| ---------- | -------------------------------------------------------- |
| PostgreSQL | Метаданные процедур, SQL-запросы, LISTEN/NOTIFY, API ORM |
| Oracle     | Метаданные пакетов, SQL-запросы, CQN, API ORM            |

## Хранимые процедуры

```ts
const result = await db.call<InvoiceRow>('billing.find_invoices', {
  customer_id: 42,
});

console.log(result.rows);
console.log(result.outBinds);
```

Во время `initDatabase()` библиотека загружает метаданные процедур из
настроенных схем и пакетов. Пользователю базы данных нужен доступ к этим
метаданным. Для вызова `call()` требуется `config.packagesSettings`.

### Связывание аргументов

Аргументы процедуры можно передавать объектом, массивом, `null` или `undefined`.
Строки и числа в качестве аргумента `params` отклоняются. Ключ объекта должен
совпадать с именем параметра в нижнем регистре с префиксом `p_` или без него.
Например, `p_customer_id` принимает `customer_id` и `p_customer_id`. Стратегия
регистра применяется к выходным ключам. Неизвестные входные ключи игнорируются,
поэтому при передаче `customerId` параметр `p_customer_id` получит SQL `NULL`.

По имени читаются только собственные свойства объекта. Передача обоих вариантов
имени одного параметра приводит к ошибке. Значение `null` считается переданным
аргументом и связывается как SQL `NULL`. Значение `undefined` считается
отсутствующим. Библиотека отклоняет унаследованные геттеры, методы и свойства
прототипа, если их имя совпадает с параметром. Скопируйте значение геттера явно,
например `{ ...dto, amount: dto.amount }`. Свойства `Object.prototype`, например
`toString`, и стандартное свойство класса `constructor` игнорируются.

Элементы массива связываются по позиции. Отсутствующий элемент, `null` или
`undefined` связываются как SQL `NULL`. Когда библиотека читает входные
аргументы, она отклоняет `Map` и `Set`. Преобразуйте `Map` в обычный объект
через `Object.fromEntries(map)` или передайте значения `Set` массивом
`Array.from(set)` для позиционного связывания.

### Связывание составных аргументов

Именованные составные аргументы передаются обычными объектами. Для Oracle
поддерживаются типы PL/SQL `RECORD`, объявленные в спецификации пакета, для
PostgreSQL — именованные композитные типы и типы строк таблиц. Поддерживаются
режимы `IN`, `OUT` и `INOUT`. Отсутствующие объявленные поля передаются как SQL
`NULL`. Неизвестные и конфликтующие имена полей отклоняются. Составные выходные
значения — обычные объекты в `outBinds` с именами полей, преобразованными по
`outKeyTransformCase`.

Для связывания Oracle PL/SQL `RECORD` нужна Oracle Database 12.1 или новее. В
Thick требуется Oracle Client 12.1 или новее с учётом требований установленного
драйвера. node-oracledb 7 требует Oracle Client 19c или новее. Oracle
поддерживает скалярные `NUMBER` и числовые подтипы, `BOOLEAN`, `CHAR`, `NCHAR`,
`VARCHAR2`, `NVARCHAR2`, `RAW`, `DATE`, `TIMESTAMP` и его варианты с часовым
поясом, `CLOB` и `BLOB`. При загрузке метаданных Oracle PL/SQL `RECORD`
библиотека отклоняет поля LOB, в том числе `CLOB` и `BLOB`.

Вложенные составные значения и массивы составных типов не поддерживаются. В
Oracle исключены коллекции, включая индексированные таблицы, VARRAY и вложенные
таблицы, объектные типы, анонимные и локальные записи и `%ROWTYPE`. Скалярные
параметры таких типов, как `NCLOB`, `BFILE`, `LONG`, `ROWID`, `JSON`, `VECTOR`,
`XMLTYPE` и интервалы, не поддерживаются. В PostgreSQL исключены динамические
записи PL/pgSQL `RECORD` и анонимные `ROW(...)`. Массивы поддерживаемых
скалярных типов передаются драйверу как массивы.

### Чтение строк курсоров и выходных значений

При успешном вызове `call()` возвращает `IProcedureResult`.

```ts
interface IProcedureResult<TRow, TOut extends Record<string, unknown>> {
  rows: Array<TRow>;
  outBinds: TOut;
}
```

`rows` объединяет строки всех REF CURSOR в порядке аргументов метаданных.
`outBinds` сохраняет результат каждого курсора и каждое скалярное значение
`OUT`/`INOUT` под ключом, сформированным по `outKeyTransformCase`. У процедуры
только со скалярным выходом массив `rows` пуст. `callSqlTransaction()`
возвращает массив строк напрямую.

Для PostgreSQL `refcursor` отсутствующее имя портала у аргумента `IN` или
`INOUT` создаётся автоматически. Чистый `OUT refcursor` поступает в процедуру
как `NULL`, поэтому процедура должна присвоить курсору явное имя портала перед
его открытием. Имена вида `<unnamed portal ...>`, включая `<unnamed portal 1>`,
отклоняются. Допустимые имена заключаются в кавычки перед `FETCH` и `CLOSE` и
ограничены 63 байтами UTF-8. Строки курсора читаются партиями до 1000 строк,
чтобы проверять ограничения на количество строк и байтов по мере чтения.

В Oracle `NUMBER` и его числовые подтипы, включая `INTEGER`, `DECIMAL`,
`NUMERIC`, `FLOAT`, `REAL` и `DOUBLE PRECISION`, возвращаются как числа
JavaScript в скалярных выходных значениях, полях `RECORD` и строках REF CURSOR.
Чтобы сохранить точные цифры за пределами точности числа JavaScript, возвращайте
строку через `TO_CHAR`. Для точных целочисленных входных значений используйте
`bigint`, если драйвер поддерживает такие параметры.

Скалярные выходные значения фиксированной длины `CHAR` и `NCHAR` сохраняют
пробелы, которыми их дополнил Oracle. В режиме Thin библиотека ограничивает
`maxSize` скалярного `NCHAR` `OUT` и `IN OUT` значением 8191.

## SQL-запросы в транзакциях

```ts
await db.callSqlTransaction<{ total: number }>(
  'SELECT COUNT(*) AS total FROM invoices WHERE customer_id = :CUSTOMER_ID',
  { CUSTOMER_ID: 42 },
  { mode: 'master' }
);
```

Параметры, например `:userId` или `:USER_ID`, сопоставляются с собственными
ключами `params` без учёта регистра. При отсутствии собственного ключа
библиотека отклоняет вызов до выполнения SQL. Явные `null` и `undefined`
связываются как SQL `NULL`. Если параметру соответствуют несколько ключей с
разным регистром, конфликт возникает, когда больше одного из них имеют значение,
отличное от `undefined`. Лишние ключи игнорируются.

В PostgreSQL каждое вхождение параметра получает отдельную позицию `$n`. При
повторении имени в каждую позицию передаётся одно и то же значение. В Oracle
используются именованные параметры драйвера. Параметры в строковых литералах,
идентификаторах в кавычках и комментариях игнорируются. Ставьте пробел после
двоеточия в срезе массива с границей по столбцу (`tags[1: n]`) и в разделителе
Oracle JSON (`JSON_OBJECT('id' : id)`). Синтаксис раскрытия массива `:...ids`
отклоняется. В PostgreSQL передавайте массив одним значением, например
`WHERE id = ANY(:ids)`.

Параметры выполнения

- `mode` принимает `master` или `slave`, по умолчанию `master`.
- `optionsCommands` принимает команды настройки, выполняемые в той же транзакции
  перед основным запросом. Каждый элемент должен содержать одну разрешённую
  команду без комментариев и разделителей. В PostgreSQL разрешены
  `SET LOCAL ROLE`, `SET LOCAL search_path`, `SET LOCAL TIME ZONE`,
  `SET LOCAL app.*` и поддерживаемые формы `SET TRANSACTION`. В Oracle разрешены
  только поддерживаемые форматы `NLS_*`. Исходные значения восстанавливаются до
  возврата соединения в пул. При ошибке восстановления физическое соединение
  исключается из пула. Часовой пояс Oracle задавайте через `sessionTimeZone`.
- `queryId` задаёт идентификатор запроса для журналов и ошибок базы данных.
- `errorEnvelopeKeys` задаёт имена полей результата с ошибкой или отключает его
  распознавание для вызова. См.
  [Ошибки в результатах базы данных](#ошибки-в-результатах-базы-данных).

## Уведомления

Задержки восстановления задаются целыми миллисекундами. Для `retryDelayMs`
допустим диапазон `0..2_147_483_647`, для `retryAfterMaxDelayMs` —
`100..2_147_483_647`. Недопустимое значение приводит к `RangeError` при
регистрации подписки. Нижняя граница `retryAfterMaxDelayMs` оставляет паузу
между сериями попыток, когда счётчик сбрасывается.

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

Адаптер передаёт разобранный JSON, исходную строку при ошибке разбора или `{}`
при пустом содержимом. Подписки используют выделенные соединения, периодические
проверки состояния и контролируемое восстановление после потери соединения.
Допустимые имена каналов без кавычек приводятся к нижнему регистру. В кавычках
исходный регистр сохраняется. Данные уведомления передаются в обработчик даже
при совпадении их структуры с результатом процедуры с ошибкой.

### Уведомления об изменениях Oracle CQN

При использовании node-oracledb 6 или 7 для CQN нужны режим Thick и привилегия
`CHANGE NOTIFICATION`. Включите Thick через `libraryPath` или вызовите
`oracledb.initOracleClient()` перед `initDatabase()`. В Thin `makeNotify()`
отклоняет промис до открытия соединения для подписки.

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

Oracle сам создаёт имена подписок. Когда CQN передаёт ROWID изменённых строк,
адаптер повторно читает эти строки и передаёт их обработчику. Повторный запрос
сохраняет список столбцов и условие отбора. Для предсказуемого чтения по ROWID
запрос CQN должен быть `SELECT` по одной таблице с необязательным псевдонимом и
`WHERE`. Соединения таблиц, операции над множествами, группировка, сортировка и
подзапросы отклоняются до создания соединения. Библиотека проверяет подписки и
восстанавливает их после снятия регистрации CQN, завершения сеанса, ошибок или
незаметной потери соединения. Повторно прочитанные строки передаются в
обработчик, даже если их столбцы похожи на результат процедуры с ошибкой.

Значение по умолчанию `clientInitiated: true` требует Oracle Database и Oracle
Client 19.4 или новее. Для подписки с подключением по инициативе сервера задайте
`clientInitiated: false`. Укажите `cqnPort`, если вашей установке нужен порт для
обратного подключения базы данных.

При проверке драйвера на Oracle Database Free 23.26.0, node-oracledb 7.0.0 и
Instant Client 23.26.2 в режиме Thick были открыты две подписки на одну таблицу
с подключением по инициативе клиента. Отписка от одной удалила обе регистрации в
базе и остановила доставку по второй подписке.

### Динамическое обновление метаданных процедур

Динамическое обновление включается при выполнении всех условий.

- Задано `packagesSettings`.
- Список `packagesSettings.packages` содержит хотя бы один пакет или схему.
- `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` равно `true`.

Каждое уведомление с именем настроенной схемы или пакета запускает перезагрузку
его метаданных. Имена полей уведомления сопоставляются без учёта регистра.
Некорректные уведомления пропускаются с предупреждением, а имена вне
настроенного списка пропускаются без предупреждения. Запрос или триггер на
стороне базы данных определяет, какие операции DDL отправляют уведомление.

В PostgreSQL библиотека подписывается на `db_object_event`, если канал не
переопределён через `listenEventName`. Передавайте объект JSON с именем схемы в
строковом поле `object`. Остальные поля, например `event`, игнорируются. После
изменения схемы, которое затрагивает сигнатуры процедур, можно выполнить
следующую команду.

```sql
SELECT pg_notify('db_object_event', json_build_object('object', 'billing')::text);
```

В Oracle запрос по умолчанию отслеживает строки с `ACTION='REPLACE'` и
`TYPE='PACKAGE'` в `SOLUTION_ROOT.DB_OBJECT_LOG`. Эта таблица существует только
в установках с таким журналом. Задайте `metadataNotificationSql` для своего
источника событий или для отслеживания других действий. Oracle читает строковый
столбец `NAME` из каждой изменённой строки. В режиме Thin вызов `initDatabase()`
загружает метаданные один раз, записывает предупреждение об отключённом
обновлении и продолжает работу без подписки.

`packagesSettings.procedureMetadataSql` и
`packagesSettings.metadataNotificationSql` принимают доверенный SQL, заданный
разработчиком. Используйте постоянный запрос или собирайте его только из
проверенных констант. Пользовательский ввод в эти настройки передавать нельзя.

`packagesSettings.procedureMetadataSql` позволяет заменить запрос метаданных в
обеих базах. SQL должен содержать `:PACKAGE_NAME` и возвращать столбцы,
совместимые с `IProcedureArgumentBase` после преобразования из snake_case в
camelCase. Нужны `procedure_name`, `argument_name`, `argument_type`, `order`,
`mode` и необязательный `size`. Для перегруженных процедур PostgreSQL требуется
`specific_name`. Для Oracle рекомендуется вернуть `owner`, `subprogram_id` и
`overload`. Неоднозначные перегрузки отклоняются. В `mode` допустимы `IN`, `OUT`
и `INOUT`/`IN/OUT`. `order` и `size` должны быть целыми числами. Встроенный
запрос выбирает не больше `maxMetadataRows + 1` строк, чтобы обнаружить
превышение лимита. Библиотека отклоняет результат пользовательского запроса при
превышении лимита. Для источника без ограничения объёма задайте предел строк на
стороне базы данных.

`packagesSettings.metadataNotificationSql` заменяет запрос подписки. В
PostgreSQL укажите полную команду `LISTEN ...`. Для Oracle нужен запрос CQN
`SELECT ...` с описанными выше ограничениями. При отсутствующем, пустом или
состоящем из пробелов значении используется запрос адаптера. У непустого
значения удаляются начальные и конечные пробелы.

## Сериализаторы

Чтобы включить стандартные сериализаторы, задайте
`isNeedRegisterDefaultSerializers`.

```ts
const settings = {
  config: {
    // ...
    isNeedRegisterDefaultSerializers: true,
  },
};
```

Стандартные форматы

- `DATE` использует `yyyy-MM-dd HH:mm:ss` с точностью до целых секунд.
- `TIMESTAMP` использует `yyyy-MM-dd HH:mm:ss.SSS` с точностью до миллисекунд.
- `TIMESTAMP_TZ` использует UTC `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`.
- `TIMESTAMP_LTZ` использует UTC `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`.

Стратегии даты и времени принимают `Date` драйвера или строку строгого формата
SQL/ISO. Строка с часовым поясом должна содержать `Z` либо числовое смещение.
Дробные секунды проверяются с точностью до наносекунд, а результат JavaScript
нормализуется до миллисекунд. При учёте перехода на летнее время и
преобразовании смещений используются заданное смещение или часовой пояс сеанса.
Неоднозначные значения времени без часового пояса отклоняются при обработке
временных меток с часовым поясом.

Регистрация и удаление пользовательских сериализаторов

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

Каждая стратегия получает `{ serializerType, value, context? }`. В `context`
могут быть источник `source` (`fetch`, `scalar-out` или `manual`), СУБД, имя
столбца или выходного параметра и нативный тип в базе. При `null` или
`undefined` стратегия не вызывается, возвращается `null`.

Поддерживаются ключи `DATE`, `TIMESTAMP`, `TIMESTAMP_TZ`, `TIMESTAMP_LTZ`,
`BOOLEAN`, `CHAR`, `VARCHAR`, `JSON`, `BINARY` и `XML`. `setSerializer()` и
`deleteSerializer()` отклоняют параметры, переданные не объектом, и неизвестные
ключи, в том числе унаследованные имена вроде `toString`. Для регистрации нужна
функция. Удаление допустимого ключа без зарегистрированной стратегии не меняет
реестр. Для регистрации `XML` в Oracle нужен node-oracledb 6.3.0 или новее.

`serializerReadOnlyMapping` возвращает неизменяемый снимок. Попытки вызвать его
`set`, `delete` или `clear` приводят к ошибке. Повторное чтение возвращает тот
же снимок до изменения реестра. Старые снимки сохраняют своё содержимое.

Где применяются стратегии

- У каждого экземпляра библиотеки свой реестр. Драйвер PostgreSQL использует
  обработчики типов в пулах экземпляра. Стратегия `JSON` применяется к JSON и
  JSONB. При её удалении восстанавливаются оба стандартных обработчика.
- DataSource Oracle задаёт объектный формат результата отдельно для каждого
  выполнения и подключает обработчик чтения для запросов приложения. Для
  самостоятельных потребителей node-oracledb сохраняется глобальное значение
  `oracledb.outFormat`.
- Для чтения системного каталога, синхронизации схемы и анализа метаданных
  миграций оба драйвера используют исходные результаты. Обычные запросы
  DataSource и ORM продолжают применять стратегию регистра и сериализаторы
  экземпляра.

В Oracle стратегия `CHAR` обрабатывает `CHAR` и `NCHAR`, а `VARCHAR` —
`VARCHAR2` и `NVARCHAR2`. Это относится к столбцам запросов и REF CURSOR,
скалярным выходным параметрам и поддерживаемым полям `RECORD`. Скалярные
выходные значения `BOOLEAN` и значения метаданных с меткой `PL/SQL BOOLEAN`
обрабатывает стратегия `BOOLEAN`. `BINARY` применяется к столбцам `RAW` и `BLOB`
и скалярному выходу этих типов. Значение `BLOB` поступает в стратегию как
`Buffer`.

Обработчик чтения Oracle применяет преобразование регистра и сериализацию один
раз к каждой строке REF CURSOR, как и для обычного запроса. При отсутствии
подходящих метаданных столбцов строки курсора возвращаются в исходном виде с
предупреждением. При ошибке чтения освобождаются дескрипторы LOB, обнаруженные в
прочитанных строках.

Оба адаптера отклоняют вызовы `call()` и `callSqlTransaction()` при совпадении
исходных имён столбцов или имён после преобразования регистра. Это относится и к
запросам без строк. Используйте разные псевдонимы столбцов. При обращении через
DataSource, EntityManager, репозитории, QueryBuilder и потоковое чтение
обнаруженный конфликт записывается как предупреждение и результат возвращается.
Для этой проверки в Oracle нужен node-oracledb 6.9.0 или новее. Ранние версии
драйвера используют свой обычный порядок именования столбцов без проверки
библиотеки. При наличии метаданных всех столбцов Oracle Thin сохраняет ключи
результата при повторных исполнениях одной инструкции.

`DateFormatter.convertTimeZone()` по умолчанию включает числовое смещение,
например `2024-01-02T03:00:00.000+03:00`. Сериализаторы UTC сохраняют формат с
`Z`.

## Интеграция с NestJS

Для **NestJS 12** установите в приложении одинаковые версии `@nestjs/common`
и `@nestjs/core`, начиная с 12.0.1. Используйте Node.js от 20.19 в ветке 20.x,
от 22.12 в ветке 22.x или ветку 24.x. Для CommonJS нужна
[поддержка `require(esm)`](https://docs.nestjs.com/migration-guide).

Для строгой проверки типов `typeorm-procedure-kit/nestjs` с NestJS 12
в приложении CommonJS задайте `NodeNext` для `module` и `moduleResolution`.
В ESM работают оба режима TypeScript, `Node16` и `NodeNext`.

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

Асинхронная конфигурация

```ts
TypeOrmProcedureKitNestModule.forRootAsync({
  isGlobal: true,
  useFactory: async (): Promise<IModuleConfig> => ({
    logger: { module: new Logger('TypeOrmProcedureKit') },
    config,
  }),
});
```

Для синхронной конфигурации передайте `true` вторым аргументом `forRoot()`,
чтобы сделать модуль глобальным. Сервис NestJS инициализирует базу данных в
`onModuleInit()` и вызывает `destroy()` при завершении приложения.

В приложении NestJS вызовите `app.enableShutdownHooks()` и оставьте
`isRegisterShutdownHandlers` выключенным. При двух обработчиках процесса один
может завершить его до освобождения ресурсов других провайдеров NestJS.

Точка входа NestJS также экспортирует декораторы для внедрения отдельных методов
и отложенного доступа к DataSource.

| Декоратор                       | Вызываемый метод                             |
| ------------------------------- | -------------------------------------------- |
| `@InjectCallProcedure()`        | `TypeOrmProcedureKit.call()`                 |
| `@InjectCallSql()`              | `TypeOrmProcedureKit.callSqlTransaction()`   |
| `@InjectGetDataSource()`        | `() => TypeOrmProcedureKit.dataSource`       |
| `@InjectMakeNotify()`           | `TypeOrmProcedureKit.makeNotify()`           |
| `@InjectUnlistenNotify()`       | `TypeOrmProcedureKit.unlistenNotify()`       |
| `@InjectSetSerializer()`        | `TypeOrmProcedureKit.setSerializer()`        |
| `@InjectDeleteSerializer()`     | `TypeOrmProcedureKit.deleteSerializer()`     |
| `@InjectDeleteAllSerializers()` | `TypeOrmProcedureKit.deleteAllSerializers()` |

## Встроенный TypeORM-совместимый API

Точка входа `typeorm-procedure-kit/typeorm` экспортирует декораторы, DataSource,
EntityManager, репозитории, построители запросов и связанные типы. Среда
исполнения основана на поддерживаемом форке TypeORM для Oracle и PostgreSQL.
Базовая версия 0.3.28 определена по манифесту на момент исходного импорта.
[Происхождение и сопровождение форка](TYPEORM_FORK.md)

Используйте документированные точки импорта. В тегированных шаблонах SQL
скалярные значения параметризуются автоматически. `SqlTagUtils` отклоняет
функции, возвращающие текст SQL. Для проверенных доверенных SQL-фрагментов
используйте `unsafeRawSql()`, для динамических идентификаторов —
`sqlIdentifier()`, для списков параметров — `sqlParameterList()`. Функция,
возвращающая непустой массив, разворачивает его в список параметров.

Изменения во встроенном API

- Более строгая типизация репозиториев, построителей запросов и EntityManager.
- Метаданные сущностей учитывают параметры типов в большем числе операций.
- Типы `FindOptionsWhere`, `DeepPartial` и `QueryPartialEntity` согласованы со
  структурой сущностей пакета.
- `EntityMetadata.propertiesMap` хранит пути свойств TypeORM, включая связи, а
  `EntityMetadata.databasePropertiesMap` хранит имена столбцов базы данных с
  учётом `@Column({ name })` и стратегии именования.
- Значение по умолчанию `identifierQuoting: 'disabled'` отключает кавычки вокруг
  физических имён баз, схем, таблиц и столбцов. Сгенерированные псевдонимы
  заключаются в кавычки. Чтобы включить кавычки, задайте
  `identifierQuoting: 'enabled'` в конфигурации библиотеки или DataSource либо
  вызовите `setIdentifierQuoting('enabled')` для одного построителя запросов.
  `escape(name)` всегда явно заключает имя в кавычки.

При синхронизации Oracle физические имена создаются в кавычках. Для таблиц и
столбцов со смешанным или нижним регистром, созданных таким способом, включите
`identifierQuoting: 'enabled'` в QueryBuilder. Имена без кавычек Oracle
разрешает в верхнем регистре.

## Декораторы расширения TypeORM

Точка входа `typeorm-procedure-kit/typeorm-extend` экспортирует:

- `ExtendEntity`
- `ExtendColumn`
- `ExtendPrimaryColumn`
- `ExtendPrimaryGeneratedColumn`
- `AbstractTypeormRepository`

Общая базовая сущность

```ts
import { Entity, PrimaryColumn } from 'typeorm-procedure-kit/typeorm';

@Entity()
export abstract class UserBase {
  @PrimaryColumn()
  public abstract readonly id: number;
}
```

Варианты для конкретных СУБД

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

`ExtendColumn` меняет ограничение уникальности при явной передаче `unique`.
Ограничения по нескольким столбцам или выражениям сохраняются. Унаследованное
ограничение `UNIQUE` на один столбец применяется один раз. Попытка снять
унаследованное ограничение только у дочерней сущности приводит к ошибке до
изменения метаданных. Для такой модели оставьте в базовой сущности общие поля и
задайте `UNIQUE` в конкретной сущности. Собственное ограничение `UNIQUE` на один
столбец можно снять через `unique: false`.

Вспомогательный класс репозитория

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

`propertyPaths` строится по метаданным сущности и содержит пути свойств TypeORM
с учётом связей. Используйте его в выражениях QueryBuilder, например `where`,
`leftJoin`, `orderBy`, `take` и `skip`. К полям связанных сущностей можно
обратиться через точку. Например, `propertyPaths.additionalMessage.isDeleted`
даёт `additionalMessage.isDeleted`.

`property` содержит пути столбцов базы данных, совместимые с
`EntityMetadata.databasePropertiesMap`. Используйте его во фрагментах SQL, где
нужны физические имена. Поля связанных сущностей можно читать через точку для
псевдонимов в соединениях. Например, `property.additionalMessage.isDeleted` даёт
`IS_DELETED`.

Эти структуры обеспечивают прямой типизированный доступ к сопоставленным
столбцам и связям. Их структура следует метаданным ORM. Столбцы JSON и массивов
представлены строками с именами столбцов. Циклическая связь заканчивается
конечным путём или пропущенной записью.

Для кода, который ожидал пути QueryBuilder в `property` или имена столбцов в
`databaseProperty`, это несовместимое изменение. Перенесите выражения
QueryBuilder на `propertyPaths`, а обращения к физическим именам в SQL — на
`property`.

## Доступ к EntityManager и DataSource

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

`getEntityManager()` принимает `master` или `slave`. Если запросить `slave` без
настроенной реплики, библиотека запишет предупреждение и использует основное
соединение.

## Завершение работы

При остановке приложения вызовите `destroy()`.

```ts
await db.destroy();
```

`destroy()` отменяет подписки, закрывает пул DataSource и очищает кэши процедур
и имён. Если часть ресурсов освободить не удалось, промис отклоняется с
`AggregateError`. Повторный вызов `destroy()` во время остановки или после неё
возвращает промис первого вызова. Одновременные вызовы `initDatabase()` также
разделяют один промис выполняющейся инициализации.

После начала остановки операции, возвращающие промисы, включая `call()`,
`callSqlTransaction()`, `makeNotify()` и `getEntityManager()`, отклоняются с
`TypeOrmProcedureKit is shutting down or destroyed`. Синхронные операции,
например чтение свойства `dataSource`, выбрасывают исключение.

Задайте `isRegisterShutdownHandlers: true` для автоматической регистрации
обработчиков сигналов или вызовите `db.registerShutdownHandlers()`. Обработчики
предназначены для самостоятельного процесса. После освобождения ресурсов
исходный сигнал отправляется повторно. Второй сигнал во время освобождения
ресурсов обрабатывается по стандартным правилам Node.js. Если жизненным циклом
управляет фреймворк, вызывайте `destroy()` из его обработчика завершения.

## Частые вопросы

### Как прочитать курсор процедуры?

В Oracle объявите `OUT SYS_REFCURSOR`, чтобы библиотека связала этот параметр. В
PostgreSQL параметр `INOUT refcursor` может использовать имя портала, созданное
библиотекой. Для чистого `OUT refcursor` присвойте имя портала перед открытием.
В `result.rows` доступны все строки, а в `result.outBinds` результат каждого
курсора сохранён под именем аргумента. См. быстрый старт для
[Oracle](#быстрый-старт-для-oracle) и
[PostgreSQL](#быстрый-старт-для-postgresql).

### Как вызвать функцию PostgreSQL?

Выполните SQL-запрос, например
`db.callSqlTransaction('SELECT billing.invoice_total(:customer_id)', { customer_id: 42 })`.
API процедур выполняет `CALL`.

### Почему аргумент процедуры получил значение NULL?

Используйте имя аргумента из базы данных в нижнем регистре, с префиксом `p_` или
без него. Для `p_customer_id` подойдёт `customer_id`. При передаче экземпляра
класса скопируйте унаследованные значения в собственные свойства. См.
[Связывание аргументов](#связывание-аргументов).

### Нужен ли Oracle Instant Client?

Хранимые процедуры и параметризованный SQL можно выполнять в режиме Thin без
Instant Client. Для [CQN](#уведомления-об-изменениях-oracle-cqn) установите
Oracle Client и включите режим Thick.

### Можно ли использовать библиотеку вместе с оригинальным TypeORM в одном процессе?

Совместная работа с оригинальным `typeorm` или `@nestjs/typeorm` в одном
процессе не поддерживается и не проверяется. Используйте сущности и декораторы
из `typeorm-procedure-kit/typeorm`. См. [документацию форка](TYPEORM_FORK.md).

### Как настроить библиотеку в NestJS?

Импортируйте `TypeOrmProcedureKitNestModule.forRoot()` или `forRootAsync()` из
`typeorm-procedure-kit/nestjs`. Сервис использует обработчики жизненного цикла
NestJS для запуска и остановки. Вызовите `app.enableShutdownHooks()` и оставьте
`isRegisterShutdownHandlers` выключенным. См.
[Интеграция с NestJS](#интеграция-с-nestjs).

### Как обновить метаданные после изменения процедуры?

Установите `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` в `true` и
настройте уведомление базы данных с именем изменённой схемы или пакета. Формат
сообщения PostgreSQL и запрос Oracle CQN описаны в разделе
[Динамическое обновление метаданных процедур](#динамическое-обновление-метаданных-процедур).

## Частые ошибки

- При `TypeOrmProcedureKit is not initialized` дождитесь `initDatabase()` перед
  использованием методов.
- При `Procedure packages are not configured` добавьте `config.packagesSettings`
  перед вызовом `call()`.
- При `Procedure or package with name '...' not found` проверьте формат имени,
  `procedureObjectList` и доступ к метаданным.
- При
  `Payload for call procedure must be an object or array or undefined or null`
  замените скалярный аргумент на объект, массив, `undefined` или `null`.
- При `Conflicting Oracle procedure payload keys: "amount" and "p_amount"`
  передайте аргумент только под одним именем. PostgreSQL сообщает ту же ошибку с
  названием своего адаптера.
- При `Raw SQL placeholder :id has no value in params; supplied keys: none`
  добавьте собственный ключ для параметра. В сообщении выводятся только имена
  ключей.
- При `Unsafe SQL identifier for ...` проверьте допустимость имени процедуры,
  курсора или канала уведомлений.

### Ошибки в результатах базы данных

Библиотека распознаёт ошибку базы данных в строке, когда в ней есть поле кода
(`error_code`, `err_code`, `errorCode` или `errCode`), поле текста
(`error_text`, `err_text`, `errorText` или `errText`) и код ошибки. Ноль, строка
из нулей, пустое или отсутствующее значение означают успех. В массиве
проверяется первая строка, если она единственная или если набор её ключей
отличается от набора ключей второй строки. Библиотека также проверяет свойства
верхнего уровня `outBinds`. Вложенные объекты и данные уведомлений из этой
проверки исключены.

Если такие имена используются для обычных данных, измените список ключей в
параметрах выполнения или передайте пустой список для отключения проверки в этом
вызове.

```ts
const rows = await db.callSqlTransaction(
  'SELECT error_code, error_text FROM import_log',
  {},
  { errorEnvelopeKeys: { errorCodeKeys: [] } }
);
```

Исключение базы данных откатывает транзакцию. Ошибка, которую процедура вернула
в результате, проверяется после фиксации. Если библиотека отклонит вызов по этой
проверке, записи уже могут быть зафиксированы.

## Участие в разработке

Локальные проверки и ручное измерение скорости материализации описаны в
[CONTRIBUTING.md](../CONTRIBUTING.md). Вопросы по использованию можно задать в
[GitHub Discussions](https://github.com/PaulBudanov/typeorm-procedure-kit/discussions).

## Лицензия

[MIT](../LICENSE.md).
