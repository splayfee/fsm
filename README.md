# Edium Finite State Machine

## Overview

**Edium FSM** is a lightweight, flexible finite state machine written in TypeScript. It works in both the browser and Node.js, supports local and global transitions, entry/exit/decide actions, blocked transitions, and optional context objects passed to all state actions.

It comes in two flavors that share one API: a synchronous `StateMachine` and an asynchronous `AsyncStateMachine` for `await`-driven work (client/server apps, workflows, async game logic). Both run every transition to completion before starting the next one, so actions can safely trigger further transitions.

> **Upgrading?** 5.0 has breaking changes. See [Breaking changes from 4.1.0](#breaking-changes-from-410), and also [Migrating from 3.x](#migrating-from-3x) if you're on 3.x. The [CHANGELOG](CHANGELOG.md) lists everything in each release.

---

## Features

- Unlimited number of states.
- One or more completed states.
- Optional “go to previous state” behavior.
- Throws errors on invalid transitions.
- Entry, exit, and decide actions.
- Exit actions can block transitions.
- Reset and optional restart behavior.
- Local transitions, which belong to one state.
- Global transitions, which apply in every state unless the state has its own.
- Trigger-driven state changes, queued safely when raised from inside an action.
- Optional context object passed to all actions.
- **Async FSM option** for `await`-driven logic.
- Transition listeners (`onTransition`) for logging and tracing.
- Non-throwing `canTrigger()` checks and read-only access to registered transitions.
- Structural validation (`validate()`) for unreachable and dead-end states.
- Diagram export to Mermaid and Graphviz DOT.
- Typed state and trigger ids (optional) that catch typos at compile time.
- Ids are exactly the strings you write.
- Opt-in self-transitions (re-entering the current state).
- `snapshot()` / `restore()` for saving and resuming a machine.
- Zero runtime dependencies. ESM and CommonJS builds with TypeScript types.

---

## Installation

```bash
pnpm install @edium/fsm
```

---

## Tests & Coverage

The codebase is fully unit-tested, with 100% line coverage. All code is linted, formatted and type-checked.

---

# Synchronous Machine

### Importing

```ts
import { State, StateMachine } from '@edium/fsm';
```

```js
const { State, StateMachine } = require('@edium/fsm');
```

### Example

```ts
const entryAction = (state, context) => {
  state.trigger('next');
};

const exitAction = (state, context) => {
  return true;
};

const decideAction = (state, context) => {
  const index = context.randomize();
  if (index === 0) {
    state.trigger('gotoThree');
  } else if (index === 1) {
    state.trigger('gotoFour');
  }
};

const finalAction = (state) => {};

const context = {
  randomize: () => Math.floor(Math.random() * 2)
};

const stateMachine = new StateMachine('My first state machine', { context });

const s1 = stateMachine.createState('My first state', { entryAction });
const s2 = stateMachine.createState('My second state', { entryAction: decideAction, exitAction });
const s3 = stateMachine.createState('My third state', { entryAction });
const s4 = stateMachine.createState('My fourth state', { entryAction });
const s5 = stateMachine.createState('My fifth and final state', {
  isComplete: true,
  entryAction: finalAction
});

s1.addTransition('next', s2);
s2.addTransition('gotoThree', s3);
s2.addTransition('gotoFour', s4);
s3.addTransition('next', s5);
s4.addTransition('next', s5);

stateMachine.start(s1);
```

---

# Asynchronous Machine

This example implements a safe asynchronous state machine that does not allow the user to directly change the state during running work.

> **IMPORTANT**
> Inside entry/exit actions, trigger through the **state** (`state.triggerInternal()`, or its equivalent `state.trigger()`), never through **asyncStateMachine.trigger()**. Triggers sent through the state are queued and run once the current transition finishes. While any transition is running (including `start()`), `asyncStateMachine.trigger()` and `asyncStateMachine.gotoPrevious()` are rejected with `State Machine is busy.`

> **Note on timing**
> Inside an action, `await state.triggerInternal(...)` _schedules_ the transition; it runs after the current action returns, so code after the `await` still sees the current state. (Waiting for the queued transition there would deadlock, because the queue is waiting on that same action.) The outer `start()` / `trigger()` promise resolves only after every queued transition has run, and rejects if any of them fails; in that case the rest of the queue is discarded. The sync machine follows the same rules, without promises.

### Importing

```ts
import { AsyncState, AsyncStateMachine } from '@edium/fsm';
```

```js
const { AsyncState, AsyncStateMachine } = require('@edium/fsm');
```

### Example

```ts
const entryAction = async (state, context) => {
  // Safe: internal triggers are queued if the machine is already busy.
  await state.triggerInternal('next');
};

const exitAction = async (state, context) => {
  return true;
};

const decideAction = async (state, context) => {
  const index = context.randomize();
  if (index === 0) {
    await state.triggerInternal('gotoThree');
  } else if (index === 1) {
    await state.triggerInternal('gotoFour');
  }
};

const finalAction = async (state) => {};

const context = {
  randomize: () => Math.floor(Math.random() * 2)
};

const asyncStateMachine = new AsyncStateMachine('My first async state machine', { context });

const s1 = asyncStateMachine.createState('My first state', { entryAction });
const s2 = asyncStateMachine.createState('My second state', {
  entryAction: decideAction,
  exitAction
});
const s3 = asyncStateMachine.createState('My third state', { entryAction });
const s4 = asyncStateMachine.createState('My fourth state', { entryAction });
const s5 = asyncStateMachine.createState('My fifth and final state', {
  isComplete: true,
  entryAction: finalAction
});

s1.addTransition('next', s2);
s2.addTransition('gotoThree', s3);
s2.addTransition('gotoFour', s4);
s3.addTransition('next', s5);
s4.addTransition('next', s5);

await asyncStateMachine.start(s1);
```

---

# Common Patterns

## State and trigger ids

**Ids are exactly the strings you write.** A state's name is its id, and a trigger matches only the id its transition was added with.

```ts
const choosing = machine.createState('choosingTile');
choosing.id; // 'choosingTile'
machine.getStateById('choosingTile'); // the state

choosing.addTransition('tilePicked', next);
machine.trigger('tilePicked'); // matches
machine.trigger('tile-picked'); // throws: Invalid Transition
```

To show people a different label, give the state a separate `id`. The name is then only for display, in diagrams and error messages, so you can reword or translate it without breaking lookups or saved snapshots:

```ts
const choosing = machine.createState('Choosing tile', { id: 'choosingTile' });
choosing.id; // 'choosingTile'
choosing.name; // 'Choosing tile'
```

## Typed states and triggers

Declare your state and trigger ids as unions to catch typos at compile time. Both type parameters default to `string`, so untyped code doesn't change.

```ts
type StateId = 'idle' | 'choosingTile' | 'done';
type TriggerId = 'pick' | 'back' | 'finish';

const m = new StateMachine<Ctx, StateId, TriggerId>('composer', { context: ctx });
const idle = m.createState('idle');
const done = m.createState('Done!', { id: 'done', isComplete: true });
idle.addTransition('finish', done);

m.trigger('finsh'); // ✗ compile error
m.getStateById('dnoe'); // ✗ compile error
m.currentState?.id; // StateId
```

With typed ids, the name passed to `createState(name)` must be one of the declared ids, unless you pass a separate `{ id }`.

## Typed context

Actions receive the machine's context as a required, typed second argument:

```ts
const machine = new StateMachine('game', { context: { score: 0 } });
machine.createState('scoring', {
  entryAction: (state, ctx) => {
    ctx.score += 1; // ctx is { score: number }
  }
});
```

The context type is inferred from the `context` option. If you create a machine without a context, actions receive `undefined`.

## Options

Everything a machine or state takes beyond its name is a named option, and all of them are optional:

```ts
const machine = new StateMachine('game', {
  context, // passed to every action
  entryAction, // runs after the state's own entry action, for every state
  exitAction // runs after the state's own exit action, for every state; can block
});

const done = machine.createState('done', { isComplete: true, entryAction, exitAction });
```

`createState(name, isComplete, entryAction, exitAction)` also works. `AsyncStateMachine` takes the same options, with async actions.

## 1. State Guards (Blocking Transitions)

```ts
const guardedExit = (state, ctx) => {
  return ctx.isAllowed === true;
};
```

## 2. Global Transitions

A global transition applies in every state. When you send a trigger, the current state's own transition for it wins; if the state has none, the global transition fires. The code sending the trigger doesn't need to know which kind it is.

```ts
machine.addGlobalTransition('cancel', idle); // from any state...
confirming.addTransition('cancel', editing); // ...except that confirming handles it itself

machine.trigger('cancel'); // confirming -> editing; any other state -> idle
machine.canTrigger('cancel'); // follows the same rule
```

In the rare case where you need to skip the current state's own transition and force the global one, say so:

```ts
machine.trigger('cancel', { global: true });
```

## Self-transitions

By default, a transition to the current state throws `Already in state`. Pass `{ reenter: true }` to allow it. The state's exit actions run (and can block the transition), listeners are notified, and its entry actions run again. `previousState` is left unchanged, so `gotoPrevious()` still returns to the state before.

```ts
upkeep.addTransition('handled', upkeep, { reenter: true });
machine.addGlobalTransition('refresh', board, { reenter: true }); // also works for global transitions
```

## Saving and resuming

`snapshot()` returns a plain, JSON-serializable object. `restore()` puts a machine, started or not, back into those states. By default it does **not** run entry actions or notify listeners, so a restored machine continues exactly where it left off.

```ts
const saved = JSON.stringify(machine.snapshot());
// { "stateId": "deploy", "previousStateId": "turnStart", "startStateId": "turnStart" }

const restored = buildMachine(); // same states, not started
restored.restore(JSON.parse(saved));
restored.trigger('end'); // carries on from 'deploy'
```

- `restore(snapshot, { runEntry: true })` runs the restored state's entry actions and notifies listeners, as `start()` does.
- Exit actions of the state being replaced are not run, as with `reset()`.
- An unknown state id throws before anything changes.
- In the sync machine, a `restore()` called from inside an action is queued. The async machine's `restore()` returns a promise and rejects while the machine is busy, like `reset()`.

## 3. Sub-State Machines (Hierarchical Composition)

```ts
const sub = new StateMachine('sub');
const parent = new StateMachine('parent');

parent.createState('runSub', {
  entryAction: () => {
    sub.start();
  }
});
```

## 4. Async Workflows

```ts
const entry = async (s, ctx) => {
  const data = await fetch('/api/data').then((r) => r.json());
  ctx.data = data;
  // Safe: internal triggers are queued if the machine is already busy.
  await s.triggerInternal('next');
};
```

## 5. Observing Transitions

```ts
const unsubscribe = machine.onTransition(({ from, to, trigger }) => {
  logger.info(`${from?.name ?? '(start)'} -> ${to.name} via ${trigger ?? '(none)'}`);
});

// later
unsubscribe(); // or machine.offTransition(listener)
```

Listeners run after exit actions have allowed the change and before entry actions, and transitions are reported in the order they happen. `trigger` is the id passed to `trigger()`, and is `undefined` for `start()`, `gotoPrevious()` and `restore({ runEntry: true })`. Listeners are synchronous and are not awaited by the async machine. A listener that throws aborts the transition at that point.

## 6. Introspection

```ts
if (machine.canTrigger('next')) {
  machine.trigger('next');
}

state.transitions; // ReadonlyMap of the state's own transitions, keyed by trigger id
machine.globalTransitions; // ReadonlyMap of global transitions, keyed by trigger id
state.stateMachine; // the machine a state belongs to
```

`canTrigger(triggerId, options?)` never throws. It accepts the same options as `trigger()`. It returns `false` if the machine hasn't started or has completed, if no transition matches, or if the transition targets the current state without `reenter`. It does not run exit actions, so a transition it reports as valid can still be blocked. On the async machine it ignores the busy flag.

## 7. Validation and Diagrams

```ts
const result = machine.validate();
// { valid, unreachable: string[], deadEnds: string[], unregisteredTargets: string[] }

console.log(machine.toMermaid()); // Mermaid stateDiagram-v2
console.log(machine.toDot()); // Graphviz DOT
```

- **unreachable**: states that can't be reached from the start state (the machine's start state once started, otherwise the first state added, or one you pass in).
- **deadEnds**: states that aren't complete but have no transition to another state.
- **unregisteredTargets**: states used as transition targets that were never added to the machine.

Global transitions count as available from every state. In diagrams they're drawn from every non-complete state (dashed in DOT, labeled `(global)` in Mermaid).

## 8. Error Handling

All internal errors are thrown as `StateMachineError`:

- `error.message` – Prefixed message: `State Machine (My Machine) - …`
- `error.machine` – State machine name
- `error.state` – Current state name (if any)
- `error.trigger` – Trigger id, as passed to `trigger()` (if any)

You can `instanceof StateMachineError` to distinguish FSM errors from other errors.

Mistakes in how a machine is put together throw straight away: a duplicate state id, a second transition for the same trigger on one state (or a second global one), a state or target that belongs to another machine, an unknown machine option, or changing the machine after it has started.

---

# Behavior Notes & Known Limitations

- **Exit actions are combined.** When a state has an exit action and the machine also has one, both run, and the transition proceeds only if **both** return `true`.
- **Run to completion.** A trigger requested from inside an action or an `onTransition` listener is queued and runs after the current transition finishes. In the sync machine, so are `gotoPrevious()` and `reset()`. Queued work runs in order, and each trigger is resolved against the state current when it runs.
- **Endless trigger cycles never stop.** If entry actions keep triggering each other with no completed state in between, the machine loops forever instead of overflowing the stack.
- **Listeners are synchronous.** A listener that throws aborts the transition at that point: the new state is current but its entry action hasn't run. The error propagates to the caller.
- **Holding a state reference.** In the async machine, `state.trigger()` is queued (not rejected) while the machine is busy, even when called from outside an action. External code should call `machine.trigger()`.
- **`reset()` does not run exit actions.** If exit actions do cleanup (timers, subscriptions), run that cleanup yourself before calling `reset()`.

---

# Upgrading

## Breaking changes from 4.1.0

5.0 makes the best behavior the only behavior. The settings and alternative forms that kept older behavior available are gone. TypeScript reports everything marked **TS**; the others change at runtime, so check for them yourself.

| What changed                                                       | What to do                                                                                   |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| [State ids are no longer kebab-cased](#state-ids)                  | Compare against the name you wrote, or pass `{ id }` to keep an old id                       |
| [Trigger ids are no longer kebab-cased](#trigger-ids)              | Spell a trigger the same way in `addTransition()` and `trigger()`                            |
| [A plain trigger reaches global transitions](#global-transitions)  | Delete `globalFallback: true` (**TS**)                                                       |
| [The boolean `sendGlobal` argument is gone](#global-transitions)   | Delete it, or use `{ global: true }` (**TS**)                                                |
| [The constructor takes `(name, options)`](#constructor)            | Move the context and actions into the options object (**TS**)                                |
| `warnOnIdChange` is gone                                           | Delete it; ids are never changed now (**TS**)                                                |
| `machine.id` is gone                                               | Use `machine.name` (**TS**)                                                                  |
| `state.transitions` and `getTransition()` use the plain trigger id | Use `'go'` rather than `'my-state:go'`. `transition.triggerId` and `error.trigger` match too |
| A second global transition for the same trigger throws             | Remove the duplicate. Before, the last one silently won                                      |
| `addState()` and `start()` reject another machine's state          | Use the machine's own states. Before, some were accepted and corrupted the machine           |
| The `IMachineOptions` and `TTriggerOptions` types are gone         | Use `IStateMachineOptions` / `IAsyncStateMachineOptions` and `ITriggerOptions` (**TS**)      |

### State ids

```ts
const s = machine.createState('Choosing tile');
// 4.x: s.id === 'choosing-tile'
// 5.0: s.id === 'Choosing tile'
```

Names that were already kebab-case keep the same id. For any others, look for code that uses the kebab-cased form: `state.id` comparisons, `getStateById()`, and keys of `machine.states`.

**If you've saved snapshots or ids, do this before upgrading.** `restore()` throws `Unknown state id` for an old id such as `'choosing-tile'`. Pass the old id explicitly and existing saves keep working:

```ts
machine.createState('Choosing tile', { id: 'choosing-tile' });
```

### Trigger ids

`trigger('pickTile')` no longer matches a transition added as `'pick-tile'`; it throws `Invalid Transition`. [Typed trigger ids](#typed-states-and-triggers) turn any mismatch into a compile error.

### Global transitions

```ts
// 4.x
new StateMachine('composer', undefined, { globalFallback: true });
machine.trigger('done', true);

// 5.0
new StateMachine('composer');
machine.trigger('done');
```

There are two differences to check for:

- `trigger('x')` used to throw when only a global transition matched. Now it fires.
- `trigger('x', true)` used to ignore the current state's own `'x'` transition. If a state has both and you want the global one, use `{ global: true }`.

### Constructor

```ts
// 4.x
new StateMachine('game', context);
new StateMachine('game', context, entryAction, exitAction);
new StateMachine('game', context, { entryAction, exitAction });

// 5.0
new StateMachine('game', { context });
new StateMachine('game', { context, entryAction, exitAction });
```

In plain JavaScript the old forms throw a `StateMachineError` that shows the new one. The one exception is an empty `{}` passed as the context: it looks like empty options, so actions receive `undefined`.

## Migrating from 3.x

Everything in [Breaking changes from 4.1.0](#breaking-changes-from-410) applies, plus these runtime changes made in 4.0. Each one fixes a 3.x bug:

1. **`asyncMachine.trigger(id, sendGlobal, true)` no longer exists.** The third "internal" argument let any caller skip the busy check. Use `state.triggerInternal(id)` or `state.trigger(id)` from inside actions.
2. **Triggers raised inside an action run after the current transition completes**, in both machines. In 3.x the sync machine ran them immediately, nested inside the action. So code that reads `machine.currentState` _after_ `state.trigger()` within the same action now sees the state the action belongs to, not the next one. The outer `start()` / `trigger()` call still returns only after every queued transition has run. Move any "after the transition" logic into the next state's entry action or an `onTransition` listener.
3. **Async: `start()` and `gotoPrevious()` set the busy flag.** A `machine.trigger()` or `machine.gotoPrevious()` sent while another transition (including `start()`) is still running is rejected with `State Machine is busy.` rather than interleaving with it. `await` each call before making the next. Inside actions, use `state.trigger()` / `state.triggerInternal()`, which are queued.
4. **Async: `machine.gotoPrevious()` and `machine.reset()` can't be called from inside an action.** The machine is busy at that point, so they're rejected. Use a transition instead, or call them after the outer `await` returns. The sync machine queues both, so they work from inside actions.
5. **`state.addTransition()` throws once the machine has started**, matching `addState()` and `addGlobalTransition()`. Define all transitions before `start()`, or `reset()` first.
6. **Exit actions are combined:** if both a state and its machine have exit actions, the transition proceeds only if both return `true`. In 3.x the machine-level result silently overrode the state's.
7. **Transitions must target a state of the same machine.** `addTransition()` / `addGlobalTransition()` throw for a state that belongs to another machine.
8. **A failing queued trigger discards the rest of the queue**, and queued triggers re-check that the machine hasn't completed before running.

---

Created by Edium Interactive LLC.
