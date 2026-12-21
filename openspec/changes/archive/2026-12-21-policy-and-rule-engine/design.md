# Design

## Context

No policy or rule-engine code exists yet; `client/src/routes.js` already reserves `/policy` as an admin nav item (currently rendered by the generic `Placeholder` page). The prototype authors policies as free text parsed by an LLM at evaluation time; the build guide and architecture doc deliberately replace that with structured `rules_json` evaluated by a pure function, so the MVP has no LLM dependency and the engine is trivially unit-testable (architecture.md 4.3, mvp-build-guide.md 4.1-4.2). The merge algorithm in mvp-build-guide.md 4.2 is flagged there as a documented assumption, not something the prototype defines; this change follows it exactly, as the guide instructs, and the 12-row test matrix becomes the engine's test suite. See proposal.md for motivation; see specs/rule-engine and specs/policy for full behavior.

## Goals / Non-Goals

**Goals:**
- An `evaluatePolicy(rulesJson, facts)` function with zero I/O, fully covered by the build guide's 12-row test matrix, written before the implementation (tests red, then green).
- Versioned, append-only policy storage: every save is a new row; nothing is ever updated or deleted.
- A preview endpoint that reuses the exact same engine and validation as save, so "what you previewed is what you'll get" once saved.

**Non-Goals:**
- Consuming the engine from case creation, or storing the policy version on a case — that is `case-creation` (Change 5).
- Free-text/LLM policy parsing (explicitly out of scope per project.md).
- Any UI or endpoint for editing the free-text source as structured JSON automatically — `source_text` is just stored alongside `rules_json`, never parsed.

## Decisions

1. **Module layout**: `server/src/modules/rule-engine/` holds only the pure function (`engine.js`) and its Zod rule schema (`schema.js`, shared with the policy module so both validate against the same contract), plus `engine.test.js` — the 12-row matrix, one `it` per row, each with the concrete policy/facts from the spec's scenarios. `server/src/modules/policy/` holds `routes.js`, `service.js`, `policy.test.js`, following the same shape as `users`/`loans`. The engine module has no Prisma import at all — enforced by a lint-free, hand-checked rule (there's no DB handle to pass it), not a build step.
2. **`rules_json` Zod schema** (`rule-engine/schema.js`):
   ```js
   const FIELD = z.enum([
     'principal_waiver', 'principal_waiver_pct', 'interest_waiver', 'interest_waiver_pct',
     'charges_waiver', 'charges_waiver_pct', 'total_waiver', 'total_waiver_pct',
     'current_dpd', 'is_npa',
   ]);
   const condition = z.object({ field: FIELD, op: z.enum(['<','<=','>','>=','==','!=']), value: z.union([z.number(), z.boolean()]) });
   const whenClause = z.union([
     z.object({ all: z.array(condition).min(1) }),
     z.object({ any: z.array(condition).min(1) }),
   ]);
   const level = z.object({
     level: z.number().int().min(1),
     designations: z.array(z.enum(DESIGNATIONS)).min(1),
     type: z.enum(['AND', 'OR']),
   });
   const rule = z.object({
     name: z.string().trim().min(1),
     component: z.enum(['principal', 'interest', 'charges', 'total']),
     when: whenClause,
     then: z.array(level),
     else: z.array(level).default([]),
   });
   export const rulesJsonSchema = z.object({ rules: z.array(rule) });
   ```
   Reuses `DESIGNATIONS` from `modules/users/schema.js` so an invalid designation is rejected the same way everywhere. An empty `rules` array is valid JSON-shape-wise (it just never matches anything) — it is not separately rejected, since an empty-route rejection belongs to case creation, not this schema.
3. **Engine function signature and algorithm** (`rule-engine/engine.js`):
   ```js
   // facts: { principal_outstanding, interest_due, fees_due, principal_waiver, interest_waiver,
   //          charges_waiver, current_dpd, is_npa }
   // returns: { levels: [{ level, designations: string[], type: 'AND'|'OR' }], matchedRules: string[] }
   export function evaluatePolicy(rulesJson, facts) { ... }
   ```
   Steps: (a) derive the four `_pct` fields from facts (waiver ÷ outstanding × 100, rounded to 2dp, 0 when outstanding is 0) and `total_*` from the sum of the three components; (b) for each rule whose `component`'s waiver is `> 0`, evaluate `when` (`all`/`any` over the listed conditions using the derived facts) and pick `then` or `else`; (c) collect `{levelNumber -> {designations: Set, isAnd: boolean}}` across every matched rule's chosen branch, unioning designations and OR-ing `isAnd` with `||` (AND wins); (d) sort level numbers ascending, walk them in order keeping a `seen` designation set, remove from the current level any designation already `seen`, add the rest to `seen`, drop the level entirely if that empties it; (e) renumber the surviving levels 1..N in order. No early return for "no rules matched" — the same fold just starts from an empty map and naturally produces `{ levels: [], matchedRules: [] }`.
4. **Policy versioning** (`policy/service.js`): `savePolicy(db, actor, { rulesJson, sourceText })` validates with `rulesJsonSchema`, then in one `db.$transaction`: reads the current max version (`db.policy.findFirst({ orderBy: { version: 'desc' } })`), `tx.policy.updateMany({ where: { isActive: true }, data: { isActive: false } })`, `tx.policy.create({ data: { version: (current?.version ?? 0) + 1, isActive: true, rulesJson, sourceText, createdBy: actor.id } })`, then `audit(tx, { action: 'POLICY_SAVED', entityType: 'POLICY', entityId: String(newRow.version), after: { version, rulesJson } })` — following the same transaction+audit pattern as `users/service.js`'s `createUser`.
5. **Preview** (`policy/service.js` → `previewPolicy(rulesJson, sampleFacts)`): validates `rulesJson` with the same schema (reporting errors identically to save), calls `evaluatePolicy` directly, and returns its result. No DB access at all — it doesn't even need `db` as a parameter, which is itself evidence the engine stayed pure.
6. **Sample policy**: a static `SAMPLE_POLICY` constant in `policy/sample.js` holding the architecture.md 4.3 / mvp-build-guide.md 4.1 example verbatim (principal rule, ACM→ZCM else CEO), exposed via `GET /policy/sample` (admin-only, read-only, never writes).
7. **Prisma model**:
   ```prisma
   model Policy {
     id         String   @id @default(uuid())
     version    Int
     sourceText String?  @map("source_text")
     rulesJson  Json     @map("rules_json")
     isActive   Boolean  @default(true) @map("is_active")
     createdBy  String   @map("created_by")
     creator    User     @relation(fields: [createdBy], references: [id])
     createdAt  DateTime @default(now()) @map("created_at")

     @@unique([version])
     @@map("policies")
   }
   ```
   A partial unique index enforcing "only one `is_active = true`" is deliberately skipped for the MVP (Postgres needs a partial index for that, which Prisma's schema DSL can't express directly — it would need a raw SQL migration tweak); the invariant is instead guaranteed procedurally by the single transaction in decision 4, matching how `DataUpload`/`UploadRow` already rely on service-level invariants rather than extra constraints.
8. **Client**: `client/src/pages/PolicySetup.jsx` replaces the `/policy` route's `Placeholder` in `App.jsx`. One page, three regions (rule list editor, save/version history, test panel) rather than three separate routes — there's no need to navigate away from the editor to test it, matching the prototype's single-screen layout. Rules are edited as plain JS objects in local state and serialized to `rules_json` on save; no drag-and-drop or visual rule builder beyond simple add/remove rows (component select, condition rows, level editors), consistent with the MVP's "structured editor" requirement rather than a prototype-style free-text-with-chips editor.

## Risks / Trade-offs

- [The merge algorithm (mvp-build-guide.md 4.2) is an explicitly documented assumption, not a prototype-verified rule] → implemented exactly as written and fully covered by the 12-row matrix; if the business disagrees later, the engine is a pure function so the fix is isolated to `engine.js` and its tests, per the guide's own note.
- [No partial unique index for `is_active`] → mitigated by doing the deactivate-then-create inside one transaction (decision 7); a crash mid-transaction rolls back entirely (no half-applied state), so the only way to violate the invariant would be a bug in the transaction body itself, which the versioning tests in decision 4 cover.
- [`rules_json` validation duplicated conceptually between save and preview] → both go through the exact same `rulesJsonSchema` and `evaluatePolicy`, so there is no behavioral duplication, only two thin callers of the same core.

## Open Questions

None; the merge semantics, field list and operators are fully specified in mvp-build-guide.md 4.1-4.2, and the sample policy is the one already given in architecture.md 4.3.
