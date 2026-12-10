import type { TSerializerType } from '../types/serializer.types.js';
import type { ISerializerContext } from './serializer.interfaces.js';

export interface IPortalOutput {
  outputName: string;
  portalName: string;
  quotedPortal: string;
}

export interface IPostgresValueSerializer {
  serializeValue(
    serializerType: TSerializerType,
    value: unknown,
    context?: ISerializerContext
  ): unknown;
}
