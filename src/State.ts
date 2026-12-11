/**
 * @fileOverview This file holds the State class definition.
 * @author <a href="mailto:david@edium.com">David LaTour</a>
 */

import type StateMachine from './StateMachine';
import Transition from './Transition';
import type { IStateOptions, ITransitionOptions, ITriggerOptions } from './types';

export type TEntryActionFn<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> = (state: State<TContext, TStateId, TTriggerId>, context: TContext) => void;
export type TExitActionFn<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> = (state: State<TContext, TStateId, TTriggerId>, context: TContext) => boolean;

/** Options for `createState()`: state options plus its entry and exit actions. */
export interface ICreateStateOptions<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> extends IStateOptions<TStateId> {
  /** An optional action that fires whenever the state machine enters this state. */
  entryAction?: TEntryActionFn<TContext, TStateId, TTriggerId>;
  /** An optional action that fires whenever the state machine exits this state. Can block the exit. */
  exitAction?: TExitActionFn<TContext, TStateId, TTriggerId>;
}

/** This class defines a new state for the state machine. */
export default class State<
  TContext = unknown,
  TStateId extends string = string,
  TTriggerId extends string = string
> {
  /**
   * Instantiates a new state.
   * @param stateMachine The state machine this state is associated with.
   * @param name The state's name. Also its id, exactly as written, unless `id` is given.
   * @param isCompleteOrOptions Whether the state is a completed state, or a state options object.
   */
  public constructor(
    stateMachine: StateMachine<TContext, TStateId, TTriggerId>,
    name: TStateId,
    isCompleteOrOptions?: boolean | Omit<IStateOptions<TStateId>, 'id'>
  );
  public constructor(
    stateMachine: StateMachine<TContext, TStateId, TTriggerId>,
    name: string,
    options: IStateOptions<TStateId> & { id: TStateId }
  );
  public constructor(
    stateMachine: StateMachine<TContext, TStateId, TTriggerId>,
    name: string,
    isCompleteOrOptions: boolean | IStateOptions<TStateId> = false
  ) {
    const options: IStateOptions<TStateId> =
      typeof isCompleteOrOptions === 'boolean'
        ? { isComplete: isCompleteOrOptions }
        : isCompleteOrOptions;
    const id = options.id === undefined ? (name as TStateId) : options.id;
    if (typeof id !== 'string' || id === '') {
      stateMachine.throwError(`State id must be a non-empty string (state: ${name}).`);
    }
    this._stateMachine = stateMachine;
    this._name = name;
    this._id = id;
    this._isComplete = options.isComplete ?? false;
  }

  /** A collection of transitions that are allowed for this state. */
  private _transitions = new Map<TTriggerId, Transition<TContext, TStateId, TTriggerId>>();

  /** The state machine this state is associated with. */
  private _stateMachine: StateMachine<TContext, TStateId, TTriggerId>;

  /** The state machine this state is associated with. */
  public get stateMachine(): StateMachine<TContext, TStateId, TTriggerId> {
    return this._stateMachine;
  }

  /** The local transitions registered on this state, keyed by trigger id. */
  public get transitions(): ReadonlyMap<TTriggerId, Transition<TContext, TStateId, TTriggerId>> {
    return this._transitions;
  }

  private _name: string;
  /** The state's name, shown in diagrams and error messages. */
  public get name(): string {
    return this._name;
  }

  private _id: TStateId;
  /** The state's unique id within its machine: the `id` option if given, otherwise the name. */
  public get id(): TStateId {
    return this._id;
  }

  private _isComplete: boolean;
  /** Optional Flag that indicates whether the state is a completed state. */
  public get isComplete(): boolean {
    return this._isComplete;
  }

  /** An optional action that is invoked whenever the state machine enters this state. */
  public entryAction?: TEntryActionFn<TContext, TStateId, TTriggerId>;

  /** An optional action that is invoked whenever the state machine exits this state. */
  public exitAction?: TExitActionFn<TContext, TStateId, TTriggerId>;

  //-----------------------------------------------------------------------
  // METHODS
  //-----------------------------------------------------------------------

  /**
   * Adds a local transition from this state to a new target state.
   * @param triggerId The trigger id that fires this transition, matched exactly.
   * @param targetState The target state to enter upon transition.
   * @param options Optional transition options. `{ reenter: true }` allows `targetState` to be this state.
   */
  public addTransition(
    triggerId: TTriggerId,
    targetState: State<TContext, TStateId, TTriggerId>,
    options?: ITransitionOptions
  ): void {
    if (this._stateMachine.started) {
      this._stateMachine.throwError(
        'Cannot add a transition once the machine has started.',
        triggerId
      );
    }
    if (this._transitions.has(triggerId)) {
      this._stateMachine.throwError(`Transition exists: ${this.id}:${triggerId}.`, triggerId);
    }
    if (targetState.stateMachine !== this._stateMachine) {
      this._stateMachine.throwError(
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
   * Returns this state's own transition for a trigger, or undefined. Global transitions are on
   * `machine.globalTransitions`.
   * @param triggerId The trigger id, matched exactly.
   */
  public getTransition(
    triggerId: TTriggerId
  ): Transition<TContext, TStateId, TTriggerId> | undefined {
    return this._transitions.get(triggerId);
  }

  /**
   * Triggers the state machine which will attempt to transition to a new state.
   * @param triggerId A unique identifier for the trigger.
   * @param options `{ global: true }` skips this state's own transitions and uses the global one.
   */
  public trigger(triggerId: TTriggerId, options?: ITriggerOptions): void {
    this._stateMachine.trigger(triggerId, options);
  }
}
