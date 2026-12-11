import { describe, expect, it } from 'vitest';

import {
  AsyncState,
  AsyncStateMachine,
  State,
  StateMachine,
  StateMachineError
} from '../src/index';

/** Runs `action` and returns the StateMachineError it throws. */
function _errorFrom(action: () => unknown): StateMachineError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(StateMachineError);
    return error as StateMachineError;
  }
  throw new Error('Expected a StateMachineError.');
}

// Both machines expose the same definition API, so the synchronous parts run against each.
describe.each([
  ['StateMachine', StateMachine, State],
  ['AsyncStateMachine', AsyncStateMachine, AsyncState]
])('%s: definition', (label, machineClass, stateClass) => {
  // The two classes share this surface; the cast lets one test body cover both.
  const create = (name: string, ...args: unknown[]): StateMachine => {
    return Reflect.construct(machineClass, [name, ...args]) as StateMachine;
  };
  const createState = (...args: unknown[]): State => {
    return Reflect.construct(stateClass, args) as State;
  };

  it.each(['Choosing tile', 'choosingTile', 'CHOOSING_TILE', 'a:b', ' padded ', '日本', '!'])(
    'keeps the id %j exactly as written',
    (id: string) => {
      const m = create('m');
      const s = m.createState(id);
      expect(s.id).toBe(id);
      expect(s.name).toBe(id);
      expect(m.getStateById(id)).toBe(s);
      expect([...m.states.keys()]).toEqual([id]);
    }
  );

  it('matches state ids exactly', () => {
    const m = create('m');
    m.createState('My State');
    expect(m.getStateById('my-state')).toBeUndefined();
    expect(m.getStateById('my state')).toBeUndefined();
  });

  it('allows ids that differ only in spelling, and rejects true duplicates', () => {
    const m = create('m');
    m.createState('My State');
    m.createState('my-state');
    expect(m.states.size).toBe(2);
    expect(() => {
      m.createState('My State');
    }).toThrow('State exists: My State.');
  });

  it('finds a state by its id, not its display name', () => {
    const m = create('m');
    const s = m.createState('Choosing tile', { id: 'choosing' });
    expect(m.getStateById('choosing')).toBe(s);
    expect(m.getStateById('Choosing tile')).toBeUndefined();
  });

  it('rejects an empty name when there is no id', () => {
    const m = create('m');
    expect(() => {
      m.createState('');
    }).toThrow('State id must be a non-empty string');
  });

  it('keys transitions by the trigger id exactly as written', () => {
    const m = create('m');
    const a = m.createState('a');
    const b = m.createState('b');
    a.addTransition('pickTile', b);
    a.addTransition('pick-tile', b);
    m.addGlobalTransition('goHome', a);

    expect([...a.transitions.keys()]).toEqual(['pickTile', 'pick-tile']);
    expect(a.getTransition('pickTile')?.triggerId).toBe('pickTile');
    expect(a.getTransition('a:pickTile')).toBeUndefined();
    expect([...m.globalTransitions.keys()]).toEqual(['goHome']);
    expect(m.globalTransitions.get('goHome')?.triggerId).toBe('goHome');
  });

  it('rejects duplicate local and global transitions', () => {
    const m = create('m');
    const a = m.createState('a');
    const b = m.createState('b');
    a.addTransition('go', b);
    const local = _errorFrom(() => {
      a.addTransition('go', a);
    });
    expect(local.message).toContain('Transition exists: a:go.');
    expect(local.trigger).toBe('go');

    m.addGlobalTransition('home', a);
    const global = _errorFrom(() => {
      m.addGlobalTransition('home', b);
    });
    expect(global.message).toContain('Global transition exists: home.');
    expect(global.trigger).toBe('home');
    expect(m.globalTransitions.get('home')?.targetState).toBe(a);
  });

  it('rejects a state constructed for another machine', () => {
    const m = create('mine');
    const foreign = createState(create('other'), 'x');
    expect(() => {
      m.addState(foreign);
    }).toThrow('State (x) belongs to a different state machine (other).');
    expect(m.states.size).toBe(0);
  });

  it('escapes Mermaid syntax in free-form ids', () => {
    const m = create('m');
    const a = m.createState('Step #1: pick; go');
    a.addTransition('say "hi":\nnow', m.createState('b', true));
    expect(m.toMermaid()).toBe(
      [
        'stateDiagram-v2',
        '  state "Step #35;1#58; pick#59; go" as s0',
        '  state "b" as s1',
        '  [*] --> s0',
        '  s0 --> s1 : say #quot;hi#quot;#58; now',
        '  s1 --> [*]'
      ].join('\n')
    );
  });

  describe('constructor', () => {
    it.each([
      ['no options', []],
      ['undefined options', [undefined]],
      ['empty options', [{}]],
      ['options without a prototype', [Object.create(null)]],
      ['every option', [{ context: 1, entryAction: undefined, exitAction: undefined }]]
    ])('accepts %s', (...[, args]: [string, unknown[]]) => {
      expect(create('m', ...args).name).toBe('m');
    });

    class Context {
      public score = 0;
    }
    it.each([
      ['a 4.x context', [{ score: 0 }], 'Unknown option: score.'],
      ['a removed 4.1 option', [{ globalFallback: true }], 'Unknown option: globalFallback.'],
      ['a class instance', [new Context()], 'must be a plain options object'],
      ['an empty array', [[]], 'must be a plain options object'],
      ['null', [null], 'must be a plain options object'],
      ['a function', [Context], 'must be a plain options object'],
      ['a 4.x positional action', [undefined, Context], 'Too many constructor arguments.'],
      ['4.x context and options', [undefined, {}], 'Too many constructor arguments.']
    ])('rejects %s', (...[, args, message]: [string, unknown[], string]) => {
      const error = _errorFrom(() => {
        return create('m', ...args);
      });
      expect(error.message).toContain(`State Machine (m) - `);
      expect(error.message).toContain(message);
      expect(error.message).toContain('Expected (name, { context, entryAction, exitAction }).');
    });
  });
});

describe('types', () => {
  interface ICtx {
    score: number;
  }

  it('infers the context, and accepts a machine without one', () => {
    const m = new StateMachine('m', { context: { score: 1 } });
    m.createState('a', {
      entryAction: (state, ctx): void => {
        ctx.score += 1;
      }
    });
    m.start();
    const plain: StateMachine = new StateMachine('m');
    const typed = new StateMachine<undefined, 'a', 'go'>('m');
    const actions: StateMachine = new StateMachine('m', {
      exitAction: (): boolean => {
        return true;
      }
    });
    expect([plain.name, typed.name, actions.name]).toEqual(['m', 'm', 'm']);
  });

  it('rejects the removed 4.x forms at compile time', () => {
    const ctx: ICtx = { score: 0 };
    // Compile-time checks only; never called.
    const typeChecks = (): void => {
      // @ts-expect-error the context goes in the options object
      new StateMachine<ICtx>('m', ctx);
      // @ts-expect-error positional actions were removed
      new StateMachine<ICtx>('m', { context: ctx }, undefined);
      // @ts-expect-error globalFallback was removed
      new AsyncStateMachine('m', { globalFallback: true });
      const m = new StateMachine('m');
      // @ts-expect-error the boolean was removed
      m.trigger('done', true);
      // @ts-expect-error the boolean was removed
      m.canTrigger('done', true);
      // @ts-expect-error a machine has a name, not an id
      void m.id;
    };
    void typeChecks;
  });

  it('types transition keys', () => {
    const m = new StateMachine<undefined, 'a' | 'b', 'go'>('m');
    const a = m.createState('a');
    a.addTransition('go', m.createState('b'));
    const keys: 'go'[] = [...a.transitions.keys()];
    expect(keys).toEqual(['go']);
    // @ts-expect-error 'og' is not a declared trigger
    expect(a.getTransition('og')).toBeUndefined();
  });
});

describe('triggers match exactly', () => {
  it('sync', () => {
    const m = new StateMachine('m');
    const a = m.createState('Start Here');
    const b = m.createState('b');
    a.addTransition('pickTile', b);
    m.start();
    for (const wrong of ['pick-tile', 'PickTile', 'Start Here:pickTile']) {
      expect(m.canTrigger(wrong)).toBe(false);
      const error = _errorFrom(() => {
        m.trigger(wrong);
      });
      expect(error.message).toBe(
        `State Machine (m) - Invalid Transition - triggerId: Start Here:${wrong}.`
      );
      expect(error.trigger).toBe(wrong);
      expect(error.state).toBe('Start Here');
    }
    m.trigger('pickTile');
    expect(m.currentState).toBe(b);
  });

  it('async', async () => {
    const m = new AsyncStateMachine('m');
    const a = m.createState('a');
    const b = m.createState('b');
    a.addTransition('pickTile', b);
    await m.start();
    await expect(m.trigger('pick-tile')).rejects.toMatchObject({ trigger: 'pick-tile' });
    await m.trigger('pickTile');
    expect(m.currentState).toBe(b);
  });
});

describe('global transitions apply in every state', () => {
  it('uses the global transition only when the state has none of its own (sync)', () => {
    const m = new StateMachine('m');
    const a = m.createState('a');
    const b = m.createState('b');
    const c = m.createState('c');
    a.addTransition('next', b);
    m.addGlobalTransition('next', c);
    m.start(a);
    m.trigger('next');
    expect(m.currentState).toBe(b); // a's own transition wins
    expect(m.canTrigger('next')).toBe(true);
    m.trigger('next');
    expect(m.currentState).toBe(c); // b has none, so the global one applies
  });

  it('{ global: true } skips the local transition (sync)', () => {
    const m = new StateMachine('m');
    const a = m.createState('a');
    const b = m.createState('b');
    const c = m.createState('c');
    a.addTransition('next', b);
    a.addTransition('local', b);
    m.addGlobalTransition('next', c);
    m.start(a);
    expect(m.canTrigger('local', { global: true })).toBe(false);
    const error = _errorFrom(() => {
      m.trigger('local', { global: true });
    });
    expect(error.message).toContain('Invalid Transition - triggerId: local.');
    m.trigger('next', { global: true });
    expect(m.currentState).toBe(c);
  });

  it('behaves the same on the async machine, including from inside actions', async () => {
    const m = new AsyncStateMachine('m');
    const a = m.createState('a');
    const b = m.createState('b', {
      entryAction: async (state): Promise<void> => {
        await state.trigger('done');
      }
    });
    const c = m.createState('c');
    a.addTransition('next', b);
    a.addTransition('jump', b);
    m.addGlobalTransition('done', a);
    m.addGlobalTransition('jump', c);
    await m.start(a);
    await m.trigger('next');
    expect(m.currentState).toBe(a);
    await expect(m.trigger('next', { global: true })).rejects.toThrow('triggerId: next.');
    await m.trigger('jump', { global: true });
    expect(m.currentState).toBe(c);
  });

  it('throws when a local self-transition blocks, rather than falling through', () => {
    const m = new StateMachine('m');
    const a = m.createState('a');
    const b = m.createState('b');
    a.addTransition('go', a);
    m.addGlobalTransition('go', b);
    m.start(a);
    expect(m.canTrigger('go')).toBe(false);
    expect(() => {
      m.trigger('go');
    }).toThrow('Already in state');
  });

  it('still reports a trigger that matches nothing', () => {
    const m = new StateMachine('m');
    m.createState('a');
    m.start();
    expect(() => {
      m.trigger('missing');
    }).toThrow('Invalid Transition - triggerId: a:missing.');
  });
});

describe('start() checks identity, not just the id', () => {
  it('sync', () => {
    const m = new StateMachine('m');
    m.createState('start');
    const foreign = new StateMachine('other').createState('start');
    expect(() => {
      m.start(foreign);
    }).toThrow('Start state (start) is not part of this machine.');
    expect(m.started).toBe(false);
  });

  it('async', async () => {
    const m = new AsyncStateMachine('m');
    m.createState('start');
    const foreign = new AsyncStateMachine('other').createState('start');
    await expect(m.start(foreign)).rejects.toThrow('is not part of this machine.');
    expect(m.started).toBe(false);
  });
});

describe('sync reset(true) from inside an action', () => {
  it('restarts before running triggers queued after it', () => {
    const m = new StateMachine('m');
    let visits = 0;
    const a = m.createState('a', {
      entryAction: (state): void => {
        visits += 1;
        if (visits === 1) {
          m.reset(true);
          state.trigger('go');
        }
      }
    });
    const b = m.createState('b', true);
    a.addTransition('go', b);
    m.start();
    expect(visits).toBe(2);
    expect(m.currentState).toBe(b);
    expect(m.busy).toBe(false);
  });

  it('starts a machine that has never started, and throws with no states', () => {
    const m = new StateMachine('m');
    expect(() => {
      m.reset(true);
    }).toThrow('No states have been defined.');
    const a = m.createState('a');
    m.reset(true);
    expect(m.currentState).toBe(a);
  });
});

describe('snapshots use exact ids', () => {
  it('round-trips ids that 4.x would have rewritten', () => {
    const build = (): StateMachine => {
      const m = new StateMachine('m');
      const a = m.createState('First State');
      a.addTransition('go', m.createState('secondState'));
      return m;
    };
    const m = build();
    m.start();
    m.trigger('go');
    expect(m.snapshot()).toEqual({
      stateId: 'secondState',
      previousStateId: 'First State',
      startStateId: 'First State'
    });
    const restored = build();
    restored.restore(m.snapshot());
    expect(restored.currentState?.id).toBe('secondState');
    expect(restored.previousState?.id).toBe('First State');
  });

  it('restores 4.x snapshots when states keep their old ids', () => {
    const m = new StateMachine('m');
    expect(() => {
      m.createState('Choosing tile');
      m.restore({ stateId: 'choosing-tile' });
    }).toThrow('Unknown state id: choosing-tile.');
    const migrated = new StateMachine('m');
    const s = migrated.createState('Choosing tile', { id: 'choosing-tile' });
    migrated.restore({ stateId: 'choosing-tile' });
    expect(migrated.currentState).toBe(s);
  });
});
