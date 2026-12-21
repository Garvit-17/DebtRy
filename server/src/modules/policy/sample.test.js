import { describe, it, expect } from 'vitest';
import { rulesJsonSchema } from '../rule-engine/schema.js';
import { getSamplePolicy } from './sample.js';

describe('getSamplePolicy', () => {
  it('parses against rulesJsonSchema', () => {
    expect(rulesJsonSchema.safeParse(getSamplePolicy()).success).toBe(true);
  });
});
