/**
 * @fileOverview Library-private helpers. Not exported from the package entry point, so code
 * outside this library cannot reach them, or the members keyed by these symbols.
 */

import StateMachineError from './StateMachineError';

/** Keys the AsyncStateMachine method that queues a trigger raised from inside a state action. */
export const TRIGGER_INTERNAL: unique symbol = Symbol('triggerInternal');

/** Every option a machine constructor accepts. */
const MACHINE_OPTIONS = ['context', 'entryAction', 'exitAction'];

/**
 * Throws unless a machine constructor was called as `(name, options?)`. A context passed directly
 * as the second argument, or a misspelled option, would otherwise be ignored without any sign.
 * TypeScript catches most of these; this covers plain JavaScript.
 * @param name The machine's name, for error reporting.
 * @param options The second constructor argument.
 * @param extra Any further constructor arguments.
 */
export function checkMachineOptions(name: string, options: object, extra: unknown[]): void {
  const fail = (problem: string): never => {
    throw new StateMachineError(
      name,
      `State Machine (${name}) - ${problem} Expected (name, { context, entryAction, exitAction }).`
    );
  };
  if (extra.length > 0) {
    fail('Too many constructor arguments.');
  }
  // Class instances, arrays and functions are contexts passed by mistake, not options.
  const prototype: unknown =
    typeof options === 'object' && options !== null ? Object.getPrototypeOf(options) : undefined;
  if (prototype !== null && (!prototype || Object.getPrototypeOf(prototype) !== null)) {
    fail('The second constructor argument must be a plain options object.');
  }
  const unknown = Object.keys(options).find((key: string): boolean => {
    return !MACHINE_OPTIONS.includes(key);
  });
  if (unknown !== undefined) {
    fail(`Unknown option: ${unknown}.`);
  }
}
