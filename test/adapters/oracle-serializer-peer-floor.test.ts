import { describe, expect, it, vi } from 'vitest';

import { OracleSerializer } from '../../src/adapters/oracle/oracle-serializer.js';
import { ServerError } from '../../src/utils/server-error.js';
import { createLogger } from '../support/helpers.js';

vi.mock(import('oracledb'), async (load) => {
  const { default: driver } = await load();
  const driverBeforeXmlType = { ...driver };
  Reflect.deleteProperty(driverBeforeXmlType, 'DB_TYPE_XMLTYPE');
  return { default: driverBeforeXmlType };
});

describe('Oracle serializer on drivers before 6.3.0', (): void => {
  it('rejects XML registration without modifying the existing registry', (): void => {
    const serializer = new OracleSerializer(createLogger(), {
      isNeedRegisterDefaultSerializers: false,
      caseStrategy: {
        transformColumnName: (name: string): string => name,
      },
    });
    const strategy = vi.fn(() => 'serialized');
    serializer.setSerializer({ serializerType: 'VARCHAR', strategy });
    const snapshot = serializer.serializerMapping;

    let error: unknown;
    try {
      serializer.setSerializer({ serializerType: 'XML', strategy });
    } catch (caught: unknown) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ServerError);
    expect(error).toMatchObject({ message: 'Unknown serializer type: XML' });
    expect(serializer.serializerMapping).toBe(snapshot);
    expect(serializer.serializerMapping.has('XML')).toBe(false);
    expect(serializer.serializerMapping.get('VARCHAR')?.strategy).toBe(
      strategy
    );
    expect(() =>
      serializer.deleteSerializer({ serializerType: 'XML' })
    ).not.toThrow();
    expect(serializer.serializerMapping).toBe(snapshot);
  });
});
