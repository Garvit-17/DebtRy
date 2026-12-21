// Pure rule engine: no database or network access. See
// openspec/changes/policy-and-rule-engine/design.md decision 3 for the algorithm.

const round2 = (n) => Math.round(n * 100) / 100;
const pct = (waiver, outstanding) => (outstanding > 0 ? round2((waiver / outstanding) * 100) : 0);

const OPS = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '==': (a, b) => a === b,
  '!=': (a, b) => a !== b,
};

const COMPONENT_WAIVER_FIELD = {
  principal: 'principal_waiver',
  interest: 'interest_waiver',
  charges: 'charges_waiver',
  total: 'total_waiver',
};

function deriveFacts(facts) {
  const totalWaiver = facts.principal_waiver + facts.interest_waiver + facts.charges_waiver;
  const totalOutstanding = facts.principal_outstanding + facts.interest_due + facts.fees_due;
  return {
    ...facts,
    total_waiver: totalWaiver,
    principal_waiver_pct: pct(facts.principal_waiver, facts.principal_outstanding),
    interest_waiver_pct: pct(facts.interest_waiver, facts.interest_due),
    charges_waiver_pct: pct(facts.charges_waiver, facts.fees_due),
    total_waiver_pct: pct(totalWaiver, totalOutstanding),
  };
}

function conditionIsTrue(condition, facts) {
  const op = OPS[condition.op];
  return op(facts[condition.field], condition.value);
}

function whenIsTrue(when, facts) {
  if (when.all) return when.all.every((c) => conditionIsTrue(c, facts));
  return when.any.some((c) => conditionIsTrue(c, facts));
}

// Collects every matched rule's chosen branch into a map keyed by level number,
// unioning designations and OR-ing isAnd with || (AND wins over OR).
function collectLevels(rules, facts) {
  const byLevel = new Map();
  const matchedRules = [];

  for (const rule of rules) {
    const waiverField = COMPONENT_WAIVER_FIELD[rule.component];
    if (!(facts[waiverField] > 0)) continue;

    const branch = whenIsTrue(rule.when, facts) ? rule.then : rule.else;
    if (branch.length === 0) continue;
    matchedRules.push(rule.name);

    for (const level of branch) {
      const entry = byLevel.get(level.level) ?? { designations: new Set(), isAnd: false };
      for (const d of level.designations) entry.designations.add(d);
      entry.isAnd = entry.isAnd || level.type === 'AND';
      byLevel.set(level.level, entry);
    }
  }

  return { byLevel, matchedRules };
}

// Keeps a designation only at the lowest level number it appears at, dropping
// a level entirely if that empties it, then renumbers survivors 1..N.
function dedupeAndRenumber(byLevel) {
  const sortedNumbers = [...byLevel.keys()].sort((a, b) => a - b);
  const seen = new Set();
  const levels = [];

  for (const levelNumber of sortedNumbers) {
    const { designations, isAnd } = byLevel.get(levelNumber);
    const remaining = [...designations].filter((d) => !seen.has(d));
    if (remaining.length === 0) continue;
    for (const d of remaining) seen.add(d);
    levels.push({ designations: remaining, type: isAnd ? 'AND' : 'OR' });
  }

  return levels.map((l, i) => ({ level: i + 1, designations: l.designations, type: l.type }));
}

export function evaluatePolicy(rulesJson, facts) {
  const derivedFacts = deriveFacts(facts);
  const { byLevel, matchedRules } = collectLevels(rulesJson.rules ?? [], derivedFacts);
  const levels = dedupeAndRenumber(byLevel);
  return { levels, matchedRules };
}
