/**
 * Reports an operation failure and preserves it when diagnostic code fails.
 * @param error - the primary failure.
 * @param report - the synchronous diagnostic to emit.
 * @returns the original failure, or both failures with the original as the cause.
 */
export function reportOperationError<T>(
  error: T,
  report: () => void
): T | AggregateError {
  try {
    report();
    return error;
  } catch (reportError: unknown) {
    return new AggregateError(
      [error, reportError],
      'Database operation and error reporting both failed',
      { cause: error }
    );
  }
}
