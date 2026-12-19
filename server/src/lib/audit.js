const SECRET_KEYS = new Set(['password', 'passwordhash', 'password_hash', 'newpassword']);

// Remove secrets from any value before it is stored (recursively).
export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !SECRET_KEYS.has(k.toLowerCase()))
        .map(([k, v]) => [k, redact(v)]),
    );
  }
  return value;
}

// Always pass the transaction client of the caller's own `$transaction`,
// so the audit row commits or rolls back together with the change.
export async function audit(tx, { actorId = null, action, entityType, entityId, before, after }) {
  return tx.auditLog.create({
    data: {
      actorId,
      action,
      entityType,
      entityId: String(entityId),
      beforeJson: before === undefined ? undefined : redact(before),
      afterJson: after === undefined ? undefined : redact(after),
    },
  });
}
