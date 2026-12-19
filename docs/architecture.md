# Settlement Approvals Platform: Architecture

**Stack:** React (JavaScript) · Node.js (Express) · PostgreSQL · Redis queue · S3-compatible file storage

This document explains how the system is built, how data moves through it, how a settlement case travels from creation to payment, and what the database tables look like. It is based on the *Settlement Approvals Prototype* and extends it with **Loan Data**, **Collateral Data** and **Additional Data** as the three inputs.

---

## 1. What the system does (in one minute)

A borrower cannot repay a loan in full. The company agrees to accept less (a **settlement**) and waives the rest. Because waiving money is risky, senior people must approve it. The more that is waived, the more senior the approver.

- A **Maker** creates the settlement offer.
- **Approvers** (ACM, ZCM, NCM, ED, CEO) approve, reject, or send it back, based on rules the admin wrote.
- After approval, the **customer** accepts or rejects.
- Accepted settlements go to the **Ledger**, where payments are tracked until fully paid.

---

## 2. High-Level Design (HLD)

```mermaid
flowchart LR
    subgraph Users
      M[Maker]
      A[Approver]
      AD[Admin]
    end

    subgraph Frontend["React App (JavaScript)"]
      UI1[Policy builder]
      UI2[Case management]
      UI3[Approver panel]
      UI4[Users / Data upload]
      UI5[Settlement ledger]
    end

    subgraph Backend["Node.js API (Express)"]
      AUTH[Auth + role check]
      POL[Policy / rule engine]
      CASE[Case + approval workflow]
      DATA[Data import service]
      LEDG[Ledger + payments]
      NOTI[Notification service]
      AUD[Audit logger]
    end

    DB[(PostgreSQL)]
    Q[[Redis queue / BullMQ]]
    S3[(File storage: documents + Excel)]
    SMS[SMS / Email vendor]
    SSO[Company SSO / login]

    M & A & AD --> Frontend
    Frontend -->|REST + JSON| AUTH
    AUTH --> SSO
    AUTH --> POL & CASE & DATA & LEDG
    CASE --> POL
    CASE --> AUD
    DATA --> Q
    Q --> DATA
    NOTI --> Q
    NOTI --> SMS
    POL & CASE & DATA & LEDG & AUD --> DB
    CASE & DATA --> S3
```

### Components in plain words

| Component | What it does |
|---|---|
| **React app** | Screens for each role. Talks to the API only, never to the database. |
| **Auth + role check** | Confirms who is logged in and what they may do. A Maker cannot approve. An Approver can only see cases waiting for their designation. |
| **Policy / rule engine** | Stores the approval rules and answers: *"For this waiver, who must approve, and in what order?"* |
| **Case + approval workflow** | Moves a case through its statuses. Each step is validated, so a case cannot skip a level. |
| **Data import service** | Reads uploaded Excel files, validates every row, and imports the good rows. Runs in the background so large files do not block the screen. |
| **Ledger + payments** | Tracks accepted settlements, instalments and payments received. |
| **Notification service** | Sends SMS or email to customers (for example, offer shared or payment due). |
| **Audit logger** | Writes a permanent record of every action: who, what, when, and the before and after values. |
| **PostgreSQL** | The single source of truth for all data. |
| **Redis queue** | Runs slow jobs (Excel import, SMS) in the background. |
| **File storage** | Holds uploaded documents and Excel files. The database stores only the file path. |

### Suggested folder layout

```
/client                      React app
  /src/pages                 Policy, Cases, Approvals, Users, Data, Ledger
  /src/components
  /src/api                   API calls
/server                      Node.js app
  /src/modules
    /auth  /users  /policy  /cases  /approvals
    /data-import  /ledger  /notifications  /audit
  /src/jobs                  Background workers
  /src/db                    Migrations + queries
```

---

## 3. Input Data

The platform needs three kinds of input. All three are uploaded as Excel/CSV (up to 10,000 rows) and linked together by **`loan_id`**.

```mermaid
flowchart LR
    L[Loan Data] --> J{{Linked by loan_id}}
    C[Collateral Data] --> J
    X[Additional Data] --> J
    J --> E[Settlement case: full picture for the approver]
```

### 3.1 Loan Data (one row per loan)

This is the main file. It is already supported by the prototype.

| Group | Fields |
|---|---|
| **Loan** | `loan_id`*, `product`*, `sub_product`, `loan_amount`, `tenure`, `interest_rate`, `emi_amount`, `first_emi_date`, `last_emi_date` |
| **Repayment status** | `paid_emis`, `unpaid_emis`, `overdue_emis`, `current_dpd`*, `is_npa`, `latest_payment_date` |
| **Amounts due** | `principal_outstanding`*, `interest_due`*, `fees_due`*, `overdue_emi_amount`, `total_outstanding`, `foreclosure_amount` |
| **Customer** | `customer_id`, `first_name`, `last_name`, `mobile`, `email`, `preferred_language` |
| **Address** | `line_1`, `line_2`, `landmark`, `pincode`, `city`, `state`, `lat`, `long` |
| **Organisation** | `branch`, `area`, `zone`, `region` |

\* required. Rules: amounts are numbers in ₹, dates are DD-MM-YYYY, and an existing `loan_id` is **updated** while a new one is **added**.

### 3.2 Collateral Data (the asset securing the loan)

Proposed columns, since the prototype has not defined this file yet. Useful because the value of the asset helps decide how much waiver is reasonable.

| Field | Meaning |
|---|---|
| `loan_id`* | Links to the loan |
| `collateral_type`* | Vehicle, Property, Gold, Machinery, and so on |
| `description` | For example, "Maruti Swift 2019" or "Plot 42, Shanti Nagar" |
| `registration_no` | Vehicle number, property or deed number |
| `original_value` | Value when the loan was given |
| `current_market_value` | Latest valuation |
| `valuation_date` | When it was valued |
| `ownership_status` | With customer / Repossessed / Sold |
| `repossession_status` | Not started / In progress / Done |
| `legal_charge_status` | Lien or charge status |

### 3.3 Additional Data (supporting information)

Proposed columns for anything useful that doesn't belong in the first two files.

| Field | Meaning |
|---|---|
| `loan_id`* | Links to the loan |
| `guarantor_name` / `guarantor_mobile` | Co-borrower or guarantor details |
| `last_contact_date` | Last collections contact |
| `contact_outcome` | Promised to pay, not reachable, refused, and so on |
| `legal_case_status` | Notice sent, case filed, and so on |
| `previous_settlement_flag` | Has this loan been offered a settlement before? |
| `customer_hardship_reason` | Job loss, illness, business loss, and so on |
| `remarks` | Free-text note |

### 3.4 How an upload is processed

```mermaid
flowchart TD
    A[Admin downloads template] --> B[Fills Excel]
    B --> C[Uploads file]
    C --> D[Saved to file storage + upload record created]
    D --> E[Background job reads every row]
    E --> F{Row valid?}
    F -- Yes --> G[Marked New or Updated]
    F -- No --> H[Marked Error with reason]
    G & H --> I[Review screen: totals + error list]
    I --> J{Admin clicks Import}
    J --> K[Valid rows written to the database in one transaction]
    K --> L[Upload history updated]
    H --> M[Error report CSV can be downloaded]
```

Checks on each row: required columns are present, numbers are numeric, dates are valid, there are no duplicate `loan_id`s in the file, and for Collateral and Additional data the `loan_id` must already exist.

---

## 4. Data Flow

### 4.1 Request path (every screen action)

```mermaid
sequenceDiagram
    participant U as User (browser)
    participant R as React
    participant N as Node API
    participant D as PostgreSQL
    U->>R: Click / submit
    R->>N: HTTPS request + login token
    N->>N: Check token and role
    N->>N: Validate input
    N->>D: Read / write (inside a transaction)
    N->>D: Write audit log entry
    N-->>R: JSON response
    R-->>U: Updated screen
```

### 4.2 Creating an offer and finding the approval route

```mermaid
sequenceDiagram
    participant M as Maker
    participant API as Node API
    participant P as Rule engine
    participant DB as PostgreSQL
    M->>API: Create offer (loan_id, waivers, plan, docs)
    API->>DB: Load loan + collateral + additional data
    API->>P: Evaluate active policy with the waiver values
    P-->>API: Approval levels (for example L1 = ACM, L2 = ZCM)
    API->>DB: Save case + approval steps + policy version used
    API-->>M: Case created, status = Pending
```

### 4.3 How the rule engine decides

Rules are stored as **structured data**, not free text, so the result is predictable. Example from the prototype:

```json
{
  "rule": "Principal waiver",
  "if": { "all": [
    { "field": "principal_waiver", "op": "<=", "value": 20000 },
    { "field": "principal_waiver_pct", "op": "<=", "value": 20 }
  ]},
  "then": [
    { "level": 1, "designations": ["ACM"], "type": "AND" },
    { "level": 2, "designations": ["ZCM"], "type": "AND" }
  ],
  "else": [
    { "level": 1, "designations": ["CEO"], "type": "AND" }
  ]
}
```

- **AND** at one level means everyone listed must approve.
- **OR** means any one of them is enough.
- "One after another" means each designation gets its own level, in order.
- Each saved policy has a **version number**. A case remembers which version it used, so later policy changes never alter old cases.

> Tip: the admin can still *type* the policy in plain English. A review screen then shows the parsed rules for the admin to confirm before they go live.

---

## 5. Case Flow

### 5.1 Status lifecycle

```mermaid
stateDiagram-v2
    [*] --> Pending: Maker submits offer
    Pending --> Pending: A level approves, next level starts
    Pending --> Approved: Final level approves
    Pending --> Rejected: Any approver rejects
    Pending --> Rework: Approver sends back (comment required)
    Rework --> Pending: Maker edits and resubmits
    Approved --> Consent: Offer shared with customer
    Consent --> Accepted: Customer accepts
    Consent --> CustRejected: Customer rejects (remarks required)
    Accepted --> InLedger: Moved to settlement ledger
    InLedger --> Closed: Fully paid
    Rejected --> [*]
    CustRejected --> [*]
    Closed --> [*]
```

### 5.2 Status meanings

| Status | Meaning | Who acts next |
|---|---|---|
| **Pending** | Waiting for an approver at the current level | Approver |
| **Rework** | Sent back with a comment | Maker |
| **Approved** | All levels have approved | Maker shares the offer |
| **Consent** | Waiting for the customer's answer | Maker records it |
| **Accepted** | Customer agreed | System moves it to the ledger |
| **Rejected** | An approver refused | Nobody; this ends the case |
| **CustRejected** | Customer refused | Nobody; this ends the case |
| **InLedger / Closed** | Payments being tracked, then fully paid | Maker records payments |

### 5.3 Approval at each level

```mermaid
flowchart TD
    S[Case Pending at Level N] --> Q{Level type}
    Q -- AND --> A1[All listed designations must approve]
    Q -- OR --> A2[Any one designation approves]
    A1 & A2 --> D{Decision}
    D -- Approve --> N{More levels?}
    N -- Yes --> S2[Move to Level N+1]
    N -- No --> AP[Status = Approved]
    D -- Reject --> RJ[Status = Rejected]
    D -- Send back --> RW[Status = Rework + comment]
```

### 5.4 Rules the system enforces

- A Maker cannot approve a case they created.
- An approver sees and acts only on cases at **their** designation and level.
- Rejecting or sending back **requires a comment**.
- A loan can have only one open case at a time.
- Every decision is written to the audit log and cannot be edited later.

---

## 6. Data Tables (PostgreSQL)

Money columns use `NUMERIC(14,2)`, or integer paise, and never floating point. Every table has `created_at` and `updated_at`.

### 6.1 Entity relationship overview

```mermaid
erDiagram
    USERS ||--o{ SETTLEMENT_CASES : creates
    USERS ||--o{ APPROVAL_STEPS : decides
    USERS ||--o{ DATA_UPLOADS : uploads
    LOANS ||--o{ COLLATERALS : secured_by
    LOANS ||--o| ADDITIONAL_DATA : has
    LOANS ||--o{ SETTLEMENT_CASES : has
    POLICIES ||--o{ SETTLEMENT_CASES : applied_to
    SETTLEMENT_CASES ||--o{ CASE_COMPONENTS : waiver_split
    SETTLEMENT_CASES ||--o{ APPROVAL_STEPS : needs
    SETTLEMENT_CASES ||--o{ PAYMENT_PLAN_ITEMS : plan
    SETTLEMENT_CASES ||--o{ CASE_DOCUMENTS : attaches
    SETTLEMENT_CASES ||--o| LEDGER_ENTRIES : becomes
    LEDGER_ENTRIES ||--o{ PAYMENTS : receives
    DATA_UPLOADS ||--o{ UPLOAD_ERRORS : lists
```

### 6.2 Input data tables

**`loans`** (from Loan Data)

| Column | Type | Notes |
|---|---|---|
| `loan_id` | text, **PK** | Client loan ID |
| `product`, `sub_product` | text | |
| `loan_amount` | numeric | |
| `tenure`, `interest_rate`, `emi_amount` | numeric | |
| `first_emi_date`, `last_emi_date` | date | |
| `paid_emis`, `unpaid_emis`, `overdue_emis` | int | |
| `current_dpd` | int | Days past due |
| `is_npa` | boolean | |
| `principal_outstanding`, `interest_due`, `fees_due` | numeric | Basis for waivers |
| `total_outstanding`, `foreclosure_amount` | numeric | |
| `customer_id`, `first_name`, `last_name` | text | |
| `mobile`, `email`, `preferred_language` | text | |
| `address_line_1/2`, `landmark`, `pincode`, `city`, `state` | text | |
| `lat`, `long` | numeric | |
| `branch`, `area`, `zone`, `region` | text | |
| `last_upload_id` | FK → `data_uploads` | Which upload last changed it |

**`collaterals`** (from Collateral Data)

| Column | Type | Notes |
|---|---|---|
| `id` | serial, **PK** | |
| `loan_id` | FK → `loans` | One loan can have several collaterals |
| `collateral_type` | text | |
| `description`, `registration_no` | text | |
| `original_value`, `current_market_value` | numeric | |
| `valuation_date` | date | |
| `ownership_status`, `repossession_status`, `legal_charge_status` | text | |

**`additional_data`** (from Additional Data)

| Column | Type | Notes |
|---|---|---|
| `loan_id` | FK → `loans`, **PK** | One row per loan |
| `guarantor_name`, `guarantor_mobile` | text | |
| `last_contact_date` | date | |
| `contact_outcome`, `legal_case_status` | text | |
| `previous_settlement_flag` | boolean | |
| `customer_hardship_reason`, `remarks` | text | |

### 6.3 Users and policy tables

**`users`**

| Column | Type | Notes |
|---|---|---|
| `id` | uuid, **PK** | |
| `employee_id` | text, unique | |
| `name`, `email` | text | |
| `role` | enum | `maker`, `checker`, `admin` |
| `designation` | enum | `ACM`, `ZCM`, `NCM`, `ED`, `CEO` |
| `reporting_manager_id` | FK → `users` | |
| `is_active` | boolean | |

**`policies`**

| Column | Type | Notes |
|---|---|---|
| `id` | serial, **PK** | |
| `version` | int | Increases on every save |
| `source_text` | text | Plain-English version |
| `rules_json` | jsonb | Structured rules the engine runs |
| `is_active` | boolean | Only one active version |
| `created_by`, `created_at` | FK, timestamp | |

### 6.4 Case tables

**`settlement_cases`**

| Column | Type | Notes |
|---|---|---|
| `id` | text, **PK** | For example `STL-00012` |
| `loan_id` | FK → `loans` | |
| `policy_id` | FK → `policies` | Version used for this case |
| `status` | enum | Pending, Rework, Approved, Consent, Accepted, Rejected, CustRejected, InLedger, Closed |
| `current_level` | int | Which approval level is active |
| `total_outstanding` | numeric | Snapshot at creation |
| `total_waiver` | numeric | |
| `final_settlement_amount` | numeric | Amount the customer will pay |
| `maker_remarks` | text | |
| `customer_response_note` | text | |
| `created_by` | FK → `users` | |

**`case_components`** (the waiver split)

| Column | Type | Notes |
|---|---|---|
| `case_id` | FK → `settlement_cases` | |
| `component` | enum | `principal`, `interest`, `charges` |
| `outstanding` | numeric | |
| `waiver_amount` | numeric | |
| `waiver_pct` | numeric | Calculated on the server |

**`approval_steps`** (one row per level per designation)

| Column | Type | Notes |
|---|---|---|
| `id` | serial, **PK** | |
| `case_id` | FK → `settlement_cases` | |
| `level` | int | 1, 2, 3 … |
| `designation` | enum | Who must approve |
| `approval_type` | enum | `AND` / `OR` |
| `status` | enum | `waiting`, `pending`, `approved`, `rejected`, `sent_back` |
| `decided_by` | FK → `users` | |
| `decided_at` | timestamp | |
| `comment` | text | Required on reject / send back |

**`payment_plan_items`**: `id`, `case_id`, `instalment_no`, `due_date`, `amount`

**`case_documents`**: `id`, `case_id`, `file_name`, `file_path`, `size`, `uploaded_by`

### 6.5 Ledger and payment tables

**`ledger_entries`**

| Column | Type | Notes |
|---|---|---|
| `id` | serial, **PK** | |
| `case_id` | FK, nullable | Null for manually added pre-approved settlements |
| `loan_id` | FK → `loans` | |
| `source` | enum | `approval`, `manual` |
| `settlement_amount` | numeric | |
| `status` | enum | Not started, Partly paid, Fully paid, Overdue |

**`ledger_instalments`**: `id`, `ledger_id`, `due_date`, `amount`, `paid_amount`, `status`

**`payments`**: `id`, `ledger_id`, `payment_date`, `amount`, `applied_to_instalment`, `mode`, `reference_no`, `remarks`, `recorded_by`

### 6.6 Upload and audit tables

**`data_uploads`**: `id`, `upload_type` (loan / collateral / additional), `file_name`, `file_path`, `uploaded_by`, `uploaded_at`, `total_rows`, `new_rows`, `updated_rows`, `failed_rows`, `status`

**`upload_errors`**: `id`, `upload_id`, `row_no`, `loan_id`, `issue`

**`audit_logs`** (append-only; never updated or deleted)

| Column | Type | Notes |
|---|---|---|
| `id` | bigserial, **PK** | |
| `actor_id` | FK → `users` | Who did it |
| `action` | text | For example `CASE_APPROVED` |
| `entity_type`, `entity_id` | text | Which record |
| `before_json`, `after_json` | jsonb | What changed |
| `created_at` | timestamp | |

---

## 7. Key API Endpoints (REST)

| Area | Endpoint | Who |
|---|---|---|
| Auth | `GET /me` | Everyone |
| Policy | `GET/PUT /policy`, `POST /policy/preview` | Admin |
| Data | `POST /uploads/:type` (loan, collateral, additional), `GET /uploads`, `POST /uploads/:id/import` | Admin |
| Loans | `GET /loans`, `GET /loans/:id` (includes collateral and additional data) | Maker |
| Cases | `POST /cases`, `GET /cases`, `GET /cases/:id`, `PUT /cases/:id` (rework) | Maker |
| Approvals | `GET /approvals/pending`, `POST /cases/:id/approve`, `/reject`, `/send-back` | Approver |
| Customer | `POST /cases/:id/customer-response` | Maker |
| Ledger | `GET /ledger`, `GET /ledger/:id`, `POST /ledger/:id/payments` | Maker |
| Users | `GET/POST/PUT /users` | Admin |

---

## 8. Cross-cutting concerns

| Topic | Approach |
|---|---|
| **Security** | SSO login, role checks on every endpoint, HTTPS everywhere, no secrets in code |
| **Audit** | Every state change writes an `audit_logs` row inside the same transaction |
| **Money** | Stored as `NUMERIC`; waiver percentages are calculated on the server only |
| **Reliability** | Imports and SMS run as background jobs with retries |
| **Concurrency** | Lock the case row while approving so two approvers cannot decide at once |
| **Privacy** | Mask mobile numbers and addresses for roles that do not need them |

## 9. Suggested build order

1. Users, login and roles
2. Loan upload (Excel → review → import)
3. Policy builder and rule engine
4. Case creation + approval workflow + audit log
5. Customer response + settlement ledger and payments
6. Collateral and Additional data uploads
7. Notifications (SMS / email)

## 10. Assumptions to confirm

- **Collateral** and **Additional** columns are proposed, because the prototype only defines Loan Data. Please confirm or replace them with the real column list.
- Collateral is shown as one-to-many (a loan can have several assets). Change it to one-to-one if that is not true for you.
- Additional Data is one row per loan.
- The designations ACM, ZCM, NCM, ED and CEO are the full list, as in the prototype.
