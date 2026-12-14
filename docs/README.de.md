# typeorm-procedure-kit

Rufen Sie gespeicherte Prozeduren in Oracle-PL/SQL-Paketen und PostgreSQL-Schemas aus Node.js und TypeScript über ihren Namen auf. Beim Start liest das Kit die Argumentmetadaten der konfigurierten Prozeduren. Übergeben Sie Argumente nach Namen oder Position. Als Ergebnis erhalten Sie REF-CURSOR-Zeilen und `OUT`-Werte in einfachen Objekten.

Das Kit führt auch parametrisiertes SQL in Transaktionen aus, empfängt Benachrichtigungen über Datenbankänderungen und enthält ein NestJS-Modul sowie ein TypeORM-kompatibles ORM für Oracle und PostgreSQL.

<p align="center">
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="npm-Version" src="https://img.shields.io/npm/v/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Monatliche npm-Downloads" src="https://img.shields.io/npm/dm/typeorm-procedure-kit?color=cb3837&logo=npm"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="TypeScript-Typen enthalten" src="https://img.shields.io/npm/types/typeorm-procedure-kit?color=3178c6&logo=typescript"></a>
  <a href="https://www.npmjs.com/package/typeorm-procedure-kit"><img alt="Node.js-Versionen" src="https://img.shields.io/node/v/typeorm-procedure-kit?color=339933&logo=node.js"></a>
  <a href="../LICENSE.md"><img alt="Lizenz" src="https://img.shields.io/npm/l/typeorm-procedure-kit?color=0ea5e9"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="CI-Workflow" src="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml/badge.svg"></a>
  <a href="https://github.com/PaulBudanov/typeorm-procedure-kit/actions/workflows/tests.yml"><img alt="Sicherheitsprüfungen mit CodeQL und npm audit" src="https://img.shields.io/badge/security-CodeQL%20%2B%20npm%20audit-2563eb?logo=github"></a>
  <a href="https://socket.dev/npm/package/typeorm-procedure-kit"><img alt="Paketbewertung bei Socket" src="https://socket.dev/api/badge/npm/package/typeorm-procedure-kit"></a>
  <a href="#unterstützte-versionen"><img alt="Oracle und PostgreSQL" src="https://img.shields.io/badge/databases-Oracle%20%7C%20PostgreSQL-336791"></a>
  <a href="#nestjs-integration"><img alt="NestJS 10, 11 und 12" src="https://img.shields.io/badge/NestJS-10%20%7C%2011%20%7C%2012-e0234e?logo=nestjs"></a>
</p>

## Übersetzungen

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md)

## Inhalt

- [Funktionen](#funktionen)
- [Unterstützte Versionen](#unterstützte-versionen) und [Installation](#installation)
- [Schnellstart](#schnellstart) für [PostgreSQL](#schnellstart-mit-postgresql) und [Oracle](#schnellstart-mit-oracle)
- [Upgrade auf v4](#upgrade-auf-v4)
- [Konfiguration](#konfiguration) und [unterstützte Datenbanken](#unterstützte-datenbanken)
- [Gespeicherte Prozeduren](#gespeicherte-prozeduren) und [SQL-Transaktionen](#transaktionen-mit-direktem-sql)
- [Benachrichtigungen](#benachrichtigungen) und [Serialisierer](#serialisierer)
- [NestJS-Integration](#nestjs-integration) und [mitgeliefertes ORM](#mitgelieferte-typeorm-kompatible-api)
- [Häufige Fragen](#häufige-fragen) und [häufige Fehler](#häufige-fehler)

## Funktionen

- **Gespeicherte Prozeduren nach Namen aufrufen.** `db.call('billing.find_invoices', { customer_id: 42 })` bindet die Argumente anhand der Metadaten der Prozedur.
- **Cursorzeilen und `OUT`-Werte lesen.** Oracle-`SYS_REFCURSOR`- und PostgreSQL-`refcursor`-Argumente liefern Zeilen. Cursorzeilen und weitere `OUT`-/`IN OUT`-Werte stehen getrennt in `outBinds` zur Verfügung.
- **Strukturierte Werte binden.** Für PL/SQL-`RECORD`-Argumente aus einer Oracle-Paketspezifikation und für benannte PostgreSQL-Verbundtypen verwenden Sie einfache Objekte.
- **Parametrisiertes SQL ausführen.** `db.callSqlTransaction()` akzeptiert in beiden Datenbanken benannte Platzhalter. Für Transaktionen und Fehler gelten dieselben Regeln wie für Prozeduraufrufe.
- **Änderungen überwachen.** PostgreSQL `LISTEN/NOTIFY` und Oracle Continuous Query Notification (CQN) im Thick-Modus nutzen dedizierte Verbindungen mit Zustandsprüfungen und Wiederherstellung. Benachrichtigungen können die Prozedurmetadaten aktualisieren.
- **NestJS und das mitgelieferte ORM verwenden.** Das Paket enthält ein NestJS-Modul, einen [auf TypeORM 0.3.28 basierenden Fork](TYPEORM_FORK.md) und Dekoratoren für datenbankspezifische Entitätsvarianten. ESM, CommonJS und TypeScript-Deklarationen sind enthalten. Für Veröffentlichungen auf npm ist ein Herkunftsnachweis konfiguriert.

## Einsatzbereich

Das Kit eignet sich für Node.js- oder NestJS-Dienste, die vorhandene Oracle- oder PostgreSQL-Prozeduren aufrufen und eine einheitliche API für Argumente, Cursorergebnisse und die Schreibweise von Ausgabeschlüsseln benötigen. Mit datenbankspezifischen Entitätsvarianten kann dieselbe API in Installationen mit beiden Datenbanken verwendet werden.

## Umfang und Einschränkungen

- Das mitgelieferte ORM unterstützt Oracle und PostgreSQL. `call()` lädt Oracle-Prozeduren aus PL/SQL-Paketen im aktuellen Schema und PostgreSQL-Prozeduren aus den konfigurierten Schemas. Verwenden Sie für Datenbankfunktionen [direktes SQL](#transaktionen-mit-direktem-sql).
- Jeder Aufruf von `call()` oder `callSqlTransaction()` verwendet eine eigene Transaktion. Fassen Sie mehrere Anweisungen mit der Transaktions-API der mitgelieferten DataSource zusammen.
- Geben Sie die TypeScript-Typen für Zeilen, Eingaben und Ausgaben selbst an. Das Kit liest beim Start die Metadaten der Datenbank.
- Unter [Gespeicherte Prozeduren](#gespeicherte-prozeduren) stehen die unterstützten strukturierten Argumente. Die Voraussetzungen für den Thick-Modus stehen unter [Oracle CQN](#oracle-continuous-query-notification).
- Das mitgelieferte ORM enthält Laufzeit-APIs für Schema und Migrationen. Details zur CLI und zur Kompatibilität mit Upstream finden Sie in der [Dokumentation zur Wartung des Forks](TYPEORM_FORK.md).

## Vergleich

| Aufgabe                | `oracledb` oder `pg` direkt                                                                                                                              | Upstream-TypeORM                              | `typeorm-procedure-kit`                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Prozedur aufrufen      | PL/SQL-Block oder `CALL`-Anweisung schreiben und Bindungswerte angeben                                                                                   | Anweisung über `DataSource.query()` ausführen | Name und Argumente an `db.call()` übergeben                                                       |
| Cursorergebnisse lesen | Oracle liefert ein ResultSet, das gelesen und geschlossen werden muss. PostgreSQL verwendet `FETCH` mit einem benannten Portal in derselben Transaktion. | Cursor-API der jeweiligen Datenbank verwenden | Zusammengeführte Zeilen in `result.rows` und einzelne Cursorergebnisse in `result.outBinds` lesen |
| ORM                    | Treiber stellen Datenbank-APIs bereit                                                                                                                    | Eigene Laufzeit und CLI von TypeORM           | Mitgelieferte Laufzeit auf Basis von TypeORM 0.3 mit Adaptern für Oracle und PostgreSQL           |

## Unterstützte Versionen

| Komponente                   | Voraussetzung                                                                                               | Prüfungen im Repository                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Node.js                      | `>=20`                                                                                                      | CI-Matrix für 20, 22 und 24                               |
| PostgreSQL-Treiber `pg`      | `^8.5.1`                                                                                                    | Integrationstests mit 8.x aus der Lockdatei               |
| Oracle-Treiber `oracledb`    | `^6.0.0 \|\| ^7.0.0`                                                                                        | Oracle-Integrationstests mit 7.x im Thin- und Thick-Modus |
| `@nestjs/common` (optional)  | `^10.4.16 \|\| ^11.0.16 \|\| ^12.0.1`                                                                       | Pakettests mit NestJS 10, 11 und 12                       |
| `pg-query-stream` (optional) | `^4.12.0`                                                                                                   | PostgreSQL-Streaming-APIs                                 |
| PostgreSQL                   | Prozeduren ab Version 11, reine `OUT`-Parameter ab Version 14                                               | Integrationstests mit PostgreSQL 16                       |
| Oracle Database              | PL/SQL-`RECORD`-Argumente ab 12.1. Clientinitiierte CQN benötigt Oracle Database und Oracle Client ab 19.4. | Integrationstests mit Oracle Database Free 23.26          |

Wir erstellen das Paket mit TypeScript 7 und prüfen die veröffentlichten Typdeklarationen mit TypeScript 6 und 7.
Die veröffentlichten ESM- und CommonJS-Builds verwenden ES2022 als Ziel. Aktivieren Sie TypeScript-Dekoratoren, wenn Sie Entitätsdekoratoren verwenden. Installieren Sie `@nestjs/core`, wenn Ihre Anwendung NestJS verwendet.

## Installation

Installieren Sie das Kit zusammen mit dem Treiber Ihrer Datenbank.

PostgreSQL

```bash
npm install typeorm-procedure-kit pg
```

Oracle

```bash
npm install typeorm-procedure-kit oracledb@7
```

Installieren Sie `pg-query-stream`, wenn Sie PostgreSQL-Streaming-APIs wie `SelectQueryBuilder.stream()` oder `QueryRunner.stream()` verwenden.

```bash
npm install pg-query-stream
```

## Schnellstart

Führen Sie das SQL mit dem Datenbankkonto aus, mit dem sich Ihre Anwendung verbindet. Die Beispiele legen eine Rechnung für Kunde 42 an und lesen sie aus. Verwenden Sie ein neues Entwicklungsschema und setzen Sie die Verbindungsdaten Ihrer Datenbank ein.

### Schnellstart mit PostgreSQL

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

Für das weggelassene `INOUT refcursor`-Argument vergibt das Kit einen Portalnamen. Es liest die Zeilen und schließt das Portal innerhalb derselben Transaktion.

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

### Schnellstart mit Oracle

Führen Sie die Paketdefinitionen in SQL\*Plus, SQLcl oder einem anderen Client aus, der `/` als Trennzeichen für PL/SQL-Anweisungen unterstützt.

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

`master.database` gibt den Oracle-Servicenamen an. Das Kit bindet `OUT SYS_REFCURSOR` und das skalare `OUT`-Argument anhand der Paketmetadaten.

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

## Importpfade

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

| Importpfad                             | Verwendung                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `typeorm-procedure-kit`                | `TypeOrmProcedureKit`, öffentliche Typen, Konstanten und Hilfsfunktionen                         |
| `typeorm-procedure-kit/nestjs`         | NestJS-Modul, Dienst und Dekoratoren zur Methodeninjektion                                       |
| `typeorm-procedure-kit/typeorm`        | Mitgelieferte TypeORM-kompatible Dekoratoren, DataSource, Repositorys und QueryBuilder           |
| `typeorm-procedure-kit/typeorm-extend` | Dekoratoren für erweiterte Entitätsmetadaten und datenbankspezifische Repository-Hilfsfunktionen |

Importieren Sie für Entitäten, die dieses Paket verwaltet, die TypeORM-APIs aus `typeorm-procedure-kit/typeorm`. Damit verwenden Sie dieselbe TypeORM-kompatible API wie das Paket intern.

## Migration von TypeORM

Beginnen Sie mit dem Austausch der Importe.

```ts
// before
import { Entity, Column } from 'typeorm';

// after
import { Entity, Column } from 'typeorm-procedure-kit/typeorm';
```

Anschließend können Sie die erweiterten Funktionen schrittweise übernehmen.

- Gespeicherte Prozeduren
- Repository-Hilfsfunktionen
- Entitätsvererbung für mehrere Datenbanken
- Benachrichtigungen
- Serialisierung
- Datenbankspezifische Repositorys

Die API bleibt mit TypeORM vertraut und ergänzt den Zugriff auf Oracle und PostgreSQL sowie eine strengere Typisierung.

## Upgrade auf v4

Lesen Sie vor dem Upgrade die [Migrationsanleitung für v4](MIGRATION_V4.md).

- Doppelte Ausgabespaltennamen führen bei `call()` und `callSqlTransaction()` zu einer Ablehnung. Direkte DataSource- und ORM-Abfragen protokollieren eine Warnung und liefern weiterhin Ergebnisse. Bei Oracle setzt diese Prüfung node-oracledb 6.9.0 oder neuer voraus.
- Zwei Aliasnamen für dasselbe Prozedurargument, etwa `amount` und `p_amount`, werden abgelehnt. Kopieren Sie Werte aus DTO-Gettern in eigene Eigenschaften. Bei direktem SQL wird Groß- und Kleinschreibung für Platzhalternamen ignoriert. Für jeden Platzhalter muss eine eigene Eigenschaft vorhanden sein. Ein explizites `undefined` bindet SQL `NULL`.
- Kit-Methoden mit Promise-Rückgabe melden auch Fehler des Lebenszyklus über eine abgelehnte Promise.
- Oracle-Serialisierer werden auch auf unterstützte skalare `OUT`- und `IN OUT`-Argumente angewendet. Die Serialisierer `CHAR` und `VARCHAR` erhalten abgefragte Spalten vom Typ `NCHAR` beziehungsweise `NVARCHAR2`. `BINARY` verarbeitet `BLOB` zusätzlich zu `RAW`. Das Kit setzt das Zeilenformat pro Ausführung auf Objektform und lässt das globale `oracledb.outFormat` unverändert.
- Oracle CQN benötigt den Thick-Modus. Die [dynamische Aktualisierung der Paketmetadaten](#dynamische-aktualisierung-der-paketmetadaten) startet im Thin-Modus ohne Abonnement.
- Der Hauptimport stellt eine explizite API bereit. Ändern Sie die Namen der PostgreSQL-Benachrichtigungstypen zu `INotifyPackageCallbackPostgres` und `IPostgresNotifyRestoreSettings`. Verwenden Sie `ServerError.ensure()`. `ServerError.ENSURE_SERVER_ERROR()` bleibt bis v5 als veralteter Alias verfügbar. Entfernte Exporte sind in der Migrationsanleitung aufgeführt.

Beim Upgrade von v2 hilft die [Migrationsanleitung für v3](MIGRATION_V3.md).

## API-Übersicht

| Aufgabe                                     | API                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| Datenbankzugriff initialisieren             | `new TypeOrmProcedureKit(settings)`, `initDatabase()`                      |
| Gespeicherte Prozedur aufrufen              | `db.call<T>(name, params, options?)`                                       |
| SQL-Transaktion ausführen                   | `db.callSqlTransaction<T>(sql, params?, options?)`                         |
| Benachrichtigungen abonnieren               | `db.makeNotify<T>(options, oracleOptions?)`                                |
| Benachrichtigungen abbestellen              | `db.unlistenNotify(channel)`                                               |
| Serialisierer verwalten                     | `db.setSerializer()`, `db.deleteSerializer()`, `db.deleteAllSerializers()` |
| Auf DataSource oder EntityManager zugreifen | `db.dataSource`, `db.getEntityManager()`                                   |
| Geordnet herunterfahren                     | `db.destroy()`, `db.registerShutdownHandlers()`                            |

## Konfiguration

Jede Einrichtung verwendet ein `IModuleConfig`-Objekt.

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

**Allgemeine Optionen**

- `master` enthält die Zugangsdaten der primären Datenbank.
- `slaves` enthält optionale Lesereplikate für die TypeORM-Replikation.
- `poolSize` bestimmt die Größe des Verbindungspools.
- `appName` gibt den Anwendungsnamen an Treiber weiter, die ihn unterstützen.
- `sessionTimeZone` legt eine validierte Zeitzone für die Datenbanksitzung fest, etwa `UTC`, `Europe/Moscow` oder `+03:00`. Standard ist `UTC`. PostgreSQL übergibt die Zeitzone in den Startoptionen jeder Poolverbindung. Oracle setzt sie über den Sitzungs-Callback des Pools beim Aufbau jeder physischen Verbindung. Wiederverwendete Verbindungen behalten die Einstellung, bis SQL der Anwendung sie ändert.
- `maxQueryExecutionTime` gibt der DataSource einen Schwellenwert für langsame Abfragen. Diese werden protokolliert und laufen weiter.
- `logger.typeormLogLevels` legt die TypeORM-Protokollstufen fest, die über `logger.module` ausgegeben werden. Unterstützt sind `query`, `error`, `schema`, `info`, `warn`, `migration` und `all`.
- `logger.bindingLogMode` steuert die Protokollierung von Bindungswerten. Die sichere Voreinstellung `metadata-only` verbirgt alle Werte. Der weniger strenge Kompatibilitätsmodus `redact-by-name` zeigt Werte an, deren Namen nach seiner Heuristik als unkritisch gelten. `unsafe-values` muss ausdrücklich aktiviert werden und kann Zugangsdaten und personenbezogene Daten offenlegen.
- `queryTimeoutMs` ist ein optionaler Abfrage-Timeout als positive Ganzzahl in Millisekunden. PostgreSQL gibt ihn als `statement_timeout` pro Anweisung an den `pg`-Pool weiter. Oracle setzt ihn auf jeder entnommenen physischen Verbindung als `oracledb`-`connection.callTimeout`. Damit wird jeder Datenaustausch mit der Datenbank einzeln begrenzt. Ungültige Werte, Bruchzahlen und Werte außerhalb des zulässigen Bereichs führen bei der Konfiguration zu einem Fehler.
- `resourceLimits` begrenzt optional die Materialisierung. Sichere Standardwerte sind `maxProcedureRows: 100000`, `maxProcedureBytes: 67108864` (64 MiB), `maxMetadataRows: 10000`, `maxLobBytes: 16777216` (16 MiB), `maxNotificationQueue: 1000` und `maxNotificationRows: 10000` verschiedene Oracle-CQN-ROWIDs pro Ereignis. `maxProcedureBytes` schätzt die logische Größe der Nutzdaten. Der Wert misst weder Heap, Übertragungsvolumen noch Treiberspeicher exakt. Fehlt ein Limit oder ist es `undefined`, gilt sein Standardwert. Andere explizite Werte müssen positive sichere Ganzzahlen sein.
  Bei Oracle begrenzt `maxLobBytes` die skalaren `CLOB`- und `BLOB`-Ausgabebindungen, die das Kit liest. Bei einem `CLOB` zählt es UTF-8-Bytes. LOB-Spalten in SQL-Abfragen und REF-CURSOR-Zeilen liest der Treiber vollständig ein, bevor das Kit sie erhält. Diese Spalten fallen außerhalb des Limits pro LOB.
- `outKeyTransformCase` akzeptiert `camelCase`, `lowerCase` und `snakeCase`. Standard ist `camelCase`.
- `isNeedRegisterDefaultSerializers` aktiviert optional die Standardserialisierer für Zeitwerte. Standard ist `false`.
- `entity` steuert das Laden der Entitäten und die optionale Synchronisierung.
- `migration` steuert das Laden von Migrationen und deren optionale Ausführung beim Start.
- `isRegisterShutdownHandlers` registriert Signalhandler für eigenständige Prozesse. Beim ersten Signal werden die Handler des Kits entfernt, `destroy()` wird abgewartet und dasselbe Signal wird erneut gesendet. Dadurch endet der Prozess wie für dieses Signal vorgesehen.

**PostgreSQL-Optionen**

- `parseInt8AsNumber` ist im PostgreSQL-Konfigurationstyp vorgeschrieben und wird als `parseInt8` an den mitgelieferten Treiber weitergegeben. Mit `true` liest `node-postgres` Werte vom Typ `int8` als JavaScript-Zahlen. Werte über `Number.MAX_SAFE_INTEGER` können an Genauigkeit verlieren. Andernfalls liefert der Treiber Zeichenketten.
- `packagesSettings.listenEventName` ersetzt optional den Kanal `db_object_event` für die Metadatenaktualisierung.

**Oracle-Optionen**

- `libraryPath` gibt optional das Bibliotheksverzeichnis des Oracle Client an. Ist die Option gesetzt, verwendet node-oracledb den Thick-Modus. Sie können auch `oracledb.initOracleClient()` vor `initDatabase()` aufrufen, um einen bereits aktiven Thick-Modus zu verwenden. Konfigurieren Sie unter Linux den Suchpfad für Systembibliotheken und rufen Sie `initOracleClient()` ohne `libDir` auf. [Initialisierung von node-oracledb](https://node-oracledb.readthedocs.io/en/v6.7.2/user_guide/initialization.html)
- Oracle-CQN-Optionen wie `clientInitiated` und das ältere `cqnPort` sind das zweite Argument von `makeNotify()`.

`packagesSettings.packages` enthält die tatsächlichen Paket- oder Schemanamen in Kleinbuchstaben. Die Werte in `procedureObjectList` müssen echte Prozedurnamen wie `billing.find_invoices` sein. Die Schlüssel dienen als Bezeichnungen innerhalb des Konfigurationsobjekts.

`call()` akzeptiert `package.procedure` oder `schema.procedure`. Der Name `procedure` allein genügt, wenn genau ein Paket oder Schema konfiguriert ist.

## Eingebaute Regeln für Groß- und Kleinschreibung

Für native Ergebnisschlüssel und die Spaltennamen des mitgelieferten TypeORM gelten dieselben Regeln. Stellen Sie sie mit `outKeyTransformCase` ein.

| Wert        | Beispiel für einen Datenbankschlüssel | Ausgabeschlüssel |
| ----------- | ------------------------------------- | ---------------- |
| `camelCase` | `USER_ID`, `user_id`, `user id`       | `userId`         |
| `snakeCase` | `USER_ID`, `userId`, `User Id`        | `user_id`        |
| `lowerCase` | `USER_ID`, `User_Id`                  | `user_id`        |

## Unterstützte Datenbanken

| Datenbank  | Funktionen des Adapters                                     |
| ---------- | ----------------------------------------------------------- |
| PostgreSQL | Prozedurmetadaten, direktes SQL, LISTEN/NOTIFY und ORM-APIs |
| Oracle     | Paketmetadaten, direktes SQL, CQN und ORM-APIs              |

## Gespeicherte Prozeduren

```ts
const result = await db.call<InvoiceRow>('billing.find_invoices', {
  customer_id: 42,
});

console.log(result.rows);
console.log(result.outBinds);
```

`initDatabase()` lädt die Prozedurmetadaten aus den konfigurierten Datenbankpaketen oder Schemas. Das Datenbankkonto braucht Leserechte für deren Metadaten. Für `call()` ist `config.packagesSettings` erforderlich.

### Prozedurargumente binden

Als Eingabe akzeptieren Prozeduren Objekte, Arrays, `null` und `undefined`. Einzelne Zeichenketten und Zahlen werden zur Laufzeit abgelehnt. Bei Objekten gilt der kleingeschriebene Argumentname mit oder ohne führendes `p_`. Für `p_customer_id` liest das Kit also `customer_id` oder `p_customer_id`. Die konfigurierte Groß- und Kleinschreibung gilt für die Ausgabeschlüssel. Unbekannte Eingabeschlüssel werden ignoriert. So bleibt `p_customer_id` bei Übergabe von `customerId` unbelegt und erhält SQL `NULL`.

Benannte Argumente stammen aus eigenen Eigenschaften des Objekts. Werden beide Aliasnamen für ein Argument übergeben, meldet das Kit einen Fehler. Ein Wert von `null` gilt als übergeben und bindet SQL `NULL`. Ein Wert von `undefined` gilt als fehlend. Passende geerbte Klassengetter, Methoden oder Prototypeigenschaften werden abgelehnt. Kopieren Sie Getter-Werte ausdrücklich, etwa mit `{ ...dto, amount: dto.amount }`. Eigenschaften von `Object.prototype` wie `toString` und die standardmäßige `constructor`-Eigenschaft einer Klasse werden ignoriert.

Arrays werden nach Position gebunden. Ein fehlendes, auf `null` oder auf `undefined` gesetztes Element bindet SQL `NULL`. Für benannte Argumente wandeln Sie eine `Map` mit `Object.fromEntries(map)` um. Für positionsgebundene Werte aus einem `Set` verwenden Sie `Array.from(set)`. Beide Sammlungstypen werden bei der direkten Übergabe als Eingabeobjekt abgelehnt.

### Strukturierte Argumente binden

Für benannte strukturierte Argumente verwenden Sie einfache Objekte. PL/SQL-`RECORD`-Argumente aus einer Oracle-Paketspezifikation und benannte PostgreSQL-Verbundtypen oder Tabellenzeilentypen unterstützen `IN`, `OUT` und `INOUT`. Deklarierte Felder ohne Eingabewert werden als SQL `NULL` gebunden. Unbekannte oder widersprüchliche Feldnamen werden abgelehnt. Strukturierte Ausgaben erscheinen als einfache Objekte in `outBinds`. `outKeyTransformCase` bestimmt ihre Feldnamen.

Das Binden von Oracle-PL/SQL-`RECORD`-Argumenten erfordert Oracle Database ab Version 12.1. Im Thick-Modus gilt für den Oracle Client mindestens Version 12.1 sowie die Mindestversion des installierten Treibers. node-oracledb 7 setzt Oracle Client ab 19c voraus. Oracle unterstützt skalare `NUMBER`-Werte und numerische Untertypen, `BOOLEAN`, `CHAR`, `NCHAR`, `VARCHAR2`, `NVARCHAR2`, `RAW`, `DATE`, `TIMESTAMP` und seine Varianten mit Zeitzone sowie `CLOB` und `BLOB`. Beim Laden der Oracle-PL/SQL-`RECORD`-Metadaten lehnt das Kit LOB-Felder einschließlich `CLOB` und `BLOB` ab.

Verschachtelte strukturierte Werte und Arrays strukturierter Werte werden nicht unterstützt. Bei Oracle sind Sammlungen wie Index-by-Tables, VARRAYs und verschachtelte Tabellen sowie Objekttypen, anonyme oder lokale Records und `%ROWTYPE` ausgeschlossen. Skalare Bindungen etwa vom Typ `NCLOB`, `BFILE`, `LONG`, `ROWID`, `JSON`, `VECTOR`, `XMLTYPE` oder Intervalltypen werden ebenfalls abgelehnt. Bei PostgreSQL sind dynamische PL/pgSQL-`RECORD`-Argumente und anonyme `ROW(...)`-Werte ausgeschlossen. Unterstützte Arrays skalarer Werte werden als native Arrays an den Treiber weitergegeben.

### Cursorzeilen und Ausgabebindungen lesen

Ein erfolgreicher Aufruf von `call()` liefert ein `IProcedureResult`.

```ts
interface IProcedureResult<TRow, TOut extends Record<string, unknown>> {
  rows: Array<TRow>;
  outBinds: TOut;
}
```

`rows` führt alle REF-CURSOR-Zeilen in der Reihenfolge der Prozedurmetadaten zusammen. `outBinds` enthält jeden Cursor und jeden skalaren `OUT`-/`INOUT`-Wert unter dem mit `outKeyTransformCase` gebildeten Schlüssel. Prozeduren mit ausschließlich skalaren Ausgaben liefern ein leeres `rows`-Array. `callSqlTransaction()` liefert das Zeilenarray weiterhin direkt.

Bei PostgreSQL-`refcursor`-Parametern erzeugt das Kit fehlende Portalnamen für `IN` und `INOUT` automatisch. Ein reiner `OUT refcursor` wird gemäß PostgreSQL-Vorgabe als `NULL` übergeben. Die Prozedur muss dem Portal einen expliziten Namen zuweisen und es öffnen. Serverergebnisse der Form `<unnamed portal ...>`, einschließlich `<unnamed portal 1>`, werden abgelehnt. Akzeptierte Namen werden vor `FETCH` und `CLOSE` sicher in Anführungszeichen gesetzt und dürfen höchstens 63 UTF-8-Bytes lang sein. Cursorzeilen werden in Blöcken von höchstens 1.000 geladen, damit die Zeilen- und Bytegrenzen fortlaufend geprüft werden.

Oracle-`NUMBER`-Werte und die numerischen SQL-Untertypen wie `INTEGER`, `DECIMAL`, `NUMERIC`, `FLOAT`, `REAL` und `DOUBLE PRECISION` erscheinen in skalaren Ausgaben, `RECORD`-Feldern und REF-CURSOR-Zeilen als JavaScript-Zahlen. Für Ziffern jenseits der JavaScript-Zahlengenauigkeit geben Sie mit `TO_CHAR` eine Zeichenkette aus. Verwenden Sie für exakte ganzzahlige Eingaben `bigint`, wenn der Treiber BigInt-Bindungen unterstützt.

Das Kit behält die von Oracle zurückgegebenen Füllzeichen für skalare `CHAR`- und `NCHAR`-Ausgaben fester Länge bei. Im Thin-Modus begrenzt es bei skalarem `NCHAR` `OUT` und `IN OUT` den Bindungswert `maxSize` auf 8191.

## Transaktionen mit direktem SQL

```ts
await db.callSqlTransaction<{ total: number }>(
  'SELECT COUNT(*) AS total FROM invoices WHERE customer_id = :CUSTOMER_ID',
  { CUSTOMER_ID: 42 },
  { mode: 'master' }
);
```

Platzhalter wie `:userId` oder `:USER_ID` passen unabhängig von der Groß- und Kleinschreibung zu eigenen Schlüsseln in `params`. Fehlt ein Schlüssel oder ist er nur geerbt, wird der Aufruf vor der SQL-Ausführung abgelehnt. Explizites `null` und `undefined` binden SQL `NULL`. Passen mehrere nur in der Schreibweise verschiedene Schlüssel zu einem Platzhalter, liegt ein Konflikt vor, sobald mehr als einer einen anderen Wert als `undefined` hat. Schlüssel ohne Platzhalter werden ignoriert.

PostgreSQL wandelt benannte Platzhalter in Positionsparameter um und bindet bei jeder Wiederholung denselben Wert an einer eigenen Position. Oracle gibt benannte Bindungen an den Treiber weiter. Platzhalter in Zeichenketten, Bezeichnern in Anführungszeichen und Kommentaren werden übersprungen. Setzen Sie nach dem Doppelpunkt eines Array-Ausschnitts mit einer Spalte als Grenze ein Leerzeichen, wie in `tags[1: n]`. Für Oracle-JSON-Trennzeichen gilt dies ebenfalls, etwa in `JSON_OBJECT('id' : id)`. Die Spread-Schreibweise `:...ids` wird abgelehnt. Bei PostgreSQL können Sie das Array mit `WHERE id = ANY(:ids)` als einen Wert binden.

**Ausführungsoptionen**

- `mode` ist `master` oder `slave`. Standard ist `master`.
- `optionsCommands` enthält eingeschränkte vorbereitende Anweisungen. Sie laufen vor der Hauptabfrage in derselben Transaktion. Jeder Eintrag darf nur eine sichere Anweisung ohne Kommentare oder Trennzeichen enthalten. PostgreSQL akzeptiert `SET LOCAL ROLE`, `SET LOCAL search_path`, `SET LOCAL TIME ZONE`, `SET LOCAL app.*` mit Namensraum und unterstützte `SET TRANSACTION`-Varianten. Oracle akzeptiert die unterstützten `NLS_*`-Formateinstellungen. Ihre ursprünglichen Werte werden erfasst und wiederhergestellt, bevor die Verbindung in den Pool zurückkehrt. Schlägt die Wiederherstellung fehl, verwirft der Pool die physische Verbindung. Stellen Sie Oracle-Zeitzonen über `sessionTimeZone` ein.
- `queryId` gibt eine eigene ID für Protokolle und gekapselte Datenbankfehler an.
- `errorEnvelopeKeys` konfiguriert Schlüssel für Fehlermeldungen aus Ergebnisdaten oder deaktiviert diese Prüfung für einen Aufruf. Siehe [Fehlermeldungen in Datenbankergebnissen](#fehlermeldungen-in-datenbankergebnissen).

## Benachrichtigungen

Wartezeiten für die Wiederherstellung werden als ganze Millisekunden angegeben. `retryDelayMs` akzeptiert `0..2_147_483_647` und `retryAfterMaxDelayMs` akzeptiert `100..2_147_483_647`. Ungültige Werte führen beim Registrieren des Abonnements zu einem `RangeError`. Die Untergrenze von `retryAfterMaxDelayMs` sorgt für eine Pause, bevor der Versuchszähler neu beginnt.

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

Der PostgreSQL-Adapter interpretiert die Nutzdaten nach Möglichkeit als JSON. Schlägt das Parsen fehl, erhält der Callback die unveränderte Zeichenkette. Leere Nutzdaten werden als `{}` übergeben. Abonnements verwenden dedizierte Verbindungen mit regelmäßigen Zustandsprüfungen und kontrollierten Wiederherstellungsversuchen nach einem Verbindungsverlust. Gültige Kanalnamen ohne Anführungszeichen werden kleingeschrieben. Namen in Anführungszeichen behalten ihre Schreibweise. Nutzdaten mit Feldern einer Fehlermeldung werden als Daten an den Callback weitergereicht.

### Oracle Continuous Query Notification

Bei node-oracledb 6 und 7 erfordert CQN den Thick-Modus und das Recht `CHANGE NOTIFICATION`. Aktivieren Sie den Thick-Modus über `libraryPath` oder rufen Sie `oracledb.initOracleClient()` vor `initDatabase()` auf. Im Thin-Modus wird `makeNotify()` abgelehnt, bevor eine Abonnementverbindung geöffnet wird.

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

Der Oracle-Adapter erzeugt die Abonnementnamen intern. Meldet CQN geänderte ROWIDs, ruft der Adapter die betreffenden Zeilen ab und übergibt sie dem Callback. Beim erneuten Abruf bleiben ausgewählte Spalten und Filterbedingungen erhalten. Für einen eindeutigen und begrenzten Abruf nach ROWID muss Oracle-CQN-SQL aus einem `SELECT` für genau eine Tabelle bestehen. Alias und `WHERE` sind optional. Joins, Mengenoperationen, Gruppierungen, Sortierungen und Unterabfragen werden vor dem Verbindungsaufbau abgelehnt.

Das Kit überwacht Oracle-Abonnements und stellt sie nach CQN-Deregistrierung, Herunterfahren der Datenbank, Verbindungsfehlern oder unbemerktem Verbindungsverlust wieder her. Auch Zeilen mit Feldern einer Fehlermeldung werden beim erneuten Abruf als Daten an den Callback übergeben. Die Voreinstellung `clientInitiated: true` erfordert Oracle Database und Oracle Client ab Version 19.4. Setzen Sie `clientInitiated: false` für serverinitiierte Abonnements und geben Sie `cqnPort` an, falls die Installation einen Port für den Rückruf der Datenbank benötigt.

Ein Test direkt mit dem Treiber hat auf Oracle Database Free 23.26.0 mit node-oracledb 7.0.0 und Instant Client 23.26.2 im Thick-Modus zwei clientinitiierte Registrierungen für dieselbe Tabelle angelegt. Das Abbestellen eines Abonnements entfernte beide Registrierungen in der Datenbank. Das zweite Abonnement erhielt daraufhin keine weiteren Benachrichtigungen.

### Dynamische Aktualisierung der Paketmetadaten

Die dynamische Aktualisierung ist aktiv, wenn alle folgenden Voraussetzungen erfüllt sind.

- `packagesSettings` ist konfiguriert.
- `packagesSettings.packages` ist nicht leer.
- `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` ist `true`.

Ein Ereignis, das ein konfiguriertes Paket oder Schema benennt, löst das erneute Laden seiner Prozedurmetadaten aus. Das Kit gleicht Feldnamen in Benachrichtigungen unabhängig von der Groß- und Kleinschreibung ab, warnt bei fehlerhaftem Format und überspringt Namen außerhalb der konfigurierten Liste. Die Abfrage oder der Trigger in der Datenbank legt fest, welche DDL-Anweisungen ein Ereignis auslösen.

PostgreSQL hört auf `db_object_event`, sofern `listenEventName` keinen anderen Kanal vorgibt. Senden Sie ein JSON-Objekt mit dem Schemanamen als Zeichenkette im Feld `object`. Weitere Felder wie `event` werden ignoriert. Führen Sie zum Beispiel nach einer Schemaänderung, die Prozedursignaturen betrifft, folgende Anweisung aus.

```sql
SELECT pg_notify('db_object_event', json_build_object('object', 'billing')::text);
```

Die Standardabfrage für Oracle überwacht Zeilen mit `ACTION='REPLACE'` und `TYPE='PACKAGE'` in `SOLUTION_ROOT.DB_OBJECT_LOG`. Diese Tabelle ist installationsspezifisch. Geben Sie mit `metadataNotificationSql` die Ereignisquelle Ihrer Installation an oder überwachen Sie damit weitere Aktionen. Oracle liest aus jeder geänderten Zeile die Zeichenspalte `NAME`. Im Thin-Modus lädt `initDatabase()` die Metadaten einmal, protokolliert die deaktivierte dynamische Aktualisierung und setzt den Start ohne Abonnement fort.

`packagesSettings.procedureMetadataSql` und `packagesSettings.metadataNotificationSql` sind vertrauenswürdige SQL-Konfiguration der Anwendung. Halten Sie die Abfragen statisch oder setzen Sie sie ausschließlich aus geprüften Konstanten zusammen. Verwenden Sie dabei keine Benutzereingaben.

Mit `packagesSettings.procedureMetadataSql` können Sie die Standardabfrage der Prozedurmetadaten für beide Datenbanken ersetzen. Das SQL muss `:PACKAGE_NAME` enthalten und mit `IProcedureArgumentBase` kompatible Spalten liefern. `procedure_name`, `argument_name`, `argument_type`, `order`, `mode` und optional `size` werden von snake_case nach camelCase umgewandelt. Überladene PostgreSQL-Routinen müssen zusätzlich `specific_name` liefern. Bei Oracle sollten sie `owner`, `subprogram_id` und `overload` liefern. Mehrdeutige Metadaten für Überladungen werden abgelehnt. Zulässige Modi sind `IN`, `OUT` sowie `INOUT` oder `IN/OUT`. `order` und `size` müssen gültige Ganzzahlen sein. Die eingebaute Metadatenabfrage lädt höchstens `maxMetadataRows + 1` Zeilen, um eine Überschreitung zu erkennen. Für eigene Abfragen gilt dieselbe Obergrenze bei der Prüfung. Setzen Sie bei unbegrenzten Quellen zusätzlich ein Limit in der Datenbank, damit das Ergebnis begrenzt materialisiert wird.

Mit `packagesSettings.metadataNotificationSql` können Sie das Standard-SQL für das Aktualisierungsabonnement ersetzen. PostgreSQL erwartet eine vollständige `LISTEN ...`-Anweisung. Oracle erwartet ein CQN-`SELECT ...` mit den oben beschriebenen Einschränkungen auf eine Tabelle. Fehlt der Wert, ist er leer oder besteht er nur aus Leerraum, verwendet das Kit den Standard des Adapters. Andere Werte werden am Anfang und Ende von Leerraum bereinigt.

## Serialisierer

Aktivieren Sie die eingebauten Serialisierer wie folgt.

```ts
const settings = {
  config: {
    // ...
    isNeedRegisterDefaultSerializers: true,
  },
};
```

Mit `isNeedRegisterDefaultSerializers` werden diese Formate angewendet.

- `DATE` als `yyyy-MM-dd HH:mm:ss` mit Sekundengenauigkeit
- `TIMESTAMP` als `yyyy-MM-dd HH:mm:ss.SSS` mit Millisekundengenauigkeit
- `TIMESTAMP_TZ` in UTC als `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`
- `TIMESTAMP_LTZ` in UTC als `yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`

Strategien für Zeitwerte akzeptieren ein natives `Date`-Objekt des Treibers oder eine streng formatierte SQL- oder ISO-Zeichenkette. Zeichenketten mit Zeitzone müssen `Z` oder einen numerischen Offset enthalten. Nachkommastellen werden bis zur Nanosekundengenauigkeit validiert. JavaScript-Ausgaben werden auf Millisekunden vereinheitlicht. Bei Sommerzeit und Offset-Umrechnung gelten der explizite Offset der Eingabe oder die Sitzungszeitzone. Mehrdeutige Werte ohne Zeitzone werden nicht als Zeitstempel mit Zeitzone ausgelegt.

Registrieren und entfernen Sie eigene Serialisierer wie folgt.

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

Jede Strategie erhält `{ serializerType, value, context? }`. Der Kontext kann `source` (`fetch`, `scalar-out` oder `manual`), Datenbank, Spalten- oder Ausgabenamen und den nativen Datenbanktyp angeben. `null` und `undefined` werden ohne Strategiefunktion in `null` überführt.

Unterstützte Schlüssel für Serialisierer sind `DATE`, `TIMESTAMP`, `TIMESTAMP_TZ`, `TIMESTAMP_LTZ`, `BOOLEAN`, `CHAR`, `VARCHAR`, `JSON`, `BINARY` und `XML`. `setSerializer()` und `deleteSerializer()` akzeptieren nur Optionen in Objektform und lehnen unbekannte sowie geerbte Schlüssel wie `toString` ab. Beim Registrieren muss die Strategie eine Funktion sein. Das Löschen eines unterstützten Schlüssels ohne registrierte Strategie hat keine Wirkung. Bei Oracle setzt die Registrierung von `XML` node-oracledb 6.3.0 oder neuer voraus.

`serializerReadOnlyMapping` ist eine unveränderliche Momentaufnahme. `set`, `delete` und `clear` lösen einen Fehler aus. Wiederholte Lesezugriffe liefern bis zur nächsten Änderung der Registrierung dieselbe Momentaufnahme. Spätere Registrierungen lassen frühere Momentaufnahmen unverändert.

**Geltungsbereich zur Laufzeit**

- Jede Kit-Instanz verwaltet ihre eigene Registrierung. PostgreSQL hängt die Typ-Parser an seine Pools. `JSON` deckt JSON und JSONB ab. Beim Löschen der Strategie werden beide Parser wiederhergestellt.
- Die Oracle-DataSource stellt das Zeilenformat pro Ausführung auf Objektform und verwendet ihren Fetch-Handler für Anwendungsabfragen. Anwendungen mit einer separaten node-oracledb-Verbindung behalten ihr globales `oracledb.outFormat`.
- Beide Treiber verwenden native Katalogergebnisse für Schemaerkennung, Synchronisierung und Prüfung von Migrationen. Gewöhnliche DataSource- und ORM-Abfragen verwenden weiterhin die Regeln zur Groß- und Kleinschreibung und die Serialisierer der Instanz.

Bei Oracle verarbeitet `CHAR` die Typen `CHAR` und `NCHAR`, während `VARCHAR` `VARCHAR2` und `NVARCHAR2` abdeckt. Das gilt für Abfragespalten, REF-CURSOR-Zeilen, skalare Ausgabebindungen und unterstützte `RECORD`-Felder. Skalare `BOOLEAN`-Ausgaben und Metadaten mit der Bezeichnung `PL/SQL BOOLEAN` verwenden die Strategie `BOOLEAN`. `BINARY` deckt ausgewählte `RAW`- und `BLOB`-Spalten und skalare Ausgaben dieser Typen ab. Die Strategie erhält einen `BLOB` als `Buffer`.

Der Oracle-Fetch-Handler wendet die Regeln für Spaltennamen und die Serialisierung einmal auf REF-CURSOR-Zeilen an, genau wie auf Abfragezeilen. Cursorzeilen ohne verwertbare Spaltenmetadaten werden in der Form des Treibers zurückgegeben. Das Kit protokolliert dazu eine Warnung. Schlägt das Lesen eines Cursors fehl, werden verbleibende LOB-Handles aus seinen Zeilen freigegeben.

Beide Adapter lehnen in `call()` und `callSqlTransaction()` doppelte Spaltennamen vor oder nach der Umwandlung ab. Das gilt auch bei Abfragen ohne Ergebniszeilen. Verwenden Sie eindeutige Spaltenaliasnamen. Außerhalb dieser Methoden liefern DataSource, EntityManager, Repositorys, QueryBuilder und Streams die Ergebnisse und protokollieren bei einer erkannten Kollision eine Warnung. Bei Oracle setzt diese Prüfung node-oracledb 6.9.0 oder neuer voraus. Ältere Treiber verwenden ihre üblichen Spaltennamen ohne diese Prüfung des Kits. Wenn Metadaten für alle Spalten vorliegen, behält Oracle im Thin-Modus bei wiederholt ausgeführten Anweisungen dieselben Ausgabeschlüssel bei.

`DateFormatter.convertTimeZone()` gibt standardmäßig den numerischen Offset aus, etwa `2024-01-02T03:00:00.000+03:00`. UTC-Serialisierer behalten das Format mit `Z` bei.

## NestJS-Integration

Installieren Sie für **NestJS 12** in Ihrer Anwendung dieselbe Version von `@nestjs/common` und `@nestjs/core` ab 12.0.1. Verwenden Sie Node.js ab 20.19 in der Reihe 20.x, ab 22.12 in der Reihe 22.x oder die Reihe 24.x. CommonJS benötigt [Unterstützung für `require(esm)`](https://docs.nestjs.com/migration-guide).

Für die strikte Typprüfung von `typeorm-procedure-kit/nestjs` mit NestJS 12 setzen Sie in CommonJS-Projekten `module` und `moduleResolution` auf `NodeNext`. Für ESM unterstützt TypeScript hier sowohl `Node16` als auch `NodeNext`.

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

**Asynchrone Einrichtung**

```ts
TypeOrmProcedureKitNestModule.forRootAsync({
  isGlobal: true,
  useFactory: async (): Promise<IModuleConfig> => ({
    logger: { module: new Logger('TypeOrmProcedureKit') },
    config,
  }),
});
```

Bei synchroner Einrichtung macht `true` als zweites Argument von `forRoot()` das Modul global verfügbar. Der Nest-Dienst initialisiert die Datenbank in `onModuleInit()` und ruft beim Herunterfahren der Anwendung `destroy()` auf. Verwenden Sie in Nest-Anwendungen `app.enableShutdownHooks()` und lassen Sie `isRegisterShutdownHandlers` deaktiviert. Sind beide Mechanismen aktiv, kann der Prozess enden, bevor andere Nest-Provider ihre Ressourcen freigegeben haben.

Der NestJS-Importpfad exportiert außerdem Dekoratoren zur Injektion einzelner Methoden und für den verzögerten Zugriff auf die DataSource.

| Dekorator                       | Delegiert an                                 |
| ------------------------------- | -------------------------------------------- |
| `@InjectCallProcedure()`        | `TypeOrmProcedureKit.call()`                 |
| `@InjectCallSql()`              | `TypeOrmProcedureKit.callSqlTransaction()`   |
| `@InjectGetDataSource()`        | `() => TypeOrmProcedureKit.dataSource`       |
| `@InjectMakeNotify()`           | `TypeOrmProcedureKit.makeNotify()`           |
| `@InjectUnlistenNotify()`       | `TypeOrmProcedureKit.unlistenNotify()`       |
| `@InjectSetSerializer()`        | `TypeOrmProcedureKit.setSerializer()`        |
| `@InjectDeleteSerializer()`     | `TypeOrmProcedureKit.deleteSerializer()`     |
| `@InjectDeleteAllSerializers()` | `TypeOrmProcedureKit.deleteAllSerializers()` |

## Mitgelieferte TypeORM-kompatible API

Der Importpfad `typeorm-procedure-kit/typeorm` exportiert Dekoratoren, DataSource, EntityManager, Repositorys, QueryBuilder und zugehörige Typen. Die Laufzeit basiert auf einem gepflegten TypeORM-kompatiblen Fork für Oracle und PostgreSQL. Die Basisversion 0.3.28 stammt aus dem übergeordneten Manifest zum Zeitpunkt des Imports. [Herkunft des Forks und Regeln für den Upstream-Abgleich](TYPEORM_FORK.md)

Verwenden Sie die dokumentierten Importpfade. In getaggten SQL-Templates werden skalare Werte automatisch parametrisiert. `SqlTagUtils` lehnt TypeORM-kompatible Funktionsausdrücke ab, die SQL-Text zurückgeben. Verwenden Sie `unsafeRawSql()` nur für geprüfte, vertrauenswürdige SQL-Fragmente, `sqlIdentifier()` für dynamische Bezeichner und `sqlParameterList()` für Parameterlisten. Ein Callback, der ein nicht leeres Array zurückgibt, wird weiterhin zu einer Parameterliste erweitert.

Erweiterungen der mitgelieferten API

- Strengere Typisierung für Repositorys, QueryBuilder und EntityManager
- Berücksichtigung generischer Entitätstypen an weiteren Stellen in den Metadaten
- Typen `FindOptionsWhere`, `DeepPartial` und `QueryPartialEntity`, die der vom Paket exportierten Entitätsstruktur entsprechen
- `EntityMetadata.propertiesMap` für TypeORM-Eigenschaftspfade einschließlich Relationen und `EntityMetadata.databasePropertiesMap` für Datenbankspaltennamen nach Anwendung expliziter `@Column({ name })`-Optionen und der Namensstrategie
- `identifierQuoting: 'disabled'` als Standard für physische Datenbank-, Schema-, Tabellen- und Spaltennamen. Erzeugte Aliasse bleiben in Anführungszeichen. Setzen Sie `identifierQuoting: 'enabled'` in der Kit-Konfiguration oder direkt in der DataSource. Für einen einzelnen QueryBuilder verwenden Sie `setIdentifierQuoting('enabled')`. `escape(name)` setzt unabhängig von dieser Einstellung immer explizit Anführungszeichen.

Die Oracle-Synchronisierung legt physische Namen in Anführungszeichen an. Stellen Sie `identifierQuoting: 'enabled'` für den QueryBuilder ein, wenn Sie so angelegte Tabellen oder Spalten mit Kleinbuchstaben verwenden. Oracle löst Bezeichner ohne Anführungszeichen in Großbuchstaben auf.

## TypeORM-Erweiterungsdekoratoren

`typeorm-procedure-kit/typeorm-extend` exportiert folgende Symbole.

- `ExtendEntity`
- `ExtendColumn`
- `ExtendPrimaryColumn`
- `ExtendPrimaryGeneratedColumn`
- `AbstractTypeormRepository`

**Gemeinsame Basisentität**

```ts
import { Entity, PrimaryColumn } from 'typeorm-procedure-kit/typeorm';

@Entity()
export abstract class UserBase {
  @PrimaryColumn()
  public abstract readonly id: number;
}
```

**Datenbankspezifische Varianten**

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

`ExtendColumn` ändert die Eindeutigkeit nur, wenn `unique` ausdrücklich gesetzt ist. Zusammengesetzte und funktionsbasierte Entitäts-Constraints bleiben erhalten. Ein bereits geerbter UNIQUE-Constraint für eine einzelne Spalte wird nur einmal geführt. Der Versuch, einen geerbten UNIQUE-Constraint ausschließlich für eine abgeleitete Entität zu entfernen, führt vor jeder Metadatenänderung zu einem Fehler. Verwenden Sie eine neutrale Basisentität mit gemeinsamen Feldern und definieren Sie UNIQUE an der konkreten Entität, die es benötigt. Einen eigenen UNIQUE-Constraint für eine einzelne Spalte können Sie mit `unique: false` entfernen.

**Repository-Hilfsfunktion**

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

`propertyPaths` enthält aus den Entitätsmetadaten abgeleitete TypeORM-Eigenschaftspfade einschließlich Relationen. Verwenden Sie diese Pfade für Eigenschaftsausdrücke im QueryBuilder, etwa in `where`, `leftJoin`, `orderBy`, `take` und `skip`. Auf Relationsfelder greifen Sie mit der Punktschreibweise zu. So ergibt `propertyPaths.additionalMessage.isDeleted` den Pfad `additionalMessage.isDeleted`.

`property` enthält Datenbankspaltenpfade und ist mit `EntityMetadata.databasePropertiesMap` kompatibel. Verwenden Sie es für direkte SQL-Fragmente, die tatsächliche Datenbankspaltennamen benötigen. Relationsfelder für verknüpfte Aliasse sind über die Punktschreibweise erreichbar. So ergibt `property.additionalMessage.isDeleted` den Spaltennamen `IS_DELETED`.

Die Repository-Zuordnungen erlauben direkten typisierten Zugriff auf zugeordnete Spalten und Relationen. Ihre Laufzeitstruktur folgt den ORM-Metadaten. JSON- und Array-Spalten bleiben als Zeichenketten mit Spaltennamen erhalten. Bei zyklischen Relationen endet die Zuordnung mit einem abschließenden Pfad oder lässt den Eintrag aus.

Die Repository-API hat sich inkompatibel geändert, wenn Ihre Anwendung QueryBuilder-Eigenschaftspfade in `property` oder Datenbankspaltennamen in `databaseProperty` erwartet. Verwenden Sie im QueryBuilder jetzt `propertyPaths` und für Datenbankspalten in direktem SQL `property`.

## Zugriff auf EntityManager und DataSource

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

`getEntityManager()` akzeptiert `master` und `slave`. Wird `slave` ohne konfigurierte Replik angefordert, protokolliert das Kit eine Warnung und verwendet die primäre Verbindung.

## Herunterfahren

Rufen Sie `destroy()` beim Beenden der Anwendung auf.

```ts
await db.destroy();
```

`destroy()` beendet Abonnements, schließt den DataSource-Pool und leert die Prozedur- und Namenscaches. Schlägt ein Teil der Bereinigung fehl, wird die Promise mit einem `AggregateError` abgelehnt. Aufrufe von `destroy()` während oder nach dem Herunterfahren geben dieselbe Promise wie der erste Aufruf zurück. Gleichzeitige Aufrufe von `initDatabase()` teilen sich ebenfalls die laufende Initialisierungs-Promise.

Sobald das Herunterfahren beginnt, werden Promises aus Methoden wie `call()`, `callSqlTransaction()`, `makeNotify()` und `getEntityManager()` mit `TypeOrmProcedureKit is shutting down or destroyed` abgelehnt. Synchrone Aufrufe wie der Zugriff über den Getter `dataSource` lösen einen Fehler aus.

Mit `isRegisterShutdownHandlers: true` registriert das Kit Prozesssignalhandler automatisch. Alternativ können Sie `db.registerShutdownHandlers()` selbst aufrufen. Diese Handler sind für eigenständige Prozesse gedacht. Nach dem Aufräumen wird das ursprüngliche Signal erneut gesendet. Ein zweites Signal während der Bereinigung löst das standardmäßige Beendigungsverhalten von Node.js aus. In Framework-Anwendungen rufen Sie `destroy()` über den Lebenszyklus-Hook des Frameworks auf.

## Häufige Fragen

### Wie lese ich den Cursor einer Prozedur?

Deklarieren Sie in Oracle einen `OUT SYS_REFCURSOR`, den das Kit bindet. In PostgreSQL kann ein `INOUT refcursor` den vom Kit erzeugten Portalnamen verwenden. Bei einem reinen `OUT refcursor` weisen Sie dem Portal vor dem Öffnen ausdrücklich einen Namen zu. `result.rows` enthält die zusammengeführten Zeilen. In `result.outBinds` steht jeder Cursor unter seinem Argumentnamen. Siehe [Schnellstart mit Oracle](#schnellstart-mit-oracle) und [Schnellstart mit PostgreSQL](#schnellstart-mit-postgresql).

### Wie rufe ich eine PostgreSQL-Funktion auf?

Verwenden Sie direktes SQL, beispielsweise `db.callSqlTransaction('SELECT billing.invoice_total(:customer_id)', { customer_id: 42 })`. Die Prozedur-API verwendet `CALL`.

### Warum ist mein Prozedurargument NULL?

Verwenden Sie den kleingeschriebenen Argumentnamen der Datenbank mit oder ohne Präfix `p_`, etwa `customer_id` für `p_customer_id`. Kopieren Sie geerbte Werte einer Klasseninstanz in eigene Eigenschaften. Siehe [Prozedurargumente binden](#prozedurargumente-binden).

### Brauche ich Oracle Instant Client?

Prozeduraufrufe und parametrisiertes SQL laufen im Thin-Modus ohne Instant Client. Installieren Sie für [CQN](#oracle-continuous-query-notification) den Oracle Client und aktivieren Sie den Thick-Modus.

### Kann das Paket zusammen mit Upstream-TypeORM in einem Prozess laufen?

Die Verwendung von Upstream-`typeorm` oder `@nestjs/typeorm` im selben Prozess wird weder unterstützt noch getestet. Importieren Sie Entitäten und Dekoratoren, die dieses Kit verwaltet, aus `typeorm-procedure-kit/typeorm`. Weitere Hinweise stehen in der [Dokumentation zum Fork](TYPEORM_FORK.md).

### Wie verwende ich das Kit in NestJS?

Importieren Sie `TypeOrmProcedureKitNestModule.forRoot()` oder `forRootAsync()` aus `typeorm-procedure-kit/nestjs`. Der Nest-Dienst initialisiert und beendet das Kit über die NestJS-Lebenszyklus-Hooks. Aktivieren Sie `app.enableShutdownHooks()` und lassen Sie `isRegisterShutdownHandlers` deaktiviert. Siehe [NestJS-Integration](#nestjs-integration).

### Wie aktualisiere ich Metadaten nach einer Prozeduränderung?

Setzen Sie `packagesSettings.isNeedDynamicallyUpdatePackagesInfo` auf `true` und lassen Sie die Datenbank das geänderte Schema oder Paket melden. Details zum PostgreSQL-Nachrichtenformat und zur Oracle-CQN-Abfrage finden Sie unter [Dynamische Aktualisierung der Paketmetadaten](#dynamische-aktualisierung-der-paketmetadaten).

## Häufige Fehler

- `TypeOrmProcedureKit is not initialized` – Rufen Sie `await initDatabase()` auf, bevor Sie die Laufzeitmethoden verwenden.
- `Procedure packages are not configured` – Legen Sie `config.packagesSettings` an, bevor Sie `call()` verwenden.
- `Procedure or package with name '...' not found` – Prüfen Sie das Format des Namens, `procedureObjectList` und die Sichtbarkeit der Datenbankmetadaten.
- `Payload for call procedure must be an object or array or undefined or null` – Übergeben Sie an `call()` ein Objekt, ein Array, `undefined` oder `null`.
- `Conflicting Oracle procedure payload keys: "amount" and "p_amount"` – Übergeben Sie nur einen Alias. Bei PostgreSQL enthält derselbe Fehler den Namen des jeweiligen Adapters.
- `Raw SQL placeholder :id has no value in params; supplied keys: none` – Geben Sie eine eigene Eigenschaft für den Platzhalter an. Der Fehler nennt ausschließlich Schlüsselnamen.
- `Unsafe SQL identifier for ...` – Namen von Prozeduren, Cursorn oder Benachrichtigungskanälen müssen dem zulässigen Bezeichnermuster entsprechen.

### Fehlermeldungen in Datenbankergebnissen

Das Kit erkennt eine Datenbankfehlermeldung in einer Zeile, wenn sie einen Codeschlüssel (`error_code`, `err_code`, `errorCode` oder `errCode`), einen Textschlüssel (`error_text`, `err_text`, `errorText` oder `errText`) und einen Fehlercode enthält. Die Zahl Null, eine Zeichenkette aus Nullen sowie ein leerer oder fehlender Code gelten als Erfolg. Bei einem Zeilenarray prüft das Kit die erste Zeile, sofern sie die einzige Zeile ist oder andere Schlüssel als die zweite enthält. Die Prüfung umfasst auch die oberste Ebene der Prozedurausgaben in `outBinds`. Verschachtelte Objekte und Benachrichtigungsdaten bleiben davon ausgenommen.

Verwenden fachliche Spalten diese Namen, können Sie die Schlüssel in den Ausführungsoptionen ändern oder mit einer leeren Schlüsselliste die Prüfung für den Aufruf deaktivieren.

```ts
const rows = await db.callSqlTransaction(
  'SELECT error_code, error_text FROM import_log',
  {},
  { errorEnvelopeKeys: { errorCodeKeys: [] } }
);
```

Datenbankausnahmen führen zu einem Rollback der Transaktion. Eine aus Ergebnisdaten gelesene Anwendungsfehlermeldung wird erst nach dem Commit ausgewertet. Deshalb kann ein Aufruf fehlschlagen, obwohl seine Schreibvorgänge bereits festgeschrieben wurden.

## Mitwirken

[CONTRIBUTING.md](../CONTRIBUTING.md) beschreibt die Prüfungen für Beiträge und den manuellen Benchmark zur Materialisierung mit `npm run benchmark:postgres-materialization`. Stellen Sie Fragen zur Verwendung in den [GitHub Discussions](https://github.com/PaulBudanov/typeorm-procedure-kit/discussions).

## Lizenz

[MIT](../LICENSE.md).
