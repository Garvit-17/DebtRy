# rule-engine Specification

## Purpose

Turns a settlement's waiver amounts and loan facts into a deterministic approval route (which designations must approve, at which level, and whether all or any one suffices), using the currently active policy.

## Requirements

### Requirement: Pure evaluation function
The engine SHALL expose one function, `evaluatePolicy(rulesJson, facts)`, that returns the computed route and the names of every rule that matched, and SHALL perform no database or network access.

#### Scenario: Same inputs, same output
- **WHEN** `evaluatePolicy` is called twice with the same `rulesJson` and `facts`
- **THEN** both calls return an identical result, with no I/O performed by the function itself

### Requirement: A rule only applies when its component is waived
Each rule's `component` (`principal`, `interest`, `charges` or `total`) SHALL be evaluated only when that component's waiver amount is strictly greater than zero; a rule whose component has a zero waiver contributes no levels.

#### Scenario: No waiver on any component
- **WHEN** facts have `principal_waiver`, `interest_waiver` and `charges_waiver` all equal to 0
- **THEN** the computed route has zero levels and `matchedRules` is empty

### Requirement: Condition evaluation with all/any and comparison operators
A rule's `when` clause SHALL be `{ all: [conditions] }` (every condition must be true) or `{ any: [conditions] }` (at least one condition must be true), where each condition is `{ field, op, value }` with `op` one of `<, <=, >, >=, ==, !=`; the matched branch (`then` if the clause is true, otherwise `else`) supplies the rule's levels.

#### Scenario: Principal waiver within threshold uses the "then" branch
- **WHEN** a policy has a `principal` rule whose `when` is `all: [principal_waiver <= 20000, principal_waiver_pct <= 20]`, `then: [L1 ACM AND, L2 ZCM AND]`, `else: [L1 CEO AND]`, and facts have `principal_waiver = 15000`, `principal_waiver_pct = 15`
- **THEN** the route is `L1: ACM (AND)`, `L2: ZCM (AND)`

#### Scenario: Principal waiver over threshold uses the "else" branch
- **WHEN** the same policy is evaluated with `principal_waiver = 25000`, `principal_waiver_pct = 25`
- **THEN** the route is `L1: CEO (AND)`

#### Scenario: Boundary values are inclusive
- **WHEN** the same policy is evaluated with `principal_waiver = 20000`, `principal_waiver_pct = 20` (both exactly at the threshold)
- **THEN** the `<=` comparisons are true and the route is `L1: ACM (AND)`, `L2: ZCM (AND)`

#### Scenario: Just over the boundary falls through
- **WHEN** the same policy is evaluated with `principal_waiver = 20000.01`, `principal_waiver_pct = 20`
- **THEN** the `principal_waiver <= 20000` condition is false and the route is `L1: CEO (AND)`

#### Scenario: "any" matches on one true condition
- **WHEN** a rule's `when` is `any: [current_dpd >= 90, is_npa == true]` and facts have `current_dpd = 30`, `is_npa = true`
- **THEN** the rule's `when` evaluates true because at least one condition holds

#### Scenario: Boolean field comparison
- **WHEN** a condition is `{ field: "is_npa", op: "==", value: true }` and facts have `is_npa = true`
- **THEN** the condition evaluates true; with `is_npa = false` it evaluates false

### Requirement: Waiver percentage calculation
A component's waiver percentage SHALL be computed as `waiver ÷ that component's outstanding × 100`, rounded to 2 decimals (`total_waiver_pct` uses total outstanding), and SHALL be 0 when the relevant outstanding is 0.

#### Scenario: Zero outstanding does not divide by zero
- **WHEN** facts have `principal_waiver = 5000` and `principal_outstanding = 0`
- **THEN** `principal_waiver_pct` used by the engine is 0, and evaluation completes without error

### Requirement: Merging matched rules into one approval route
When more than one rule matches, the engine SHALL merge their levels by level number: union the designations at each level number (duplicates removed), set the merged level's type to `AND` if any contributing level at that number is `AND` (otherwise `OR`), sort levels ascending, renumber them to 1, 2, 3… with no gaps, and keep a designation only at the lowest level number it appears at — dropping it (and the whole level, if that empties it) from any higher level.

#### Scenario: Two rules contribute to the same level number
- **WHEN** a `principal` rule matches with `then: [L1 ACM AND, L2 ZCM AND]` and an `interest` rule matches with `then: [L1 NCM AND, L2 ZCM AND]`, both because their waivers are greater than 0
- **THEN** the merged route has `L1: ACM, NCM (AND)` and `L2: ZCM (AND)` — ZCM appears once at level 2, not twice

#### Scenario: AND beats OR at the same merged level
- **WHEN** a `principal` rule matches with `then: [L1 ACM AND]` and a `charges` rule matches with `then: [L1 ED OR]`, both at level 1
- **THEN** the merged level 1 is `ACM, ED` with type `AND`

#### Scenario: Levels are renumbered without gaps
- **WHEN** the only matching rule's `then` is `[L1 ACM AND, L3 CEO AND]` (no level 2)
- **THEN** the computed route has two levels, numbered 1 and 2, in that order (level 1 keeps ACM, level 2 is the old level 3's CEO)

#### Scenario: A repeated designation is kept only at its lowest level
- **WHEN** merging produces `L1: [ACM]` and `L2: [ACM, ZCM]` before dedup
- **THEN** the final route has `L1: ACM` and `L2: ZCM` — ACM is dropped from level 2

### Requirement: No matching rule yields an empty route
When no rule's component has a waiver greater than zero, or the matching rules together contribute no levels, the engine SHALL return an empty route (`levels: []`) rather than raising an error; rejecting a settlement with no waiver is the responsibility of the caller (case creation), not the engine.

#### Scenario: Empty route is a valid result
- **WHEN** `evaluatePolicy` is called with facts that match no rule's `when` clause on either branch, or with all waivers at 0
- **THEN** the function returns `{ levels: [], matchedRules: [] }` without throwing
