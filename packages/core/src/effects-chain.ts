import type { Effect, EffectType } from './effects';
import { DEFAULT_EFFECT_PARAMS } from './effects';
import type { IEventBus } from './event-bus';
import type { ApplyEdit } from './undo-stack';

export class EffectsChain {
  private effects: Map<string, Effect> = new Map();
  private order: string[] = [];
  private eventBus: IEventBus<Record<string, unknown>>;
  private trackId: string;
  private applyEdit: ApplyEdit;

  /** Without `applyEdit`, the changes are not added to any history. */
  constructor(
    trackId: string,
    eventBus: IEventBus<Record<string, unknown>>,
    applyEdit: ApplyEdit = (_description, execute) => execute(),
  ) {
    this.trackId = trackId;
    this.eventBus = eventBus;
    this.applyEdit = applyEdit;
  }

  addEffect(type: EffectType, params?: Partial<Record<string, number>>): Effect {
    const id = createEffectId();
    const base = { ...DEFAULT_EFFECT_PARAMS[type] };
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined) base[k] = v;
      }
    }
    const effect: Effect = {
      id,
      type,
      params: base,
      bypassed: false,
    };
    const index = this.order.length;
    this.applyEdit(
      'add-effect',
      () => this.insertEffect(effect, index),
      () => this.deleteEffect(effect),
    );
    return effect;
  }

  /** Appends copies of the effects of another chain. Does not emit events. */
  copyFrom(source: EffectsChain): void {
    for (const effect of source.getAllEffects()) {
      const id = createEffectId();
      this.effects.set(id, { ...effect, id, params: { ...effect.params } });
      this.order.push(id);
    }
  }

  removeEffect(effectId: string): void {
    const effect = this.effects.get(effectId);
    if (!effect) return;
    const index = this.order.indexOf(effectId);
    this.applyEdit(
      'remove-effect',
      () => this.deleteEffect(effect),
      () => this.insertEffect(effect, index),
    );
  }

  private insertEffect(effect: Effect, index: number): void {
    this.effects.set(effect.id, effect);
    this.order.splice(index, 0, effect.id);
    this.eventBus.emit('effect:added', { trackId: this.trackId, effect });
  }

  private deleteEffect(effect: Effect): void {
    this.effects.delete(effect.id);
    this.order = this.order.filter((id) => id !== effect.id);
    this.eventBus.emit('effect:removed', { trackId: this.trackId, effect });
  }

  getEffect(effectId: string): Effect | undefined {
    return this.effects.get(effectId);
  }

  getAllEffects(): Effect[] {
    return this.order
      .map((id) => this.effects.get(id))
      .filter((effect): effect is Effect => effect !== undefined);
  }

  updateEffectParams(effectId: string, params: Partial<Record<string, number>>): void {
    const effect = this.effects.get(effectId);
    if (!effect) return;
    const previous = effect.params;
    const updated = { ...previous };
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) updated[k] = v;
    }
    if (Object.keys(updated).every((k) => updated[k] === previous[k])) return;

    const apply = (value: Record<string, number>) => {
      effect.params = value;
      this.eventBus.emit('effect:updated', { trackId: this.trackId, effect });
    };
    this.applyEdit(
      'update-effect',
      () => apply(updated),
      () => apply(previous),
      `${effectId}:${Object.keys(params).join()}`,
    );
  }

  setBypassed(effectId: string, bypassed: boolean): void {
    const effect = this.effects.get(effectId);
    if (!effect || effect.bypassed === bypassed) return;
    const apply = (value: boolean) => {
      effect.bypassed = value;
      this.eventBus.emit('effect:bypassed', { trackId: this.trackId, effect, bypassed: value });
    };
    this.applyEdit(
      'bypass-effect',
      () => apply(bypassed),
      () => apply(!bypassed),
    );
  }

  moveEffect(effectId: string, newIndex: number): void {
    const oldIndex = this.order.indexOf(effectId);
    if (oldIndex === -1) return;
    const previous = this.order;
    const moved = previous.filter((id) => id !== effectId);
    moved.splice(newIndex, 0, effectId);
    if (moved.every((id, i) => id === previous[i])) return;

    this.applyEdit(
      'move-effect',
      () => {
        this.order = [...moved];
      },
      () => {
        this.order = [...previous];
      },
    );
  }

  get hasActiveEffects(): boolean {
    return this.getAllEffects().some((fx) => !fx.bypassed);
  }
}

function createEffectId(): string {
  return `fx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}
