import { describe, expect, it } from 'vitest';
import { EventBus } from '../event-bus';

interface TestEvents {
  'test:event': number;
  'test:void': undefined;
  'test:obj': { name: string };
}

describe('EventBus', () => {
  it('should subscribe and emit events', () => {
    const bus = new EventBus<TestEvents>();
    let received = 0;
    bus.on('test:event', (payload) => {
      received = payload;
    });
    bus.emit('test:event', 42);
    expect(received).toBe(42);
  });

  it('should support multiple listeners on same event', () => {
    const bus = new EventBus<TestEvents>();
    const results: number[] = [];
    bus.on('test:event', (p) => results.push(p * 2));
    bus.on('test:event', (p) => results.push(p * 3));
    bus.emit('test:event', 5);
    expect(results).toEqual([10, 15]);
  });

  it('should unsubscribe via off', () => {
    const bus = new EventBus<TestEvents>();
    let count = 0;
    const cb = () => {
      count++;
    };
    bus.on('test:event', cb);
    bus.emit('test:event', 1);
    bus.off('test:event', cb);
    bus.emit('test:event', 1);
    expect(count).toBe(1);
  });

  it('should unsubscribe via returned function', () => {
    const bus = new EventBus<TestEvents>();
    let count = 0;
    const unsub = bus.on('test:event', () => {
      count++;
    });
    bus.emit('test:event', 1);
    unsub();
    bus.emit('test:event', 1);
    expect(count).toBe(1);
  });

  it('should fire once listener only once', () => {
    const bus = new EventBus<TestEvents>();
    let count = 0;
    bus.once('test:event', () => {
      count++;
    });
    bus.emit('test:event', 1);
    bus.emit('test:event', 1);
    expect(count).toBe(1);
  });

  it('should handle void events', () => {
    const bus = new EventBus<TestEvents>();
    let called = false;
    bus.on('test:void', () => {
      called = true;
    });
    bus.emit('test:void', undefined as never);
    expect(called).toBe(true);
  });

  it('should handle object payloads', () => {
    const bus = new EventBus<TestEvents>();
    let received: { name: string } | null = null;
    bus.on('test:obj', (p) => {
      received = p;
    });
    bus.emit('test:obj', { name: 'hello' });
    expect(received).toEqual({ name: 'hello' });
  });

  it('should removeAllListeners', () => {
    const bus = new EventBus<TestEvents>();
    let count = 0;
    bus.on('test:event', () => count++);
    bus.on('test:obj', () => count++);
    bus.removeAllListeners();
    bus.emit('test:event', 1);
    bus.emit('test:obj', { name: 'x' });
    expect(count).toBe(0);
  });

  it('should not fail on emit with no listeners', () => {
    const bus = new EventBus<TestEvents>();
    expect(() => bus.emit('test:event', 1)).not.toThrow();
  });

  it('should not fail on off with unregistered callback', () => {
    const bus = new EventBus<TestEvents>();
    expect(() => bus.off('test:event', () => {})).not.toThrow();
  });
});
