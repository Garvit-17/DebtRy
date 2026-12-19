# Infrastructure, Tools, Requirements and Budget

Companion to [architecture.md](architecture.md). It covers two stages:

- **Stage 1: MVP (local).** Runs on developer laptops. It proves the idea and the flow.
- **Stage 2: Version 1 (V1).** Runs on a real server. Real staff use it with real loan data.

> **About the numbers:** all costs below are rough planning estimates in Indian rupees (₹) per month, based on typical cloud and tool pricing. Real prices change by provider, region and plan. Get a current quote before committing. Treat the ranges as order of magnitude, not a quotation.

---

## 1. Stage 1: MVP (local)

### 1.1 Goal

Show that the full flow works end to end on a laptop:
upload loan data → write policy → create a case → approve in levels → customer response → ledger and payments.

### 1.2 What is in scope

| In scope | Left out (until V1) |
|---|---|
| Loan, Collateral and Additional Data upload | Real SSO login (use simple email + password) |
| Policy builder + rule engine | SMS / email sending (log to console instead) |
| Case creation and multi-level approval | Cloud hosting, backups, monitoring |
| Users and roles (Maker, Approver, Admin) | Performance tuning, load testing |
| Settlement ledger and payments | Security audit, penetration test |
| Audit log | Vendor integrations (mock only) |

### 1.3 Tools and requirements

| Need | Tool | Notes |
|---|---|---|
| Language / runtime | Node.js 20 or newer (LTS) | One language for client and server |
| Frontend | React with Vite | Fast local dev server |
| UI components | Ant Design or MUI | Saves building tables and forms |
| Backend | Express (or Fastify) | REST API |
| Database | PostgreSQL 16 | Run in Docker |
| Queue | Redis + BullMQ | Run in Docker; for Excel import jobs |
| File storage | Local `uploads/` folder | Swap to S3 in V1 |
| DB access | Prisma or Knex | Handles migrations too |
| Excel parsing | `exceljs` or `xlsx` | Read uploads and build templates |
| Validation | Zod or Joi | Check API input and file rows |
| Auth | JWT + `bcrypt` | Simple login for MVP |
| Containers | Docker Desktop | One `docker compose up` starts Postgres and Redis |
| Version control | Git + GitHub or GitLab | Needed from day one |
| API testing | Postman or Bruno | |
| Code quality | ESLint + Prettier | |
| Tests | Vitest or Jest | Test the rule engine most of all |

### 1.4 Laptop requirements

- 8 GB RAM minimum, 16 GB recommended
- About 10 GB free disk
- macOS, Windows or Linux with Docker Desktop

### 1.5 MVP environment

```mermaid
flowchart LR
    B[Browser: localhost:5173] --> C[React dev server]
    C --> A[Node API: localhost:4000]
    A --> P[(Postgres in Docker)]
    A --> R[(Redis in Docker)]
    A --> F[Local uploads folder]
```

### 1.6 MVP budget

| Item | Cost |
|---|---|
| Software and tools | **₹0** (all open source or free tiers) |
| Cloud | **₹0** |
| Only real cost | Team time |

**Team (typical):** 1 full-stack developer can build it in about 6-10 weeks. 2 developers (one frontend-leaning, one backend-leaning) can do it in about 4-6 weeks. Add a part-time tester or business analyst to validate the rules and test data.

### 1.7 MVP cautions

- **Use fake or masked data.** Do not put real customer details (names, mobile numbers, addresses) on laptops. Create a sample dataset from the prototype's seed.
- **Do not skip the audit log.** It is hard to add later and is the first thing regulators ask about.
- **Keep money as exact numbers** (`NUMERIC` or paise), never floating point, from the first day.
- **Write rule-engine tests early.** A wrong approval route is the most expensive bug.
- **Do not demo it as production-ready.** Local MVP login and storage are not secure.
- **Keep the code portable.** Read the database URL, file path and secrets from environment variables, so moving to V1 is configuration and not a rewrite.

### 1.8 MVP exit checklist (ready to start V1 when…)

- [ ] The full case flow works with sample data
- [ ] Business users have tried it and confirmed the approval rules
- [ ] Collateral and Additional Data columns are finalised
- [ ] Rule-engine tests cover every policy example
- [ ] A list of V1 must-haves is agreed

---

## 2. Stage 2: Version 1 (V1)

### 2.1 Goal

A secure, reliable system that real staff use daily with real loan data.

### 2.2 What V1 adds

| Area | What is needed |
|---|---|
| **Hosting** | Cloud servers (AWS, Azure or GCP, or your company's own data centre) |
| **Environments** | Separate **dev**, **staging** (testing) and **production** |
| **Login** | Company SSO (Azure AD, Okta or Keycloak) |
| **Storage** | S3 or Azure Blob for documents and Excel files, encrypted |
| **Database** | Managed PostgreSQL with automatic backups |
| **Notifications** | SMS and email vendor, with approved DLT templates |
| **Security** | HTTPS, firewall, secrets manager, role-based access, data masking |
| **Monitoring** | Logs, error alerts, uptime checks |
| **CI/CD** | Automatic test and deploy on every code merge |
| **Backups and recovery** | Daily backups, tested restore |
| **Compliance** | Audit trail, data retention, access reviews |

### 2.3 V1 architecture

```mermaid
flowchart TD
    U[Staff browsers] --> CDN[CDN + HTTPS]
    CDN --> WAF[Firewall / WAF]
    WAF --> LB[Load balancer]
    LB --> API1[Node API container 1]
    LB --> API2[Node API container 2]
    API1 & API2 --> DB[(Managed PostgreSQL + backups)]
    API1 & API2 --> RD[(Managed Redis)]
    API1 & API2 --> S3[(Encrypted file storage)]
    W[Worker container: imports + SMS] --> DB
    W --> RD
    W --> SMS[SMS / Email vendor]
    API1 & API2 --> SSO[Company SSO]
    API1 & API2 & W --> MON[Logs + monitoring + alerts]
```

For a small internal user base, **one API container and one worker are enough to start**. Add a second API container when you want zero-downtime updates.

### 2.4 Infrastructure checklist

| Layer | Suggested service |
|---|---|
| Frontend hosting | Static hosting + CDN (S3 + CloudFront, Azure Static Web Apps, Netlify) |
| API + worker | Containers (AWS ECS/Fargate, Azure Container Apps, Cloud Run) or a single VM with Docker to start |
| Database | Managed PostgreSQL (AWS RDS, Azure Database for PostgreSQL) |
| Queue / cache | Managed Redis (ElastiCache, Azure Cache) |
| File storage | S3 / Azure Blob, encrypted, private |
| Secrets | AWS Secrets Manager / Azure Key Vault |
| DNS + TLS certificate | Your domain + managed certificate |
| Logs and alerts | CloudWatch / Azure Monitor, plus Sentry for errors |
| CI/CD | GitHub Actions or GitLab CI |

### 2.5 Team for V1

| Role | Count | Notes |
|---|---|---|
| Full-stack developers | 2-3 | Core build |
| QA / tester | 1 | Manual + automated testing |
| DevOps / cloud engineer | 0.5-1 | Part-time is fine for setup |
| Business analyst / product owner | 1 | Owns rules and sign-off |
| Security reviewer | As needed | Before go-live |

Timeline: about **3-5 months** from the end of MVP, depending on scope, SSO and vendor integrations.

---

## 3. Budget (rough estimates)

### 3.1 One-time costs

| Item | Estimate |
|---|---|
| Domain + SSL setup | ₹2,000-₹10,000 |
| DLT registration + SMS template approval (India) | ₹5,000-₹10,000 (check the telecom operator's current fee) |
| Security review / penetration test | ₹1,00,000-₹5,00,000 |
| UAT (user testing) support | Team time |
| Data migration / first load | Team time |

### 3.2 Monthly running costs (cloud)

Assumes **under 50 staff users** and loan data in the thousands to low lakhs of rows.

| Item | Small start | Comfortable |
|---|---|---|
| API + worker containers or small VM | ₹3,000-₹8,000 | ₹10,000-₹20,000 |
| Managed PostgreSQL (with backups) | ₹4,000-₹10,000 | ₹12,000-₹30,000 |
| Managed Redis | ₹1,500-₹4,000 | ₹5,000-₹10,000 |
| File storage (documents) | ₹200-₹1,000 | ₹1,000-₹3,000 |
| CDN, DNS, bandwidth | ₹500-₹2,000 | ₹2,000-₹5,000 |
| Secrets, logs, monitoring | ₹1,000-₹3,000 | ₹3,000-₹8,000 |
| Error tracking (Sentry etc.) | ₹0-₹2,500 | ₹2,500-₹7,000 |
| SMS / email (pay per message) | Depends on volume | Depends on volume |
| **Approximate total** | **₹10,000-₹30,000 / month** | **₹35,000-₹80,000 / month** |

If your company already has a cloud account, SSO and monitoring, several of these lines drop sharply or become shared costs.

### 3.3 Team cost (usually the largest item)

Team time normally costs **several times more than infrastructure**. As a rule of thumb, total V1 cost is mostly salaries or vendor fees. Multiply the team size and months above by your own rates.

### 3.4 Budget summary

| Stage | Infra cost | Main cost |
|---|---|---|
| **MVP (local)** | ₹0 | Team time (about 1-2.5 person-months per developer for the MVP) |
| **V1 (production)** | ₹10,000-₹80,000 / month | Team time + security review |

---

## 4. Cautions

### 4.1 Cost cautions

- **Team time dominates.** Do not under-budget people while saving a few thousand on servers.
- **Managed database is worth paying for.** Self-hosting saves money but costs more in risk and effort.
- **Set cloud budget alerts** from day one, so a misconfiguration cannot create a surprise bill.
- **Watch SMS volume.** Per-message costs grow with customers; estimate monthly volume before launch.
- **Do not over-build.** Skip Kubernetes, Kafka and microservices at this size. Containers or one VM are enough.
- **Shut down dev and staging** outside working hours if they run on paid cloud.

### 4.2 Security and data cautions

- **Loan and customer data is sensitive.** Treat names, mobile numbers, addresses and amounts as confidential. Encrypt data in transit (HTTPS) and at rest.
- **Follow your regulator's rules.** Check applicable requirements (for example RBI guidelines and the Indian data protection law) on data storage location, retention and access, before choosing a cloud region.
- **No real data outside production.** Dev and staging should use masked or fake data.
- **Role checks on the server.** Never rely only on hiding buttons in the UI.
- **Every approval action is logged** and logs cannot be edited.
- **Rotate and protect secrets.** Keep keys out of code and out of Git.

### 4.3 Delivery cautions

- **Rule requirements will change.** Keep the policy structured and versioned so edits do not break old cases.
- **Excel files are messy.** Plan time for validation, error reports and edge cases.
- **Confirm the Collateral and Additional Data columns** early. Changing file formats late is costly.
- **Integrations take longer than expected.** SSO, SMS vendors and DLT approval depend on other teams. Start these requests early.
- **Backups are only real if restored.** Test a restore before go-live.
- **Plan a rollout.** Start with one branch or region, then expand.

---

## 5. Suggested path

```mermaid
flowchart LR
    A[MVP on laptops<br/>₹0 infra] --> B[Demo + feedback<br/>fix rules and columns]
    B --> C[V1 build<br/>SSO, cloud, security, SMS]
    C --> D[UAT + security review]
    D --> E[Pilot with one branch]
    E --> F[Full rollout]
```

## 6. Open questions to settle before V1

1. Which cloud, or on-premises? (AWS, Azure, GCP or own data centre)
2. Which SSO does the company use?
3. Which SMS and email vendor, and is DLT already registered?
4. How many users and how many loans at launch, and expected growth?
5. Data location and retention rules from compliance
6. Who owns operations after go-live (support, backups, monitoring)?
7. Is there an existing company budget for cloud, or does this need its own account?
