import { describe, it, expect } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  const base = { DATABASE_URL: 'postgresql://x', JWT_SECRET: 's' };

  it('applies defaults for optional variables', () => {
    const c = loadConfig(base);
    expect(c.PORT).toBe(4000);
    expect(c.UPLOAD_DIR).toBe('./uploads');
  });

  it('throws naming JWT_SECRET when missing', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgresql://x' })).toThrow(/JWT_SECRET/);
  });

  it('throws naming DATABASE_URL when missing', () => {
    expect(() => loadConfig({ JWT_SECRET: 's' })).toThrow(/DATABASE_URL/);
  });

  it('reads PORT from the environment', () => {
    expect(loadConfig({ ...base, PORT: '5000' }).PORT).toBe(5000);
  });
});
