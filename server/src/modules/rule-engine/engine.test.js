import { describe, it, expect } from 'vitest';
import { evaluatePolicy } from './engine.js';

// The mvp-build-guide.md 4.1 example: one principal rule, ACM+ZCM else CEO.
const PRINCIPAL_RULE = {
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
};

// Field names match POST /policy/preview's documented sample facts (mvp-build-guide.md Change 4).
const baseFacts = (overrides = {}) => ({
  principal_outstanding: 100000,
  interest_due: 50000,
  fees_due: 10000,
  principal_waiver: 0,
  interest_waiver: 0,
  charges_waiver: 0,
  current_dpd: 0,
  is_npa: false,
  ...overrides,
});

describe('evaluatePolicy: the 12-row mvp-build-guide.md test matrix', () => {
  // 1. principal waiver ₹15,000 (15%) -> L1 ACM, L2 ZCM
  it('row 1: within threshold uses the "then" branch', () => {
    const facts = baseFacts({ principal_waiver: 15000 });
    const { levels } = evaluatePolicy({ rules: [PRINCIPAL_RULE] }, facts);
    expect(levels).toEqual([
      { level: 1, designations: ['ACM'], type: 'AND' },
      { level: 2, designations: ['ZCM'], type: 'AND' },
    ]);
  });

  // 2. principal waiver ₹25,000 (25%) -> L1 CEO
  it('row 2: over threshold uses the "else" branch', () => {
    const facts = baseFacts({ principal_waiver: 25000 });
    const { levels } = evaluatePolicy({ rules: [PRINCIPAL_RULE] }, facts);
    expect(levels).toEqual([{ level: 1, designations: ['CEO'], type: 'AND' }]);
  });

  // 3. boundary: ₹20,000 and exactly 20% -> L1 ACM, L2 ZCM (<= inclusive)
  it('row 3: boundary values are inclusive', () => {
    const facts = baseFacts({ principal_waiver: 20000 });
    const { levels } = evaluatePolicy({ rules: [PRINCIPAL_RULE] }, facts);
    expect(levels).toEqual([
      { level: 1, designations: ['ACM'], type: 'AND' },
      { level: 2, designations: ['ZCM'], type: 'AND' },
    ]);
  });

  // 4. boundary: ₹20,000.01 -> L1 CEO
  it('row 4: just over the boundary falls through to "else"', () => {
    const facts = baseFacts({ principal_waiver: 20000.01 });
    const { levels } = evaluatePolicy({ rules: [PRINCIPAL_RULE] }, facts);
    expect(levels).toEqual([{ level: 1, designations: ['CEO'], type: 'AND' }]);
  });

  // 5. all waivers 0 -> error / empty route
  it('row 5: no waiver on any component yields an empty route', () => {
    const facts = baseFacts();
    const result = evaluatePolicy({ rules: [PRINCIPAL_RULE] }, facts);
    expect(result).toEqual({ levels: [], matchedRules: [] });
  });

  // 6. two rules apply; both put ZCM at level 2 -> one L2 with ZCM once
  it('row 6: two matched rules contributing to the same level merge designations', () => {
    const interestRule = {
      name: 'Interest waiver',
      component: 'interest',
      when: {
        all: [
          { field: 'interest_waiver', op: '<=', value: 10000 },
          { field: 'interest_waiver_pct', op: '<=', value: 50 },
        ],
      },
      then: [
        { level: 1, designations: ['NCM'], type: 'AND' },
        { level: 2, designations: ['ZCM'], type: 'AND' },
      ],
      else: [{ level: 1, designations: ['CEO'], type: 'AND' }],
    };
    const facts = baseFacts({ principal_waiver: 15000, interest_waiver: 5000 });
    const { levels, matchedRules } = evaluatePolicy({ rules: [PRINCIPAL_RULE, interestRule] }, facts);
    expect(levels).toEqual([
      { level: 1, designations: ['ACM', 'NCM'], type: 'AND' },
      { level: 2, designations: ['ZCM'], type: 'AND' },
    ]);
    expect(matchedRules.sort()).toEqual(['Interest waiver', 'Principal waiver']);
  });

  // 7. OR level + AND level at same number -> merged type AND
  it('row 7: AND beats OR at the same merged level', () => {
    const chargesRule = {
      name: 'Charges waiver',
      component: 'charges',
      when: { all: [{ field: 'charges_waiver', op: '<=', value: 5000 }] },
      then: [{ level: 1, designations: ['ED'], type: 'OR' }],
      else: [],
    };
    const facts = baseFacts({ principal_waiver: 15000, charges_waiver: 3000 });
    const { levels } = evaluatePolicy({ rules: [PRINCIPAL_RULE, chargesRule] }, facts);
    expect(levels[0]).toEqual({ level: 1, designations: ['ACM', 'ED'], type: 'AND' });
  });

  // 8. levels 1 and 3 only after merge -> renumbered 1, 2
  it('row 8: levels are renumbered without gaps', () => {
    const gapRule = {
      name: 'Gapped levels',
      component: 'charges',
      when: { all: [{ field: 'charges_waiver', op: '>', value: 0 }] },
      then: [
        { level: 1, designations: ['ACM'], type: 'AND' },
        { level: 3, designations: ['CEO'], type: 'AND' },
      ],
      else: [],
    };
    const facts = baseFacts({ charges_waiver: 2000 });
    const { levels } = evaluatePolicy({ rules: [gapRule] }, facts);
    expect(levels).toEqual([
      { level: 1, designations: ['ACM'], type: 'AND' },
      { level: 2, designations: ['CEO'], type: 'AND' },
    ]);
  });

  // 9. designation in L1 and L2 -> kept in L1 only
  it('row 9: a repeated designation is kept only at its lowest level', () => {
    const chargesRule = {
      name: 'Charges waiver',
      component: 'charges',
      when: { all: [{ field: 'charges_waiver', op: '>', value: 0 }] },
      then: [{ level: 2, designations: ['ACM', 'ZCM'], type: 'AND' }],
      else: [],
    };
    const principalL1Only = {
      ...PRINCIPAL_RULE,
      then: [{ level: 1, designations: ['ACM'], type: 'AND' }],
    };
    const facts = baseFacts({ principal_waiver: 15000, charges_waiver: 2000 });
    const { levels } = evaluatePolicy({ rules: [principalL1Only, chargesRule] }, facts);
    expect(levels).toEqual([
      { level: 1, designations: ['ACM'], type: 'AND' },
      { level: 2, designations: ['ZCM'], type: 'AND' },
    ]);
  });

  // 10. `any` vs `all` conditions -> correct truthiness
  it('row 10: "any" matches when only one condition is true', () => {
    const anyRule = {
      name: 'DPD or NPA',
      component: 'total',
      when: {
        any: [
          { field: 'current_dpd', op: '>=', value: 90 },
          { field: 'is_npa', op: '==', value: true },
        ],
      },
      then: [{ level: 1, designations: ['CEO'], type: 'AND' }],
      else: [{ level: 1, designations: ['ACM'], type: 'AND' }],
    };
    const facts = baseFacts({ principal_waiver: 5000, current_dpd: 30, is_npa: true });
    const { levels } = evaluatePolicy({ rules: [anyRule] }, facts);
    expect(levels).toEqual([{ level: 1, designations: ['CEO'], type: 'AND' }]);
  });

  // 11. outstanding = 0 for a component -> pct = 0, no divide-by-zero
  it('row 11: zero outstanding computes a 0 percentage, not NaN or Infinity', () => {
    const zeroOutstandingRule = {
      name: 'Zero outstanding guard',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver_pct', op: '<=', value: 0 }] },
      then: [{ level: 1, designations: ['ACM'], type: 'AND' }],
      else: [{ level: 1, designations: ['CEO'], type: 'AND' }],
    };
    const facts = baseFacts({ principal_outstanding: 0, principal_waiver: 5000 });
    const { levels } = evaluatePolicy({ rules: [zeroOutstandingRule] }, facts);
    expect(levels).toEqual([{ level: 1, designations: ['ACM'], type: 'AND' }]);
  });

  // 12. policy with `is_npa == true` condition -> boolean compare works
  it('row 12: boolean comparison on is_npa works both ways', () => {
    const npaRule = {
      name: 'NPA escalation',
      component: 'principal',
      when: { all: [{ field: 'is_npa', op: '==', value: true }] },
      then: [{ level: 1, designations: ['CEO'], type: 'AND' }],
      else: [{ level: 1, designations: ['ACM'], type: 'AND' }],
    };
    const npaTrue = evaluatePolicy(
      { rules: [npaRule] },
      baseFacts({ principal_waiver: 5000, is_npa: true }),
    );
    expect(npaTrue.levels).toEqual([{ level: 1, designations: ['CEO'], type: 'AND' }]);

    const npaFalse = evaluatePolicy(
      { rules: [npaRule] },
      baseFacts({ principal_waiver: 5000, is_npa: false }),
    );
    expect(npaFalse.levels).toEqual([{ level: 1, designations: ['ACM'], type: 'AND' }]);
  });
});
