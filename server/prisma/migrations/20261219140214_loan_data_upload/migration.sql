-- CreateEnum
CREATE TYPE "UploadType" AS ENUM ('loan', 'collateral', 'additional');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('Reviewed', 'Imported');

-- CreateEnum
CREATE TYPE "RowResult" AS ENUM ('New', 'Updated', 'Error');

-- CreateTable
CREATE TABLE "loans" (
    "loan_id" TEXT NOT NULL,
    "loan_amount" DECIMAL(14,2),
    "emi_amount" DECIMAL(14,2),
    "product" TEXT NOT NULL,
    "sub_product" TEXT,
    "number_of_paid_installments" INTEGER,
    "earliest_unpaid_emi_date" DATE,
    "no_of_installments" INTEGER,
    "is_npa" BOOLEAN,
    "no_of_emis_paid" INTEGER,
    "no_of_emis_unpaid" INTEGER,
    "no_of_emis_overdue" INTEGER,
    "latest_payment_date" DATE,
    "financier_id" TEXT,
    "payment_link" TEXT,
    "current_dpd" INTEGER NOT NULL,
    "total_due" DECIMAL(14,2),
    "total_principal_due" DECIMAL(14,2),
    "total_interest_due" DECIMAL(14,2) NOT NULL,
    "total_fees_due" DECIMAL(14,2) NOT NULL,
    "total_principal_outstanding" DECIMAL(14,2) NOT NULL,
    "foreclosure_amount" DECIMAL(14,2),
    "collectable_emi_amount" DECIMAL(14,2),
    "upcoming_emi_amount" DECIMAL(14,2),
    "overdue_emi_amount" DECIMAL(14,2),
    "overdue_accrued_interest" DECIMAL(14,2),
    "overdue_charges" DECIMAL(14,2),
    "total_outstanding" DECIMAL(14,2),
    "customer_id" TEXT,
    "customer_name" TEXT NOT NULL,
    "first_name" TEXT,
    "middle_name" TEXT,
    "last_name" TEXT,
    "mobile" TEXT NOT NULL,
    "email" TEXT,
    "preferred_language" TEXT,
    "client_address_id" TEXT,
    "line_1" TEXT,
    "line_2" TEXT,
    "line_3" TEXT,
    "landmark" TEXT,
    "pincode" TEXT,
    "city" TEXT,
    "state" TEXT,
    "last_upload_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("loan_id")
);

-- CreateTable
CREATE TABLE "data_uploads" (
    "id" TEXT NOT NULL,
    "upload_type" "UploadType" NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "new_rows" INTEGER NOT NULL DEFAULT 0,
    "updated_rows" INTEGER NOT NULL DEFAULT 0,
    "failed_rows" INTEGER NOT NULL DEFAULT 0,
    "status" "UploadStatus" NOT NULL DEFAULT 'Reviewed',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "data_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upload_rows" (
    "id" BIGSERIAL NOT NULL,
    "upload_id" TEXT NOT NULL,
    "row_no" INTEGER NOT NULL,
    "loan_id" TEXT,
    "result" "RowResult" NOT NULL,
    "issue" TEXT,
    "payload" JSONB,

    CONSTRAINT "upload_rows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loans_product_idx" ON "loans"("product");

-- CreateIndex
CREATE INDEX "loans_city_idx" ON "loans"("city");

-- CreateIndex
CREATE INDEX "upload_rows_upload_id_result_idx" ON "upload_rows"("upload_id", "result");

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_last_upload_id_fkey" FOREIGN KEY ("last_upload_id") REFERENCES "data_uploads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_uploads" ADD CONSTRAINT "data_uploads_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upload_rows" ADD CONSTRAINT "upload_rows_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "data_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
