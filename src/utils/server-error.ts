import { randomUUID } from 'crypto';

import { safeStringify } from './safe-stringify.js';

export class ServerError<TContext = unknown> extends Error {
  public readonly errorId: string;
  public readonly timestamp: Date = new Date();
  /**
   * Constructor for ServerError.
   * @param message - The error message.
   * @param errorContext - An optional object providing additional context about the error.
   * @param options - An optional object with the following properties:
   *   cause - The cause of the error.
   *   errorId - A unique identifier for the error.
   *   stack - The stack trace of the error.
   */
  public constructor(
    public override readonly message: string,
    public readonly errorContext?: TContext,
    public readonly options?: {
      cause?: unknown;
      errorId?: string;
      stack?: string;
    }
  ) {
    super(message, options);
    this.name = 'ServerError';
    this.errorId = options?.errorId ?? randomUUID();
    Object.defineProperties(this, {
      errorContext: {
        value: errorContext,
        enumerable: false,
        configurable: false,
        writable: false,
      },
      options: {
        value: options,
        enumerable: false,
        configurable: false,
        writable: false,
      },
    });
    Object.setPrototypeOf(this, new.target.prototype);
    if (options?.stack !== undefined) this.stack = options.stack;
    else Error.captureStackTrace(this, this.constructor);
  }

  /**
   * Returns the intentionally small public representation of this error.
   * Driver errors, bind values, credentials, and stack traces remain available
   * through explicit error handling APIs but are not serialized accidentally.
   */
  public toJSON(): {
    name: string;
    message: string;
    errorId: string;
    timestamp: string;
  } {
    return {
      name: this.name,
      message: this.message,
      errorId: this.errorId,
      timestamp: this.timestamp.toISOString(),
    };
  }

  /**
   * Returns existing ServerError instances and wraps other errors or values.
   * @param errorObject - Value to wrap, with optional message and error ID overrides.
   * @returns The existing ServerError or a wrapper that preserves an Error's cause and stack.
   */
  public static ensure(errorObject: {
    error: unknown;
    message?: string;
    errorId?: string;
  }): ServerError {
    if (ServerError.isServerError(errorObject.error)) {
      return errorObject.error;
    } else if (ServerError.isNodeError(errorObject.error)) {
      return new ServerError(
        errorObject.message ?? errorObject.error.message,
        errorObject.error,
        {
          cause: errorObject.error,
          stack: errorObject.error.stack,
          errorId: errorObject.errorId,
        }
      );
    }
    const messageString =
      errorObject.error instanceof Error
        ? errorObject.error.message
        : safeStringify(errorObject.error);
    return new ServerError(
      errorObject.message ?? messageString,
      errorObject.error,
      { errorId: errorObject.errorId }
    );
  }

  /**
   * @deprecated Use {@link ServerError.ensure}. This alias will be removed in v5.
   * @param errorObject - Options forwarded to ServerError.ensure.
   * @returns The same result as ServerError.ensure.
   */
  public static ENSURE_SERVER_ERROR(
    errorObject: Parameters<typeof ServerError.ensure>[0]
  ): ServerError {
    return ServerError.ensure(errorObject);
  }

  /**
   * Checks if the given value is an instance of ServerError.
   * @param error The value to check.
   * @returns True if the value is an instance of ServerError, false otherwise.
   */
  protected static isServerError(error: unknown): error is ServerError {
    return error instanceof ServerError;
  }
  /**
   * Checks if the given value is an instance of the built-in Node.js Error class.
   * @param error The value to check.
   * @returns True if the value is an instance of the built-in Node.js Error class, false otherwise.
   */
  protected static isNodeError(error: unknown): error is Error {
    return error instanceof Error;
  }
}
