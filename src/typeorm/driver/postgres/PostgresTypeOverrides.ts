import type { CustomTypesConfig } from 'pg';

/**
 * Keeps text parser overrides local while delegating other lookups to node-postgres.
 * The pool's `types` option accepts this contract even in pg versions that do not export TypeOverrides.
 */
export class PostgresTypeOverrides implements CustomTypesConfig {
  private readonly textParsers = new Map<number, (value: string) => unknown>();

  /**
   * Creates an empty set of overrides backed by the supplied default registry.
   * @param defaults - PostgreSQL parser registry used for unconfigured types and formats.
   */
  public constructor(private readonly defaults: CustomTypesConfig) {}

  /**
   * Returns a local text parser if registered, otherwise the driver parser for the same lookup.
   * @param oid - PostgreSQL type OID.
   * @param format - wire format, which defaults to text.
   * @returns the parser expected by node-postgres for this OID and format.
   */
  public getTypeParser(
    oid: Parameters<CustomTypesConfig['getTypeParser']>[0],
    format: Parameters<CustomTypesConfig['getTypeParser']>[1] = 'text'
  ): unknown {
    const parser = format === 'text' ? this.textParsers.get(oid) : undefined;
    return parser ?? this.defaults.getTypeParser(oid, format);
  }

  /**
   * Registers or replaces the text parser for this instance.
   * @param oid - PostgreSQL type OID.
   * @param parser - parser that receives the raw text.
   */
  public setTypeParser(oid: number, parser: (value: string) => unknown): void {
    this.textParsers.set(oid, parser);
  }
}
