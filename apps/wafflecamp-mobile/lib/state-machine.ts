type TransitionRule<S extends string, Ctx> = S | { to: S; guard: (ctx: Ctx) => boolean };

type TransitionMap<S extends string, Ctx> = Record<S, readonly TransitionRule<S, Ctx>[]>;

export interface StateMachine<S extends string, Ctx = void> {
  canTransition(from: S, to: S, ...args: Ctx extends void ? [] : [ctx: Ctx]): boolean;
  transition(from: S, to: S, ...args: Ctx extends void ? [] : [ctx: Ctx]): S;
  validNextStates(from: S, ...args: Ctx extends void ? [] : [ctx: Ctx]): readonly S[];
  states: readonly S[];
}

export function createStateMachine<S extends string, Ctx = void>(
  name: string,
  transitions: TransitionMap<S, Ctx>,
): StateMachine<S, Ctx> {
  const states = Object.keys(transitions) as S[];

  function canTransition(from: S, to: S, ...args: Ctx extends void ? [] : [ctx: Ctx]): boolean {
    const ctx = args[0] as Ctx;
    const rules = transitions[from];
    if (!rules) return false;
    return rules.some((rule) => {
      if (typeof rule === 'string') return rule === to;
      return rule.to === to && rule.guard(ctx);
    });
  }

  function transition(from: S, to: S, ...args: Ctx extends void ? [] : [ctx: Ctx]): S {
    if (!canTransition(from, to, ...args)) {
      throw new Error(`[${name}] Cannot transition from '${from}' to '${to}'`);
    }
    return to;
  }

  function validNextStates(from: S, ...args: Ctx extends void ? [] : [ctx: Ctx]): readonly S[] {
    const ctx = args[0] as Ctx;
    const rules = transitions[from];
    if (!rules) return [];
    return rules
      .filter((rule) => {
        if (typeof rule === 'string') return true;
        return rule.guard(ctx);
      })
      .map((rule) => (typeof rule === 'string' ? rule : rule.to));
  }

  return { canTransition, transition, validNextStates, states };
}
