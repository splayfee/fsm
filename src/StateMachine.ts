/**
 * @fileOverview This file holds the StateMachine class definition.
 * @author <a href="mailto:david@edium.com">David LaTour</a>
 */

import State, { ICreateStateOptions, TEntryActionFn, TExitActionFn } from './State';
import StateMachineError from './StateMachineError';
import Transition from './Transition';
import { IValidationResult, toDot, toMermaid, validateGraph } from './graph';
import { checkMachineOptions } from './internal';
import {
  IRestoreOptions,
  IStateMachineSnapshot,
  ITransitionOptions,
  ITriggerOptions
} from './types';

/** Describes a completed state change. Passed to every `onTransition` listener. */
export interface ITransitionEvent<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> {
  /** The state that was exited, or undefined when the machine was just started. */
  from?: State<TContext, TStateId, TTriggerId>;
  /** The state that was entered. */
  to: State<TContext, TStateId, TTriggerId>;
  /** The trigger id as it was passed to `trigger()`; undefined for `start()`, `gotoPrevious()` and `restore()`. */
  trigger?: TTriggerId;
}

export type TTransitionListenerFn<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> = (event: ITransitionEvent<TContext, TStateId, TTriggerId>) => void;

/** Options for a new `StateMachine`. All are optional. */
export interface IStateMachineOptions<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> {
  /** An object passed to every state and machine action. */
  context?: TContext;
  /** Fires after the state's own entry action whenever any state is entered. */
  entryAction?: TEntryActionFn<TContext, TStateId, TTriggerId>;
  /** Fires after the state's own exit action whenever any state is exited. Can block the exit. */
  exitAction?: TExitActionFn<TContext, TStateId, TTriggerId>;
}

/**
 * This class defines a new state machine. The state machine takes in
 * multiple states which hold transitions. It changes state on behalf
 * of each state and enforces transition rules. An application can have
 * multiple state machines.
 *
 * @typeParam TContext The context object passed to every action.
 * @typeParam TStateId A union of the valid state ids. Defaults to `string`.
 * @typeParam TTriggerId A union of the valid trigger ids. Defaults to `string`.
 */
export default class StateMachine<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> {
  /**
   * Instantiates a new state machine.
   * @param name A name for this state machine, shown in diagrams and error messages.
   * @param options The context passed to every action, and machine-level entry and exit actions.
   */
  public constructor(name: string, options?: IStateMachineOptions<TContext, TStateId, TTriggerId>);
  public constructor(
    name: string,
    options: IStateMachineOptions<TContext, TStateId, TTriggerId> = {},
    ...extra: unknown[]
  ) {
    checkMachineOptions(name, options, extra);
    this._name = name;
    this._context = options.context;
    this._entryAction = options.entryAction;
    this._exitAction = options.exitAction;
  }

  /** Fires when this state is entered. */
  private _entryAction?: TEntryActionFn<TContext, TStateId, TTriggerId>;

  /** Fires when this state attempts to exit. Can be blocked. */
  private _exitAction?: TExitActionFn<TContext, TStateId, TTriggerId>;

  /** This state machine's name. */
  private _name: string;

  /** An optional context that will automatically be sent to every state action. */
  private _context?: TContext;

  /** A collection of all possible global machine transitions between states. */
  private _transitions = new Map<TTriggerId, Transition<TContext, TStateId, TTriggerId>>();

  /** A collection of all possible states for this state machine. */
  private _states = new Map<TStateId, State<TContext, TStateId, TTriggerId>>();

  /** Listeners notified after every state change. */
  private _transitionListeners = new Set<TTransitionListenerFn<TContext, TStateId, TTriggerId>>();

  /** Flag that indicates the state machine is currently processing a transition. */
  private _busy = false;

  /**
   * Work waiting to run, in order. Anything requested from inside a state action (a trigger,
   * `gotoPrevious()`, `reset()` or `restore()`) is queued here and runs once the current
   * transition completes.
   */
  private _queue: (() => void)[] = [];

  /** The state that should be entered when the machine is first started. */
  private _startState?: State<TContext, TStateId, TTriggerId> = undefined;

  /** The current state of the machine. */
  private _currentState?: State<TContext, TStateId, TTriggerId> = undefined;

  /** The previous state of the machine; undefined if there is no previous state. */
  private _previousState?: State<TContext, TStateId, TTriggerId> = undefined;

  /**
   * Runs a job, then any jobs queued while it ran. Calls made from inside a state action land here
   * while busy and are queued instead of running on the same call stack, so every transition
   * completes (exit, state change, entry) before the next one starts.
   * @param job The work to run.
   */
  private _run(job: () => void): void {
    this._queue.push(job);
    if (this._busy) {
      return;
    }

    this._busy = true;
    try {
      while (this._queue.length > 0) {
        this._queue.shift()!();
      }
    } catch (error) {
      // Drop anything queued behind the failed job so it can't fire on a later, unrelated trigger.
      this._queue = [];
      throw error;
    } finally {
      this._busy = false;
    }
  }

  /**
   * Throws if the machine cannot accept a trigger because it has not started or has completed.
   * @param triggerId The trigger id, for error reporting.
   */
  private _assertCanTrigger(triggerId: string): void {
    if (!this.started) {
      this.throwError('Cannot trigger if the machine has not started.', triggerId);
    }
    if (this.isComplete) {
      this.throwError('Cannot trigger if the machine has completed.', triggerId);
    }
  }

  /**
   * Returns the registered state with this id, or throws.
   * @param id The state id.
   */
  private _requireState(id: TStateId): State<TContext, TStateId, TTriggerId> {
    const state = this.getStateById(id);
    if (!state) {
      this.throwError(`Unknown state id: ${id}.`);
    }
    return state;
  }

  /** Returns the first state that was added, the default start state, or throws if there are none. */
  private _firstState(): State<TContext, TStateId, TTriggerId> {
    const first = this._states.values().next().value;
    if (!first) {
      this.throwError('No states have been defined. The state machine cannot be started.');
    }
    return first;
  }

  /** This state machine's name, shown in diagrams and error messages. */
  public get name(): string {
    return this._name;
  }

  /** Flag that indicates the state machine is currently processing a transition. */
  public get busy(): boolean {
    return this._busy;
  }

  /** Flag that indicates whether the state machine is in a completed state. */
  public get isComplete(): boolean {
    let isComplete = false;
    if (this._currentState) {
      isComplete = this._currentState.isComplete;
    }
    return isComplete;
  }

  /** Returns the current state object or undefined if not set. */
  public get currentState(): State<TContext, TStateId, TTriggerId> | undefined {
    return this._currentState;
  }

  /** Returns the previous state object or undefined if not set. */
  public get previousState(): State<TContext, TStateId, TTriggerId> | undefined {
    return this._previousState;
  }

  /** Flag that indicates whether the state machine has started. */
  public get started(): boolean {
    return this._currentState instanceof State;
  }

  /**
   * Returns states registered with this state machine, keyed by state id.
   */
  public get states(): ReadonlyMap<TStateId, State<TContext, TStateId, TTriggerId>> {
    return this._states;
  }

  /** Returns the global transitions registered with this state machine, keyed by trigger id. */
  public get globalTransitions(): ReadonlyMap<
    TTriggerId,
    Transition<TContext, TStateId, TTriggerId>
  > {
    return this._transitions;
  }

  // ----------------------------------------------------------
  // METHODS
  // ----------------------------------------------------------

  /**
   * Makes `newState` current, notifies listeners and runs entry actions. Exit actions are not run.
   * @param newState The state to enter.
   * @param trigger The trigger id that caused the change, if any.
   */
  private _enter(newState: State<TContext, TStateId, TTriggerId>, trigger?: TTriggerId): void {
    const from = this._currentState;
    // A re-entry (self-transition) keeps previousState pointing at the state before it, and
    // entering from no state (start, restore) leaves it as is.
    if (from && newState !== from) {
      this._previousState = from;
    }
    this._currentState = newState;

    // Notify listeners before entry actions so that transitions triggered from inside an
    // entry action are reported in the order they happen.
    for (const listener of this._transitionListeners) {
      listener({ from, to: newState, trigger });
    }

    // Perform an entrance action if it exists
    if (newState.entryAction) {
      newState.entryAction(newState, this._context as TContext);
    }
    if (this._entryAction) {
      this._entryAction(newState, this._context as TContext);
    }
  }

  /**
   * This method changes the state of the state machine.
   * @param newState The new state of the machine.
   * @param trigger The trigger id that caused the change, if any.
   * @param reenter Whether the machine may re-enter the current state.
   */
  private _changeState(
    newState: State<TContext, TStateId, TTriggerId>,
    trigger?: TTriggerId,
    reenter = false
  ): void {
    let allowExit = true;

    // Throw an error if the machine is already in the requested state.
    if (newState === this._currentState && !reenter) {
      this.throwError(`Already in state: currentState: ${this._currentState.name}.`);
    }

    // Perform exit actions if they exist. Both run; either one can block the state change.
    if (this._currentState?.exitAction) {
      allowExit = this._currentState.exitAction(this._currentState, this._context as TContext);
    }

    if (this._currentState && this._exitAction) {
      const machineAllowExit = this._exitAction(this._currentState, this._context as TContext);
      allowExit = allowExit && machineAllowExit;
    }

    // The current state can cancel the state change request if necessary.
    if (allowExit) {
      this._enter(newState, trigger);
    }
  }

  /**
   * Finds the transition for a trigger: the current state's own transition if it has one,
   * otherwise the global transition with the same id.
   * @param triggerId The trigger id.
   * @param options `{ global: true }` considers only global transitions.
   */
  private _findTransition(
    triggerId: TTriggerId,
    options?: ITriggerOptions
  ): Transition<TContext, TStateId, TTriggerId> | undefined {
    const local = options?.global ? undefined : this._currentState?.getTransition(triggerId);
    return local ?? this._transitions.get(triggerId);
  }

  /**
   * This method handles all transitions from state to state. It receives a message used to determine which transition to execute.
   * @param triggerId The trigger id.
   * @param options The options passed to `trigger()`.
   */
  private _transitionHandler(triggerId: TTriggerId, options?: ITriggerOptions): void {
    const transition = this._findTransition(triggerId, options);
    if (!transition) {
      const scope = options?.global ? '' : `${this._currentState!.id}:`;
      this.throwError(`Invalid Transition - triggerId: ${scope}${triggerId}.`, triggerId);
    }
    this._changeState(transition.targetState, triggerId, transition.reenter);
  }

  /**
   * Adds a new state to the state machine.
   * @param state A new state instance that was constructed for this machine.
   */
  public addState(state: State<TContext, TStateId, TTriggerId>): void {
    if (this._states.has(state.id)) {
      this.throwError(`State exists: ${state.id}.`);
    }
    if (this.started) {
      this.throwError('Cannot add a state once the machine has started.');
    }
    if (state.stateMachine !== this) {
      this.throwError(
        `State (${state.name}) belongs to a different state machine (${state.stateMachine.name}).`
      );
    }
    this._states.set(state.id, state);
  }

  /**
   * Adds a transition that applies in every state. `trigger(id)` uses the current state's own
   * transition for that id if it has one, and otherwise this one.
   * @param triggerId The trigger id that fires this transition, matched exactly.
   * @param targetState The target state.
   * @param options Optional transition options. `{ reenter: true }` allows the trigger to fire
   * while the machine is already in `targetState`, re-entering it.
   */
  public addGlobalTransition(
    triggerId: TTriggerId,
    targetState: State<TContext, TStateId, TTriggerId>,
    options?: ITransitionOptions
  ): void {
    if (this.started) {
      this.throwError('Cannot add a transition once the machine has started.', triggerId);
    }
    if (this._transitions.has(triggerId)) {
      this.throwError(`Global transition exists: ${triggerId}.`, triggerId);
    }
    if (targetState.stateMachine !== this) {
      this.throwError(
        `Target state (${targetState.name}) belongs to a different state machine (${targetState.stateMachine.name}).`,
        triggerId
      );
    }
    this._transitions.set(
      triggerId,
      new Transition<TContext, TStateId, TTriggerId>(triggerId, targetState, options)
    );
  }

  /**
   * Returns true if `trigger()` would find a valid transition for this trigger right now.
   * Never throws. Exit actions are not run, so a transition reported as valid can still be
   * blocked by an exit action.
   * @param triggerId A unique identifier for the trigger.
   * @param options `{ global: true }` considers only global transitions.
   */
  public canTrigger(triggerId: TTriggerId, options?: ITriggerOptions): boolean {
    if (!this.started || this.isComplete) {
      return false;
    }
    const transition = this._findTransition(triggerId, options);
    return (
      transition !== undefined &&
      (transition.reenter || transition.targetState !== this._currentState)
    );
  }

  /**
   * Creates a new state and adds it to this state machine. States can be created and added manually as well.
   * @param name A unique name for the new state. Also its id, exactly as written.
   * @param isComplete Boolean that indicates whether the state is a completed state.
   * @param entryAction An optional action that fires whenever the state machine enters this state.
   * @param exitAction An optional action that fires whenever the state machine exits this state.
   * @returns The newly created state.
   */
  public createState(
    name: TStateId,
    isComplete?: boolean,
    entryAction?: TEntryActionFn<TContext, TStateId, TTriggerId>,
    exitAction?: TExitActionFn<TContext, TStateId, TTriggerId>
  ): State<TContext, TStateId, TTriggerId>;
  /**
   * Creates a new state and adds it to this state machine.
   * @param name A unique name for the new state. Also its id, exactly as written.
   * @param options Completion flag and entry/exit actions.
   * @returns The newly created state.
   */
  public createState(
    name: TStateId,
    options?: Omit<ICreateStateOptions<TContext, TStateId, TTriggerId>, 'id'>
  ): State<TContext, TStateId, TTriggerId>;
  /**
   * Creates a new state whose id differs from its name and adds it to this state machine.
   * @param name A descriptive name for the new state, for display.
   * @param options The state's `id`, completion flag and entry/exit actions.
   * @returns The newly created state.
   */
  public createState(
    name: string,
    options: ICreateStateOptions<TContext, TStateId, TTriggerId> & { id: TStateId }
  ): State<TContext, TStateId, TTriggerId>;
  public createState(
    name: string,
    isCompleteOrOptions: boolean | ICreateStateOptions<TContext, TStateId, TTriggerId> = false,
    entryAction?: TEntryActionFn<TContext, TStateId, TTriggerId>,
    exitAction?: TExitActionFn<TContext, TStateId, TTriggerId>
  ): State<TContext, TStateId, TTriggerId> {
    const options: ICreateStateOptions<TContext, TStateId, TTriggerId> =
      typeof isCompleteOrOptions === 'boolean'
        ? { isComplete: isCompleteOrOptions, entryAction, exitAction }
        : isCompleteOrOptions;
    const state = new State<TContext, TStateId, TTriggerId>(
      this,
      name,
      options as ICreateStateOptions<TContext, TStateId, TTriggerId> & { id: TStateId }
    );
    state.entryAction = options.entryAction;
    state.exitAction = options.exitAction;
    this.addState(state);
    return state;
  }

  /**
   * This method returns the state machine to the previous state if there is one.
   * Called from inside a state action, it runs once the current transition completes.
   */
  public gotoPrevious(): void {
    this._run((): void => {
      if (this._previousState) {
        this._changeState(this._previousState);
      }
    });
  }

  /**
   * Returns the state with this id.
   * @param id The state id, matched exactly.
   * @returns The state, or undefined if there is none with this id.
   */
  public getStateById(id: TStateId): State<TContext, TStateId, TTriggerId> | undefined {
    return this._states.get(id);
  }

  /**
   * Registers a listener that is called after every state change, once exit actions have allowed
   * it and before entry actions run.
   * @param listener The listener to call.
   * @returns A function that removes the listener.
   */
  public onTransition(listener: TTransitionListenerFn<TContext, TStateId, TTriggerId>): () => void {
    this._transitionListeners.add(listener);
    return (): void => {
      this.offTransition(listener);
    };
  }

  /**
   * Removes a listener registered with `onTransition`.
   * @param listener The listener to remove.
   */
  public offTransition(listener: TTransitionListenerFn<TContext, TStateId, TTriggerId>): void {
    this._transitionListeners.delete(listener);
  }

  /**
   * Starts the state machine, throwing it into its starting state.
   * @param startState An optional start state, the default is the first state that was added to the machine.
   */
  public start(startState?: State<TContext, TStateId, TTriggerId>): void {
    const firstState = this._firstState();

    // Don't restart the machine if it's already started.
    if (this._currentState) {
      this.throwError('The state machine has already started.');
    }

    // Compared by identity: another machine's state may have the same id.
    const initialState = startState ?? firstState;
    if (this._states.get(initialState.id) !== initialState) {
      this.throwError(`Start state (${initialState.name}) is not part of this machine.`);
    }

    this._startState = initialState;
    this._run((): void => {
      this._changeState(initialState);
    });
  }

  /**
   * Resets the state machine. Exit actions are not run.
   * @param restart An optional flag that indicates the state machine should be restarted after reset.
   */
  public reset(restart = false): void {
    // Called from inside a state action, the reset runs once the current transition completes.
    this._run((): void => {
      this._previousState = undefined;
      this._currentState = undefined;
      if (restart) {
        // Entered within this job, not through start(), which would queue it behind any triggers
        // the action raised after calling reset().
        this._startState ??= this._firstState();
        this._changeState(this._startState);
      }
    });
  }

  /**
   * Returns a plain, JSON-serializable record of the current, previous and start states, for
   * saving and later passing to `restore()`.
   */
  public snapshot(): IStateMachineSnapshot<TStateId> {
    if (!this._currentState) {
      this.throwError('Cannot take a snapshot before the machine has started.');
    }
    const snapshot: IStateMachineSnapshot<TStateId> = { stateId: this._currentState.id };
    if (this._previousState) {
      snapshot.previousStateId = this._previousState.id;
    }
    if (this._startState) {
      snapshot.startStateId = this._startState.id;
    }
    return snapshot;
  }

  /**
   * Puts the machine into the states recorded by `snapshot()`. Works whether or not the machine
   * has started; exit actions are not run, as with `reset()`. By default entry actions are not run
   * and listeners are not notified, so the machine continues exactly where it left off. Unknown
   * state ids throw before anything changes. Called from inside a state action, the restore runs
   * once the current transition completes.
   * @param snapshot A snapshot taken from this machine (or one with the same state ids).
   * @param options `{ runEntry: true }` runs the restored state's entry actions, as `start()` does.
   */
  public restore(snapshot: IStateMachineSnapshot<TStateId>, options: IRestoreOptions = {}): void {
    const state = this._requireState(snapshot.stateId);
    const previous =
      snapshot.previousStateId === undefined
        ? undefined
        : this._requireState(snapshot.previousStateId);
    const start =
      snapshot.startStateId === undefined ? undefined : this._requireState(snapshot.startStateId);

    this._run((): void => {
      this._startState = start ?? this._startState ?? state;
      this._previousState = previous;
      if (options.runEntry) {
        this._currentState = undefined;
        this._enter(state);
      } else {
        this._currentState = state;
      }
    });
  }

  /**
   * This method throws an error with state machine details prefixed to the message.
   * @param message The message to be prefixed.
   * @param trigger Optional trigger.
   */
  public throwError(message: string, trigger?: string): never {
    throw new StateMachineError(
      this._name,
      `State Machine (${this._name}) - ${message}`,
      this._currentState?.name,
      trigger
    );
  }

  /**
   * Checks the machine's structure without running it. Reports registered states that cannot be
   * reached from the start state, non-complete states with no way out, and transitions that target
   * states never added to this machine.
   * @param startState The state to analyze from. Defaults to the start state if the machine has
   * started, otherwise the first state that was added.
   */
  public validate(startState?: State<TContext, TStateId, TTriggerId>): IValidationResult {
    return validateGraph(this, startState ?? this._startState);
  }

  /**
   * Returns a Mermaid `stateDiagram-v2` definition of this machine.
   * @param startState The state to mark as initial. Defaults as in `validate()`.
   */
  public toMermaid(startState?: State<TContext, TStateId, TTriggerId>): string {
    return toMermaid(this, startState ?? this._startState);
  }

  /**
   * Returns a Graphviz DOT definition of this machine.
   * @param startState The state to mark as initial. Defaults as in `validate()`.
   */
  public toDot(startState?: State<TContext, TStateId, TTriggerId>): string {
    return toDot(this, startState ?? this._startState);
  }

  /**
   * Emits a new trigger message which causes the state machine to transition to a new state.
   * Called from inside a state action, the trigger is queued and runs once the current transition
   * completes; the outermost call returns only after every queued trigger has run.
   * @param triggerId A unique identifier for the trigger.
   * @param options `{ global: true }` skips the current state's own transitions and uses the global one.
   */
  public trigger(triggerId: TTriggerId, options?: ITriggerOptions): void {
    this._assertCanTrigger(triggerId);
    this._run((): void => {
      // Checked again when the trigger runs: an earlier queued job may have completed the machine.
      this._assertCanTrigger(triggerId);
      // Resolved when the trigger runs, so a trigger queued from an exit action applies to the
      // state being entered.
      this._transitionHandler(triggerId, options);
    });
  }
}
