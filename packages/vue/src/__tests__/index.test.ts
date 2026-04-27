import { describe, expect, it } from 'vitest';

describe('Vue wrapper exports', () => {
  it('should export types', async () => {
    const mod = await import('../index');
    expect(mod).toBeDefined();
  });
});
