import type { TSerializerType } from '../types/serializer.types.js';
import type { ISerializerContext } from './serializer.interfaces.js';

export interface IOracleValueSerializer {
  serializeValue(
    serializerType: TSerializerType,
    value: unknown,
    context?: ISerializerContext
  ): unknown;
}
