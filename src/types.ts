/**
 * @fileOverview Option and data types shared by the sync and async state machines.
 */

/** Options for a single transition, passed to `addTransition()` / `addGlobalTransition()`. */
export interface ITransitionOptions {
  /**
   * Allow this transition to target the state it starts from. The state is exited and entered
   * again: exit actions run (and can block it), listeners are notified, and entry actions run.
   * `previousState` is left unchanged. Defaults to `false`, which throws `Already in state`.
   */
  reenter?: boolean;
}

/** Options for `trigger()` and `canTrigger()`. */
export interface ITriggerOptions {
  /**
   * Skip the current state's own transitions and use the global transition with this trigger id.
   * Rarely needed: a plain trigger already falls back to the global transition when the current
   * state has none of its own. Defaults to `false`.
   */
  global?: boolean;
}

/** Options for a new state. */
export interface IStateOptions<TStateId extends string = string> {
  /** The state's id, when it should differ from the name. Defaults to the name, unchanged. */
  id?: TStateId;
  /** Whether the state is a completed state. Defaults to `false`. */
  isComplete?: boolean;
}

/** A plain, JSON-serializable record of where a machine is. Returned by `snapshot()`. */
export interface IStateMachineSnapshot<TStateId extends string = string> {
  /** The id of the current state. */
  stateId: TStateId;
  /** The id of the previous state, if there is one. */
  previousStateId?: TStateId;
  /** The id of the state `reset(true)` restarts from, if known. */
  startStateId?: TStateId;
}

/** Options for `restore()`. */
export interface IRestoreOptions {
  /**
   * Run the restored state's entry actions (state and machine) and notify transition listeners,
   * as `start()` does. Defaults to `false`: the machine continues exactly where it left off.
   */
  runEntry?: boolean;
}
