import { AppError, validationError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { readRows } from '../../lib/excel.js';
import { toCsv } from '../../lib/csv.js';
import { matchHeaders, processRows } from '../import-framework/core.js';
import { getUploadConfig } from '../import-framework/registry.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 10000;

function fileRejected(message) {
  return new AppError(422, 'FILE_REJECTED', message);
}

// Maps a loan payload (upper-case keys) to Prisma column fields (camelCase).
const LOAN_FIELD_MAP = {
  CLIENT_LOAN_ID: 'loanId',
  LOAN_AMOUNT: 'loanAmount',
  EMI_AMOUNT: 'emiAmount',
  PRODUCT: 'product',
  SUB_PRODUCT: 'subProduct',
  NUMBER_OF_PAID_INSTALLMENTS: 'numberOfPaidInstallments',
  EARLIEST_UNPAID_EMI_DATE: 'earliestUnpaidEmiDate',
  TOTAL_DUE: 'totalDue',
  TOTAL_PRINCIPAL_DUE: 'totalPrincipalDue',
  TOTAL_INTEREST_DUE: 'totalInterestDue',
  TOTAL_FEES_DUE: 'totalFeesDue',
  CURRENT_DPD: 'currentDpd',
  CUSTOMER_ID: 'customerId',
  CUSTOMER_NAME: 'customerName',
  FIRST_NAME: 'firstName',
  MIDDLE_NAME: 'middleName',
  LAST_NAME: 'lastName',
  MOBILE_NUMBER: 'mobile',
  EMAIL: 'email',
  PREFERRED_LANGUAGE: 'preferredLanguage',
  client_address_id: 'clientAddressId',
  LINE_1: 'line1',
  LINE_2: 'line2',
  LINE_3: 'line3',
  LANDMARK: 'landmark',
  PINCODE: 'pincode',
  CITY: 'city',
  STATE: 'state',
  FINANCIER_ID: 'financierId',
  PAYMENT_LINK: 'paymentLink',
  TOTAL_PRINCIPAL_OUTSTANDING: 'totalPrincipalOutstanding',
  FORECLOSURE_AMOUNT: 'foreclosureAmount',
  COLLECTABLE_EMI_AMOUNT: 'collectableEmiAmount',
  NO_OF_INSTALLMENTS: 'noOfInstallments',
  IS_NPA: 'isNpa',
  NO_OF_EMIS_PAID: 'noOfEmisPaid',
  NO_OF_EMIS_UNPAID: 'noOfEmisUnpaid',
  upcoming_emi_amount: 'upcomingEmiAmount',
  overdue_emi_amount: 'overdueEmiAmount',
  overdue_accrued_interest: 'overdueAccruedInterest',
  overdue_charges: 'overdueCharges',
  no_of_emis_overdue: 'noOfEmisOverdue',
  latest_payment_date: 'latestPaymentDate',
  total_outstanding: 'totalOutstanding',
};

function toLoanFields(payload) {
  const out = {};
  for (const [key, field] of Object.entries(LOAN_FIELD_MAP)) {
    if (payload[key] !== undefined) out[field] = payload[key];
  }
  delete out.loanId; // the key column is handled separately (where/create id)
  return out;
}

export async function createUploadReview(db, actor, { type, fileName, buffer, storage }) {
  const config = getUploadConfig(type);
  if (!config) throw new AppError(404, 'NOT_FOUND', `Unknown upload type: ${type}`);

  if (buffer.length > MAX_FILE_BYTES) throw fileRejected('File is larger than 10 MB');

  let headers, rows;
  try {
    ({ headers, rows } = await readRows(buffer, fileName, { maxRows: MAX_ROWS }));
  } catch (err) {
    throw fileRejected(err.message);
  }

  const { headerToKey, missing } = matchHeaders(headers, config);
  if (missing.length > 0) {
    throw fileRejected(`Missing required column(s): ${missing.join(', ')}`);
  }

  const keys = [
    ...new Set(
      rows
        .map(
          (r) => r.cells[Object.keys(headerToKey).find((h) => headerToKey[h] === config.keyColumn)],
        )
        .filter(Boolean),
    ),
  ];
  const existingRows = keys.length
    ? await db.loan.findMany({ where: { loanId: { in: keys } } })
    : [];
  const existingIds = new Set(existingRows.map((r) => r.loanId));

  const classified = processRows(rows, config, headerToKey, existingIds);
  const filePath = await storage.save(buffer, fileName);

  return db.$transaction(async (tx) => {
    const upload = await tx.dataUpload.create({
      data: {
        uploadType: type,
        fileName,
        filePath,
        uploadedBy: actor.id,
        totalRows: classified.length,
        newRows: classified.filter((r) => r.result === 'New').length,
        updatedRows: classified.filter((r) => r.result === 'Updated').length,
        failedRows: classified.filter((r) => r.result === 'Error').length,
        status: 'Reviewed',
      },
    });
    await tx.uploadRow.createMany({
      data: classified.map((r) => ({
        uploadId: upload.id,
        rowNo: r.rowNo,
        loanId: r.payload[config.keyColumn] ?? null,
        result: r.result,
        issue: r.issue,
        payload: r.payload,
      })),
    });
    await audit(tx, {
      actorId: actor.id,
      action: 'UPLOAD_CREATED',
      entityType: 'DATA_UPLOAD',
      entityId: upload.id,
      after: { uploadType: type, fileName, totalRows: upload.totalRows },
    });
    return upload;
  });
}

export async function importUpload(db, actor, uploadId) {
  const upload = await db.dataUpload.findUnique({ where: { id: uploadId } });
  if (!upload) throw new AppError(404, 'NOT_FOUND', 'Upload not found');
  if (upload.status !== 'Reviewed') {
    throw new AppError(409, 'INVALID_STATE', `Upload is already ${upload.status}`);
  }

  const goodRows = await db.uploadRow.findMany({
    where: { uploadId, result: { in: ['New', 'Updated'] } },
  });

  return db.$transaction(
    async (tx) => {
      const guard = await tx.dataUpload.updateMany({
        where: { id: uploadId, status: 'Reviewed' },
        data: { status: 'Imported' },
      });
      if (guard.count === 0) throw new AppError(409, 'INVALID_STATE', 'Upload is already Imported');

      const ids = goodRows.map((r) => r.loanId).filter(Boolean);
      const existing = ids.length ? await tx.loan.findMany({ where: { loanId: { in: ids } } }) : [];
      const existingIds = new Set(existing.map((l) => l.loanId));

      let newCount = 0;
      let updatedCount = 0;
      for (const row of goodRows) {
        const fields = toLoanFields(row.payload);
        fields.lastUploadId = upload.id;
        if (existingIds.has(row.loanId)) {
          await tx.loan.update({ where: { loanId: row.loanId }, data: fields });
          updatedCount++;
        } else {
          await tx.loan.create({ data: { loanId: row.loanId, ...fields } });
          newCount++;
        }
      }

      const updated = await tx.dataUpload.update({
        where: { id: uploadId },
        data: {
          newRows: newCount,
          updatedRows: updatedCount,
          failedRows: upload.totalRows - newCount - updatedCount,
        },
      });
      await audit(tx, {
        actorId: actor.id,
        action: 'UPLOAD_IMPORTED',
        entityType: 'DATA_UPLOAD',
        entityId: upload.id,
        after: { newRows: newCount, updatedRows: updatedCount, failedRows: updated.failedRows },
      });
      return updated;
    },
    { timeout: 60000 },
  );
}

export async function listUploads(db, { page, pageSize }) {
  const [items, total] = await Promise.all([
    db.dataUpload.findMany({
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.dataUpload.count(),
  ]);
  return { items, total, page, pageSize };
}

export async function getUpload(db, id) {
  const upload = await db.dataUpload.findUnique({ where: { id } });
  if (!upload) throw new AppError(404, 'NOT_FOUND', 'Upload not found');
  return upload;
}

export async function listUploadRows(db, uploadId, { result, page, pageSize }) {
  await getUpload(db, uploadId);
  const where = { uploadId, ...(result ? { result } : {}) };
  const [items, total] = await Promise.all([
    db.uploadRow.findMany({
      where,
      orderBy: [{ rowNo: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.uploadRow.count({ where }),
  ]);
  return { items: items.map((r) => ({ ...r, id: String(r.id) })), total, page, pageSize };
}

export async function buildErrorCsv(db, uploadId) {
  await getUpload(db, uploadId);
  const rows = await db.uploadRow.findMany({
    where: { uploadId, result: 'Error' },
    orderBy: [{ rowNo: 'asc' }],
  });
  return toCsv(
    ['row', 'loan_id', 'issue'],
    rows.map((r) => ({ row: r.rowNo, loan_id: r.loanId ?? '', issue: r.issue ?? '' })),
  );
}

export function assertKnownType(type) {
  if (!getUploadConfig(type)) throw new AppError(404, 'NOT_FOUND', `Unknown upload type: ${type}`);
  return type;
}

export { fileRejected, validationError };
