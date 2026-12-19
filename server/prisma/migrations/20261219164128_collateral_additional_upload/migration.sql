-- CreateTable
CREATE TABLE "collaterals" (
    "id" TEXT NOT NULL,
    "loan_id" TEXT NOT NULL,
    "collateral_type" TEXT NOT NULL,
    "description" TEXT,
    "registration_no" TEXT,
    "original_value" DECIMAL(14,2),
    "current_market_value" DECIMAL(14,2),
    "valuation_date" DATE,
    "ownership_status" TEXT,
    "repossession_status" TEXT,
    "legal_charge_status" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collaterals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "additional_data" (
    "loan_id" TEXT NOT NULL,
    "guarantor_name" TEXT,
    "guarantor_mobile" TEXT,
    "last_contact_date" DATE,
    "contact_outcome" TEXT,
    "legal_case_status" TEXT,
    "previous_settlement_flag" BOOLEAN,
    "customer_hardship_reason" TEXT,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "additional_data_pkey" PRIMARY KEY ("loan_id")
);

-- CreateIndex
CREATE INDEX "collaterals_loan_id_idx" ON "collaterals"("loan_id");

-- AddForeignKey
ALTER TABLE "collaterals" ADD CONSTRAINT "collaterals_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("loan_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "additional_data" ADD CONSTRAINT "additional_data_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("loan_id") ON DELETE RESTRICT ON UPDATE CASCADE;
