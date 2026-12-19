// Columns proposed in architecture.md 3.3: the prototype does not define this file,
// so this list is canonical. One row per loan (unique in file); a row's loan id
// must already exist (see loan.js / mustExistIn).
const col = (key, header, type, dbField, opts = {}) => ({ key, header, type, dbField, ...opts });

export const additionalUploadConfig = {
  type: 'additional',
  label: 'Additional data',
  keyColumn: 'loan_id',
  uniqueInFile: true,
  mustExistIn: 'loan',
  columns: [
    col('loan_id', 'loan_id', 'text', 'loanId', { required: true }),
    col('guarantor_name', 'guarantor_name', 'text', 'guarantorName'),
    col('guarantor_mobile', 'guarantor_mobile', 'mobile', 'guarantorMobile'),
    col('last_contact_date', 'last_contact_date', 'date', 'lastContactDate'),
    col('contact_outcome', 'contact_outcome', 'text', 'contactOutcome'),
    col('legal_case_status', 'legal_case_status', 'text', 'legalCaseStatus'),
    col('previous_settlement_flag', 'previous_settlement_flag', 'bool', 'previousSettlementFlag'),
    col('customer_hardship_reason', 'customer_hardship_reason', 'text', 'customerHardshipReason'),
    col('remarks', 'remarks', 'text', 'remarks'),
  ],
};
