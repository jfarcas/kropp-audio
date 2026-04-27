export type EventCallback<T> = (payload: T) => void;

export interface IEventBus<Events extends Record<string, unknown>> {
  on<K extends string & keyof Events>(event: K, callback: EventCallback<Events[K]>): () => void;
  once<K extends string & keyof Events>(event: K, callback: EventCallback<Events[K]>): () => void;
  off<K extends string & keyof Events>(event: K, callback: EventCallback<Events[K]>): void;
  emit<K extends string & keyof Events>(event: K, payload: Events[K]): void;
  removeAllListeners(): void;
}

type EventHandler = EventCallback<unknown>;

export class EventBus<Events extends Record<string, unknown>> implements IEventBus<Events> {
  private listeners = new Map<string, Set<EventHandler>>();

  on<K extends string & keyof Events>(event: K, callback: EventCallback<Events[K]>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    const set = this.listeners.get(event);
    if (!set) return () => {};
    set.add(callback as EventHandler);
    return () => {
      this.off(event, callback);
    };
  }

  once<K extends string & keyof Events>(event: K, callback: EventCallback<Events[K]>): () => void {
    const wrapper: EventCallback<Events[K]> = (payload) => {
      this.off(event, wrapper);
      callback(payload);
    };
    return this.on(event, wrapper);
  }

  off<K extends string & keyof Events>(event: K, callback: EventCallback<Events[K]>): void {
    const set = this.listeners.get(event);
    if (set) {
      set.delete(callback as EventHandler);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    }
  }

  emit<K extends string & keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (set) {
      for (const cb of set) {
        cb(payload);
      }
    }
  }

  removeAllListeners(): void {
    this.listeners.clear();
  }
}
