-- CreateEnum
CREATE TYPE "CaseStatus" AS ENUM ('Pending', 'Rework', 'Approved', 'Consent', 'Accepted', 'Rejected', 'CustRejected', 'InLedger', 'Closed');

-- CreateEnum
CREATE TYPE "CaseComponent" AS ENUM ('principal', 'interest', 'charges');

-- CreateEnum
CREATE TYPE "ApprovalType" AS ENUM ('AND', 'OR');

-- CreateEnum
CREATE TYPE "ApprovalStepStatus" AS ENUM ('waiting', 'pending', 'approved', 'rejected', 'sent_back', 'skipped');

-- CreateTable
CREATE TABLE "settlement_cases" (
    "id" TEXT NOT NULL,
    "loan_id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "status" "CaseStatus" NOT NULL,
    "current_level" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "total_outstanding" DECIMAL(14,2) NOT NULL,
    "total_waiver" DECIMAL(14,2) NOT NULL,
    "final_settlement_amount" DECIMAL(14,2) NOT NULL,
    "maker_remarks" TEXT,
    "customer_response_note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settlement_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_components" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "component" "CaseComponent" NOT NULL,
    "outstanding" DECIMAL(14,2) NOT NULL,
    "waiver_amount" DECIMAL(14,2) NOT NULL,
    "waiver_pct" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "case_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_plan_items" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "instalment_no" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "payment_plan_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_steps" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "level" INTEGER NOT NULL,
    "designation" "Designation" NOT NULL,
    "approval_type" "ApprovalType" NOT NULL,
    "status" "ApprovalStepStatus" NOT NULL,
    "decided_by" TEXT,
    "decided_at" TIMESTAMP(3),
    "comment" TEXT,

    CONSTRAINT "approval_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_documents" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "settlement_cases_loan_id_idx" ON "settlement_cases"("loan_id");

-- CreateIndex
CREATE INDEX "settlement_cases_status_idx" ON "settlement_cases"("status");

-- CreateIndex
CREATE INDEX "case_components_case_id_idx" ON "case_components"("case_id");

-- CreateIndex
CREATE INDEX "payment_plan_items_case_id_idx" ON "payment_plan_items"("case_id");

-- CreateIndex
CREATE INDEX "approval_steps_case_id_revision_idx" ON "approval_steps"("case_id", "revision");

-- CreateIndex
CREATE INDEX "case_documents_case_id_idx" ON "case_documents"("case_id");

-- AddForeignKey
ALTER TABLE "settlement_cases" ADD CONSTRAINT "settlement_cases_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("loan_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_cases" ADD CONSTRAINT "settlement_cases_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement_cases" ADD CONSTRAINT "settlement_cases_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_components" ADD CONSTRAINT "case_components_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "settlement_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_plan_items" ADD CONSTRAINT "payment_plan_items_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "settlement_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "settlement_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_steps" ADD CONSTRAINT "approval_steps_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_documents" ADD CONSTRAINT "case_documents_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "settlement_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Sequence backing the case display id (e.g. STL-00001); the app reads nextval() and formats it.
CREATE SEQUENCE "settlement_case_seq" START WITH 1;

-- Enforces one open case per loan atomically (closes the check-then-insert race).
CREATE UNIQUE INDEX "one_open_case_per_loan" ON "settlement_cases" ("loan_id")
  WHERE "status" NOT IN ('Rejected', 'CustRejected', 'Closed');
