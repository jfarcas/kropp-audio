export function createMockCanvasContext(): CanvasRenderingContext2D {
  const calls: Array<{ method: string; args: unknown[] }> = [];

  const handler: ProxyHandler<object> = {
    get(_target: unknown, prop: string | symbol) {
      if (prop === '__calls') return calls;
      if (prop === 'canvas') return { width: 800, height: 400, style: {} };
      if (typeof prop === 'string') {
        return (...args: unknown[]) => {
          calls.push({ method: prop, args });
          if (prop === 'measureText') return { width: 50 };
          return undefined;
        };
      }
      return undefined;
    },
    set(_target: unknown, prop: string | symbol, value: unknown) {
      if (typeof prop === 'string') {
        calls.push({ method: prop, args: [value] });
      }
      return true;
    },
  };

  const ctx = new Proxy({} as object, handler);
  return ctx as unknown as CanvasRenderingContext2D;
}

export function getCalls(
  ctx: CanvasRenderingContext2D,
): Array<{ method: string; args: unknown[] }> {
  return (ctx as unknown as { __calls: Array<{ method: string; args: unknown[] }> }).__calls;
}

export function findCalls(
  ctx: CanvasRenderingContext2D,
  method: string,
): Array<{ method: string; args: unknown[] }> {
  return getCalls(ctx).filter((c) => c.method === method);
}
