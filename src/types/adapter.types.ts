import type { OracleConnection } from '../adapters/oracle/oracle-connection.js';
import type { OracleNotify } from '../adapters/oracle/oracle-notify.js';
import type { OracleSerializer } from '../adapters/oracle/oracle-serializer.js';
import type { PostgresConnection } from '../adapters/postgres/postgres-connection.js';
import type { PostgresNotify } from '../adapters/postgres/postgres-notify.js';
import type { PostgresSerializer } from '../adapters/postgres/postgres-serializer.js';
import type {
  IDatabaseAdapterContract,
  IRegisteredFetchHandlerOptions,
} from '../interfaces/adapter.interfaces.js';
import type { OracleConnectionOptions } from '../typeorm/driver/oracle/OracleConnectionOptions.js';
import type { PostgresConnectionOptions } from '../typeorm/driver/postgres/PostgresConnectionOptions.js';
import type oracledb from 'oracledb';
import type { Client, PoolClient } from 'pg';

export type { IDatabaseAdapterContract, IRegisteredFetchHandlerOptions };

export type TSerializerClassTypes = OracleSerializer | PostgresSerializer;

export type TNotifyClassTypes = OracleNotify | PostgresNotify;

export type TConnectionClassTypes = OracleConnection | PostgresConnection;

export type TAdapterUtilsClassTypes = IDatabaseAdapterContract;

export type TPoolTypes = oracledb.Pool | PoolClient;

export type TConnectionTypes = oracledb.Connection | Client;

export type TConnectionOptions =
  | OracleConnectionOptions
  | PostgresConnectionOptions;
