import oracledb from 'oracledb';

import { isInKitCall } from '../../utils/kit-call-context.js';
import { ServerError } from '../../utils/server-error.js';
import { DatabaseSerializer } from '../abstract/database-serializer.js';

import type {
  ISerializerContext,
  TOracleObjectDbTypeHandlerCast,
  TSerializerType,
  TSetSerializer,
} from '../../types/serializer.types.js';
import type { DbType, FetchTypeResponse } from 'oracledb';

// The installed type declarations target 7.x, but node-oracledb added XMLTYPE in 6.3.0.
const { DB_TYPE_XMLTYPE }: { DB_TYPE_XMLTYPE?: DbType } = oracledb;

export class OracleSerializer extends DatabaseSerializer {
  /**
   * Driver types for every serializer type. Complete by construction, so a new member of
   * `TSerializerType` does not compile until it is mapped here. It is only ever indexed with a
   * member already validated by `DatabaseSerializer`, never with a caller's raw value.
   *
   * BINARY covers both Oracle binary types, `RAW` and `BLOB`, as it covers the same types when
   * they come back as scalar OUT values.
   * CHAR and VARCHAR cover their national character counterparts as well.
   */
  private static readonly OBJECT_TYPE_CAST: Readonly<
    Record<TSerializerType, ReadonlyArray<DbType>>
  > = {
    BINARY: [oracledb.DB_TYPE_RAW, oracledb.DB_TYPE_BLOB],
    BOOLEAN: [oracledb.DB_TYPE_BOOLEAN],
    CHAR: [oracledb.DB_TYPE_CHAR, oracledb.DB_TYPE_NCHAR],
    DATE: [oracledb.DB_TYPE_DATE],
    VARCHAR: [oracledb.DB_TYPE_VARCHAR, oracledb.DB_TYPE_NVARCHAR],
    JSON: [oracledb.DB_TYPE_JSON],
    TIMESTAMP: [oracledb.DB_TYPE_TIMESTAMP],
    TIMESTAMP_TZ: [oracledb.DB_TYPE_TIMESTAMP_TZ],
    TIMESTAMP_LTZ: [oracledb.DB_TYPE_TIMESTAMP_LTZ],
    XML: DB_TYPE_XMLTYPE === undefined ? [] : [DB_TYPE_XMLTYPE],
  };
  /**
   * The type a converted column is fetched as, where it is not the column's own type.
   *
   * node-oracledb hands the converter of a column fetched as `DB_TYPE_BLOB` a `Lob` handle, which
   * no serializer accepts. Fetched as `DB_TYPE_RAW`, a conversion the driver supports, the same
   * column arrives as a Buffer of its contents: the value the bundled driver's `fetchAsBuffer`
   * setting gives the caller when no serializer is registered. A handler that answers with a
   * `type` overrides that setting, so it has to ask for the Buffer itself.
   */
  private static readonly FETCH_TYPE_OVERRIDES: ReadonlyMap<DbType, DbType> =
    new Map([[oracledb.DB_TYPE_BLOB, oracledb.DB_TYPE_RAW]]);
  /** Numeric code node-oracledb Thick mode reports for a REF CURSOR column. */
  private static readonly CURSOR_DB_TYPE_NUMBER: number =
    oracledb.DB_TYPE_CURSOR.num;
  private objectDbTypeHandlerCast: TOracleObjectDbTypeHandlerCast = new Map();
  /** Original names of columns processed by this serializer, including cached Thin metadata. */
  private readonly rawColumnNames = new WeakMap<object, string>();

  /**
   * Registers a custom fetch handler for Oracle DB.
   * This method is used to register a custom serializer for the given type.
   * If a serializer with the same type already exists, it will be overridden.
   */
  public override registerFetchHandlerHook(): void {
    if (this.options.isNeedRegisterDefaultSerializers)
      this.registerDefaultSerializers();
  }

  /**
   * Creates an instance-scoped handler for an Oracle execute call.
   *
   * node-oracledb invokes the handler once per column. Starting with 6.9.0,
   * it supplies the whole rowset metadata array as the second argument. The array can be rebuilt
   * while Thin's statement cache reuses its column objects. The first-column
   * callback checks the original names on every execution, and a column's
   * name is transformed only the first time this serializer sees its object.
   *
   * That second argument is not part of the declared driver contract, so a
   * driver that omits it, or passes something other than an array, simply skips
   * the check instead of failing the query.
   */
  public createFetchTypeHandler(): (
    metaData: oracledb.Metadata<unknown>,
    rowsetMetaData?: ReadonlyArray<oracledb.Metadata<unknown>>
  ) => FetchTypeResponse | undefined {
    return (metaData, rowsetMetaData): FetchTypeResponse | undefined => {
      this.checkRowsetColumnCollision(metaData, rowsetMetaData);
      if (!this.rawColumnNames.has(metaData)) {
        const rawName =
          OracleSerializer.readColumnName(metaData) ?? metaData.name;
        if (metaData.dbType !== oracledb.DB_TYPE_CURSOR)
          metaData.name =
            this.options.caseStrategy.transformColumnName(rawName);
        // The driver reserves names before calling the handler, then adds any suffixes.
        // Leave those final names in place when it revisits the same objects.
        this.rawColumnNames.set(metaData, rawName);
      }
      if (
        metaData.dbType !== undefined &&
        this.objectDbTypeHandlerCast.has(metaData.dbType)
      ) {
        const serializeKey = this.objectDbTypeHandlerCast.get(metaData.dbType);
        if (serializeKey === undefined) return;
        const fetchType =
          OracleSerializer.FETCH_TYPE_OVERRIDES.get(metaData.dbType) ??
          metaData.dbType;
        if (!this.hasSerializer(serializeKey)) return { type: fetchType };
        const converter = (value: unknown): unknown => {
          const context: ISerializerContext = {
            source: 'fetch',
            database: 'oracle',
            name: metaData.name,
            databaseType: metaData.dbType?.columnTypeName,
          };
          // Thin passes the Promise from its XML decoder to the user converter
          // and awaits the value the converter returns.
          if (serializeKey === 'XML' && value instanceof Promise) {
            return value.then((xml: unknown) =>
              this.serializeValue(serializeKey, xml, context)
            );
          }
          return this.serializeValue(serializeKey, value, context);
        };
        return {
          type: fetchType,
          converter: converter,
        };
      }
      return;
    };
  }

  /**
   * Rejects a rowset whose columns would share one output name inside a kit
   * call. Outside the kit it warns once per execution.
   *
   * The check runs only on the first column of a rowset and uses snapshots of
   * original names for metadata objects already processed by this serializer.
   * It does nothing when the driver supplies no rowset metadata. REF CURSOR
   * columns participate under their raw names.
   *
   * Outside a kit call, node-oracledb keeps repeated names apart with numeric
   * suffixes (`id`, `id_1`; `lib/impl/resultset.js` `_setup`).
   *
   * The second argument was introduced in node-oracledb 6.9.0. It is not
   * declared by `@types/oracledb`. Only arrays are checked, and entries without
   * a string name are skipped.
   * @param metaData - the column the driver is currently asking about.
   * @param rowsetMetaData - every column of a single Oracle statement.
   * @throws ServerError - inside a kit call, when two columns map onto the same output name.
   */
  private checkRowsetColumnCollision(
    metaData: oracledb.Metadata<unknown>,
    rowsetMetaData?: ReadonlyArray<oracledb.Metadata<unknown>>
  ): void {
    if (!OracleSerializer.isRowsetArray(rowsetMetaData)) return;
    if (rowsetMetaData[0] !== metaData) return;
    const outputNames = new Map<string, string>();
    for (const column of rowsetMetaData) {
      const rawName =
        this.rawColumnNames.get(column) ??
        OracleSerializer.readColumnName(column);
      if (rawName === undefined) continue;
      const outputName = OracleSerializer.isCursorColumn(column)
        ? rawName
        : this.options.caseStrategy.transformColumnName(rawName);
      const originalName = outputNames.get(outputName);
      if (originalName !== undefined) {
        const collision = `Oracle result columns "${originalName}" and "${rawName}" have conflicting transformed name "${outputName}"`;
        if (isInKitCall()) throw new ServerError(collision);
        this.logger.warn(collision);
        return;
      }
      outputNames.set(outputName, rawName);
    }
  }

  /**
   * Narrows the driver's undeclared second argument to a genuine array.
   * @param rowsetMetaData - whatever the driver passed as the second argument.
   * @returns true only for a real array, which alone is safe to iterate.
   */
  private static isRowsetArray(
    rowsetMetaData: ReadonlyArray<oracledb.Metadata<unknown>> | undefined
  ): rowsetMetaData is ReadonlyArray<oracledb.Metadata<unknown>> {
    return Array.isArray(rowsetMetaData);
  }

  /**
   * Reads the unsuffixed column name from metadata this serializer has not seen.
   * Drivers predating `dbColumnName` supply only `name`.
   * @param column - one entry of the rowset metadata array.
   * @returns the raw name, or undefined when the entry carries no string name.
   */
  private static readColumnName(column: unknown): string | undefined {
    if (typeof column !== 'object' || column === null) return undefined;
    if (!('name' in column)) return undefined;
    const { name } = column;
    if (typeof name !== 'string') return undefined;
    return 'dbColumnName' in column && typeof column.dbColumnName === 'string'
      ? column.dbColumnName
      : name;
  }

  /**
   * Reports whether a rowset column is a REF CURSOR, in either `dbType` form.
   *
   * node-oracledb normalises `dbType` from its numeric code to a `DbType`
   * object one column at a time, in the same loop that invokes the fetch type
   * handler and immediately before each invocation (`lib/impl/resultset.js`
   * `_setup` calling `addTypeProperties`). The rowset check runs on the first
   * column, so in Thick mode — the mode that reports numbers — every later
   * column is still unnormalised and an identity comparison against
   * `oracledb.DB_TYPE_CURSOR` would miss it. `dbTypeName` is no help either:
   * `addTypeProperties` derives it from that very normalisation step. The
   * numeric code is the one form both modes agree on, so the comparison goes
   * through it.
   * @param column - one entry of the rowset metadata array.
   * @returns true when the column fetches as a REF CURSOR.
   */
  private static isCursorColumn(column: unknown): boolean {
    if (typeof column !== 'object' || column === null) return false;
    if (!('dbType' in column)) return false;
    const { dbType } = column;
    if (typeof dbType === 'number')
      return dbType === OracleSerializer.CURSOR_DB_TYPE_NUMBER;
    if (typeof dbType !== 'object' || dbType === null) return false;
    if (!('num' in dbType)) return false;
    const { num } = dbType;
    return (
      typeof num === 'number' && num === OracleSerializer.CURSOR_DB_TYPE_NUMBER
    );
  }

  /**
   * Records the strategy and maps its Oracle driver type onto it for the fetch type handler.
   * If a serializer with the same type already exists, it will be overridden.
   * @param options - a serializer already validated by `DatabaseSerializer.setSerializer`.
   * @throws ServerError - when the installed Oracle driver lacks the required type.
   */
  protected override installSerializer(options: TSetSerializer): void {
    const dbTypes = OracleSerializer.OBJECT_TYPE_CAST[options.serializerType];
    if (dbTypes.length === 0)
      throw new ServerError(
        `Unknown serializer type: ${options.serializerType}`
      );

    if (this.hasSerializer(options.serializerType)) {
      this.logger.warn(
        `Serializer with type ${options.serializerType} already exists, overriding...`
      );
      this.unregisterSerializer(options.serializerType);
    }
    for (const dbType of dbTypes) {
      if (this.objectDbTypeHandlerCast.has(dbType)) {
        this.logger.warn(
          `Serializer with dbType ${dbType.columnTypeName} already exists, overriding...`
        );
        this.objectDbTypeHandlerCast.delete(dbType);
      }
    }
    this.registerSerializer(options);
    for (const dbType of dbTypes)
      this.objectDbTypeHandlerCast.set(dbType, options.serializerType);
    this.logger.log(
      `Serializer with type ${options.serializerType} and dbType ${dbTypes
        .map(({ columnTypeName }) => columnTypeName)
        .join(', ')} set successfully`
    );
    return;
  }

  /**
   * Forgets the strategy and its driver type mapping, so the fetch handler stops converting it.
   * @param serializerType - a type already validated by `DatabaseSerializer.deleteSerializer`.
   */
  protected override uninstallSerializer(
    serializerType: TSerializerType
  ): void {
    if (this.hasSerializer(serializerType))
      this.unregisterSerializer(serializerType);
    for (const dbType of OracleSerializer.OBJECT_TYPE_CAST[serializerType])
      this.objectDbTypeHandlerCast.delete(dbType);
    return;
  }

  /**
   * Deletes all registered serializers.
   * This method is useful when you need to register new serializers or use default serializers,
   * but don't want to keep the old ones.
   */
  public override deleteAllSerializers(): void {
    this.clearSerializerRegistry();
    this.objectDbTypeHandlerCast.clear();
    return;
  }
}
