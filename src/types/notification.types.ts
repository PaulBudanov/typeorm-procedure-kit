import type {
  INotifyPackageCallbackOracle,
  INotifyPackageCallbackPostgres,
  IOracleOptionsNotify,
} from '../interfaces/notification.interfaces.js';

export type {
  ICreateNotify,
  INotifyHealthCheckOptions,
  INotifyPackageCallbackOracle,
  INotifyPackageCallbackPostgres,
  INotifyRestoreOptions,
  INotifyRetryOptions,
  IOracleNotifyMsg,
  IOracleNotifyRestoreSettings,
  IOracleOptionsNotify,
  IPostgresNotifyRestoreSettings,
  IRestoreState,
} from '../interfaces/notification.interfaces.js';

export type TNotifyCallbackGeneric<T> = T extends string | object
  ? T
  : Array<T>;

export type TOracleNormalizeOptionsNotify = Omit<
  IOracleOptionsNotify,
  'operations'
> & {
  operations?: number;
};

export type TNotifyPackageCallback =
  | Array<INotifyPackageCallbackOracle>
  | INotifyPackageCallbackPostgres;
