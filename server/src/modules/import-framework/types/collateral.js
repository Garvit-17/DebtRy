// Columns proposed in architecture.md 3.2: the prototype does not define this file,
// so this list is canonical. One loan can have several collaterals (not unique in file);
// a row's loan id must already exist (see loan.js / mustExistIn).
const col = (key, header, type, dbField, opts = {}) => ({ key, header, type, dbField, ...opts });

export const collateralUploadConfig = {
  type: 'collateral',
  label: 'Collateral data',
  keyColumn: 'loan_id',
  uniqueInFile: false,
  mustExistIn: 'loan',
  columns: [
    col('loan_id', 'loan_id', 'text', 'loanId', { required: true }),
    col('collateral_type', 'collateral_type', 'text', 'collateralType', { required: true }),
    col('description', 'description', 'text', 'description'),
    col('registration_no', 'registration_no', 'text', 'registrationNo'),
    col('original_value', 'original_value', 'money', 'originalValue'),
    col('current_market_value', 'current_market_value', 'money', 'currentMarketValue'),
    col('valuation_date', 'valuation_date', 'date', 'valuationDate'),
    col('ownership_status', 'ownership_status', 'text', 'ownershipStatus'),
    col('repossession_status', 'repossession_status', 'text', 'repossessionStatus'),
    col('legal_charge_status', 'legal_charge_status', 'text', 'legalChargeStatus'),
  ],
};
