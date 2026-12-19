// Canonical columns = the UI prototype's loan template (43 columns, 8 required).
// Guide-style names and architecture extras are accepted as aliases / optional columns.
const col = (key, header, type, dbField, opts = {}) => ({ key, header, type, dbField, ...opts });

export const loanUploadConfig = {
  type: 'loan',
  label: 'Settlement eligible cases',
  keyColumn: 'CLIENT_LOAN_ID',
  uniqueInFile: true,
  columns: [
    col('CLIENT_LOAN_ID', 'CLIENT_LOAN_ID', 'text', 'loanId', {
      required: true,
      aliases: ['loan_id', 'client_loan_id'],
    }),
    col('LOAN_AMOUNT', 'LOAN_AMOUNT', 'money', 'loanAmount', { aliases: ['loan_amount'] }),
    col('EMI_AMOUNT', 'EMI_AMOUNT', 'money', 'emiAmount', { aliases: ['emi_amount'] }),
    col('PRODUCT', 'PRODUCT', 'text', 'product', { required: true, aliases: ['product'] }),
    col('SUB_PRODUCT', 'SUB_PRODUCT', 'text', 'subProduct', { aliases: ['sub_product'] }),
    col('NUMBER_OF_PAID_INSTALLMENTS', 'NUMBER_OF_PAID_INSTALLMENTS', 'int', 'numberOfPaidInstallments', {
      aliases: ['paid_emis'],
    }),
    col('EARLIEST_UNPAID_EMI_DATE', 'EARLIEST_UNPAID_EMI_DATE', 'date', 'earliestUnpaidEmiDate', {
      aliases: ['first_emi_date'],
    }),
    col('TOTAL_DUE', 'TOTAL_DUE', 'money', 'totalDue'),
    col('TOTAL_PRINCIPAL_DUE', 'TOTAL_PRINCIPAL_DUE', 'money', 'totalPrincipalDue'),
    col('TOTAL_INTEREST_DUE', 'TOTAL_INTEREST_DUE', 'money', 'totalInterestDue', {
      required: true,
      aliases: ['interest_due'],
    }),
    col('TOTAL_FEES_DUE', 'TOTAL_FEES_DUE', 'money', 'totalFeesDue', {
      required: true,
      aliases: ['fees_due'],
    }),
    col('CURRENT_DPD', 'CURRENT_DPD', 'int', 'currentDpd', {
      required: true,
      aliases: ['current_dpd'],
    }),
    col('CUSTOMER_ID', 'CUSTOMER_ID', 'text', 'customerId', { aliases: ['customer_id'] }),
    col('CUSTOMER_NAME', 'CUSTOMER_NAME', 'text', 'customerName', {
      required: true,
      aliases: ['customer_name'],
    }),
    col('FIRST_NAME', 'FIRST_NAME', 'text', 'firstName', { aliases: ['first_name'] }),
    col('MIDDLE_NAME', 'MIDDLE_NAME', 'text', 'middleName', { aliases: ['middle_name'] }),
    col('LAST_NAME', 'LAST_NAME', 'text', 'lastName', { aliases: ['last_name'] }),
    col('MOBILE_NUMBER', 'MOBILE_NUMBER', 'mobile', 'mobile', {
      required: true,
      aliases: ['mobile'],
    }),
    col('EMAIL', 'EMAIL', 'email', 'email', { aliases: ['email'] }),
    col('PREFERRED_LANGUAGE', 'PREFERRED_LANGUAGE', 'text', 'preferredLanguage', {
      aliases: ['preferred_language'],
    }),
    col('client_address_id', 'client_address_id', 'text', 'clientAddressId'),
    col('LINE_1', 'LINE_1', 'text', 'line1', { aliases: ['line_1'] }),
    col('LINE_2', 'LINE_2', 'text', 'line2', { aliases: ['line_2'] }),
    col('LINE_3', 'LINE_3', 'text', 'line3', { aliases: ['line_3'] }),
    col('LANDMARK', 'LANDMARK', 'text', 'landmark', { aliases: ['landmark'] }),
    col('PINCODE', 'PINCODE', 'pincode', 'pincode', { aliases: ['pincode'] }),
    col('CITY', 'CITY', 'text', 'city', { aliases: ['city'] }),
    col('STATE', 'STATE', 'text', 'state', { aliases: ['state'] }),
    col('FINANCIER_ID', 'FINANCIER_ID', 'text', 'financierId'),
    col('PAYMENT_LINK', 'PAYMENT_LINK', 'url', 'paymentLink'),
    col('TOTAL_PRINCIPAL_OUTSTANDING', 'TOTAL_PRINCIPAL_OUTSTANDING', 'money', 'totalPrincipalOutstanding', {
      required: true,
      aliases: ['principal_outstanding'],
    }),
    col('FORECLOSURE_AMOUNT', 'FORECLOSURE_AMOUNT', 'money', 'foreclosureAmount', {
      aliases: ['foreclosure_amount'],
    }),
    col('COLLECTABLE_EMI_AMOUNT', 'COLLECTABLE_EMI_AMOUNT', 'money', 'collectableEmiAmount'),
    col('NO_OF_INSTALLMENTS', 'NO_OF_INSTALLMENTS', 'int', 'noOfInstallments'),
    col('IS_NPA', 'IS_NPA', 'bool', 'isNpa', { aliases: ['is_npa'] }),
    col('NO_OF_EMIS_PAID', 'NO_OF_EMIS_PAID', 'int', 'noOfEmisPaid'),
    col('NO_OF_EMIS_UNPAID', 'NO_OF_EMIS_UNPAID', 'int', 'noOfEmisUnpaid', {
      aliases: ['unpaid_emis'],
    }),
    col('upcoming_emi_amount', 'upcoming_emi_amount', 'money', 'upcomingEmiAmount'),
    col('overdue_emi_amount', 'overdue_emi_amount', 'money', 'overdueEmiAmount'),
    col('overdue_accrued_interest', 'overdue_accrued_interest', 'money', 'overdueAccruedInterest'),
    col('overdue_charges', 'overdue_charges', 'money', 'overdueCharges'),
    col('no_of_emis_overdue', 'no_of_emis_overdue', 'int', 'noOfEmisOverdue', {
      aliases: ['overdue_emis'],
    }),
    col('latest_payment_date', 'latest_payment_date', 'date', 'latestPaymentDate'),
    col('total_outstanding', 'total_outstanding', 'money', 'totalOutstanding'),
    // Architecture extras, optional, not in the prototype template. No matching Loan
    // column exists (see loan-data-upload design.md); accepted and parsed but not
    // persisted, same as before this file had `dbField`.
    col('tenure', 'TENURE', 'int', undefined),
    col('interest_rate', 'INTEREST_RATE', 'decimal', undefined),
    col('last_emi_date', 'LAST_EMI_DATE', 'date', undefined),
    col('lat', 'LAT', 'decimal', undefined),
    col('long', 'LONG', 'decimal', undefined),
    col('branch', 'BRANCH', 'text', undefined),
    col('area', 'AREA', 'text', undefined),
    col('zone', 'ZONE', 'text', undefined),
    col('region', 'REGION', 'text', undefined),
  ],
};
