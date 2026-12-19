import { AppError, validationError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { readRows } from '../../lib/excel.js';
import { toCsv } from '../../lib/csv.js';
import { matchHeaders, processRows, toDbFields } from '../import-framework/core.js';
import { getUploadConfig } from '../import-framework/registry.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 10000;

function fileRejected(message) {
  return new AppError(422, 'FILE_REJECTED', message);
}

// Maps a row payload to the fields of its target table, excluding the key column
// itself (callers handle the id via where/create separately).
function toTargetFields(config, payload) {
  const out = toDbFields(config, payload);
  const keyCol = config.columns.find((c) => c.key === config.keyColumn);
  if (keyCol?.dbField) delete out[keyCol.dbField];
  return out;
}

async function lookupLoanIds(db, keys) {
  if (!keys.length) return new Set();
  const rows = await db.loan.findMany({ where: { loanId: { in: keys } } });
  return new Set(rows.map((r) => r.loanId));
}

// Ids already present in the row's *target* table, used to tell New from Updated.
// Collateral has no per-row identity (many rows per loan, always replaced on
// import), so every valid collateral row classifies as New.
async function lookupExistingIds(db, type, keys) {
  if (!keys.length) return new Set();
  if (type === 'loan') return lookupLoanIds(db, keys);
  if (type === 'additional') {
    const rows = await db.additionalData.findMany({ where: { loanId: { in: keys } } });
    return new Set(rows.map((r) => r.loanId));
  }
  return new Set();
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

  const keyHeader = Object.keys(headerToKey).find((h) => headerToKey[h] === config.keyColumn);
  const keys = [...new Set(rows.map((r) => r.cells[keyHeader]).filter(Boolean))];

  const existingIds = await lookupExistingIds(db, type, keys);
  const existingLoanIds = config.mustExistIn === 'loan' ? await lookupLoanIds(db, keys) : new Set();

  const classified = processRows(rows, config, headerToKey, existingIds, existingLoanIds);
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
  const config = getUploadConfig(upload.uploadType);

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

      let newCount = 0;
      let updatedCount = 0;

      if (upload.uploadType === 'collateral') {
        // No per-row identity: a file's valid rows replace all of a loan's
        // existing collaterals, grouped by loan id, in this same transaction.
        const byLoan = new Map();
        for (const row of goodRows) {
          const list = byLoan.get(row.loanId) ?? [];
          list.push(toTargetFields(config, row.payload));
          byLoan.set(row.loanId, list);
        }
        for (const [loanId, items] of byLoan) {
          await tx.collateral.deleteMany({ where: { loanId } });
          await tx.collateral.createMany({ data: items.map((fields) => ({ loanId, ...fields })) });
        }
        newCount = goodRows.length;
      } else if (upload.uploadType === 'additional') {
        const ids = goodRows.map((r) => r.loanId).filter(Boolean);
        const existing = ids.length
          ? await tx.additionalData.findMany({ where: { loanId: { in: ids } } })
          : [];
        const existingIds = new Set(existing.map((a) => a.loanId));
        for (const row of goodRows) {
          const fields = toTargetFields(config, row.payload);
          if (existingIds.has(row.loanId)) {
            await tx.additionalData.update({ where: { loanId: row.loanId }, data: fields });
            updatedCount++;
          } else {
            await tx.additionalData.create({ data: { loanId: row.loanId, ...fields } });
            newCount++;
          }
        }
      } else {
        const ids = goodRows.map((r) => r.loanId).filter(Boolean);
        const existing = ids.length ? await tx.loan.findMany({ where: { loanId: { in: ids } } }) : [];
        const existingIds = new Set(existing.map((l) => l.loanId));
        for (const row of goodRows) {
          const fields = toTargetFields(config, row.payload);
          fields.lastUploadId = upload.id;
          if (existingIds.has(row.loanId)) {
            await tx.loan.update({ where: { loanId: row.loanId }, data: fields });
            updatedCount++;
          } else {
            await tx.loan.create({ data: { loanId: row.loanId, ...fields } });
            newCount++;
          }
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
