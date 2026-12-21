import { AppError, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { rulesJsonSchema } from '../rule-engine/schema.js';
import { evaluatePolicy } from '../rule-engine/engine.js';

function parseRulesJson(rulesJson) {
  const result = rulesJsonSchema.safeParse(rulesJson);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }));
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid policy rules', details);
  }
  return result.data;
}

export async function savePolicy(db, actor, { rulesJson, sourceText = null }) {
  const parsed = parseRulesJson(rulesJson);
  return db.$transaction(async (tx) => {
    const [latest] = await tx.policy.findMany({ orderBy: { version: 'desc' }, take: 1 });
    await tx.policy.updateMany({ where: { isActive: true }, data: { isActive: false } });
    const created = await tx.policy.create({
      data: {
        version: (latest?.version ?? 0) + 1,
        isActive: true,
        rulesJson: parsed,
        sourceText,
        createdBy: actor.id,
      },
    });
    await audit(tx, {
      actorId: actor.id,
      action: 'POLICY_SAVED',
      entityType: 'POLICY',
      entityId: created.version,
      after: { version: created.version, rulesJson: created.rulesJson },
    });
    return created;
  });
}

export async function getActivePolicy(db) {
  const [active] = await db.policy.findMany({ where: { isActive: true } });
  if (!active) throw notFound('No active policy');
  return active;
}

export async function listPolicyVersions(db) {
  return db.policy.findMany({ orderBy: { version: 'desc' } });
}

export async function previewPolicy(rulesJson, sampleFacts) {
  const parsed = parseRulesJson(rulesJson);
  return evaluatePolicy(parsed, sampleFacts);
}
