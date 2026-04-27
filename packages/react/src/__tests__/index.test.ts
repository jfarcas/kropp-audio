import { describe, expect, it } from 'vitest';

describe('React wrapper exports', () => {
  it('should export types', async () => {
    const mod = await import('../index');
    expect(mod).toBeDefined();
  });
});
