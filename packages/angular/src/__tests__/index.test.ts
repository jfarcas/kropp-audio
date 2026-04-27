import { describe, expect, it } from 'vitest';

describe('Angular wrapper exports', () => {
  it('should export types', async () => {
    const mod = await import('../index');
    expect(mod).toBeDefined();
  });
});
