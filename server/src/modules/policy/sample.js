// The example policy from architecture.md 4.3 / mvp-build-guide.md 4.1.
export const SAMPLE_POLICY = {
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

export function getSamplePolicy() {
  return SAMPLE_POLICY;
}
