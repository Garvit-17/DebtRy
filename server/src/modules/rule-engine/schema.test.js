import { describe, it, expect } from 'vitest';
import { rulesJsonSchema } from './schema.js';

// The mvp-build-guide.md 4.1 example, used as the canonical valid policy.
const SAMPLE_POLICY = {
  rules: [
    {
      name: 'Principal waiver',
      component: 'principal',
      when: {
        all: [
          { field: 'principal_waiver', op: '<=', value: 20000 },
          { field: 'principal_waiver_pct', op: '<=', value: 20 },
        ],
      },
      then: [
        { level: 1, designations: ['ACM'], type: 'AND' },
        { level: 2, designations: ['ZCM'], type: 'AND' },
      ],
      else: [{ level: 1, designations: ['CEO'], type: 'AND' }],
    },
  ],
};

const fieldsWithErrors = (r) => r.error.issues.map((i) => i.path.join('.'));

describe('rulesJsonSchema', () => {
  it('accepts the sample policy', () => {
    expect(rulesJsonSchema.safeParse(SAMPLE_POLICY).success).toBe(true);
  });

  it('accepts an empty rules array', () => {
    expect(rulesJsonSchema.safeParse({ rules: [] }).success).toBe(true);
  });

  it('rejects an unknown component', () => {
    const bad = structuredClone(SAMPLE_POLICY);
    bad.rules[0].component = 'late_fee';
    const r = rulesJsonSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('rules.0.component');
  });

  it('rejects an unknown condition field', () => {
    const bad = structuredClone(SAMPLE_POLICY);
    bad.rules[0].when.all[0].field = 'customer_mood';
    const r = rulesJsonSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('rules.0.when.all.0.field');
  });

  it('rejects an unknown operator', () => {
    const bad = structuredClone(SAMPLE_POLICY);
    bad.rules[0].when.all[0].op = '=~';
    const r = rulesJsonSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('rules.0.when.all.0.op');
  });

  it('rejects an unknown designation', () => {
    const bad = structuredClone(SAMPLE_POLICY);
    bad.rules[0].then[0].designations = ['XYZ'];
    const r = rulesJsonSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('rules.0.then.0.designations.0');
  });

  it('rejects an empty designations array', () => {
    const bad = structuredClone(SAMPLE_POLICY);
    bad.rules[0].then[0].designations = [];
    const r = rulesJsonSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('rules.0.then.0.designations');
  });

  it('rejects a level number below 1', () => {
    const bad = structuredClone(SAMPLE_POLICY);
    bad.rules[0].then[0].level = 0;
    const r = rulesJsonSchema.safeParse(bad);
    expect(r.success).toBe(false);
    expect(fieldsWithErrors(r)).toContain('rules.0.then.0.level');
  });
});
