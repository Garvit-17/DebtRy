import { useState } from 'react';
import { Alert, Descriptions, Drawer, Input, Table, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api, apiError } from '../api/client.js';
import { formatMoney } from '../lib/format.js';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');

const COLLATERAL_COLUMNS = [
  { title: 'Type', dataIndex: 'collateralType' },
  { title: 'Description', dataIndex: 'description', render: (v) => v ?? '—' },
  { title: 'Registration no.', dataIndex: 'registrationNo', render: (v) => v ?? '—' },
  { title: 'Original value', dataIndex: 'originalValue', render: formatMoney },
  {
    title: 'Current market value',
    dataIndex: 'currentMarketValue',
    render: formatMoney,
  },
  { title: 'Valuation date', dataIndex: 'valuationDate', render: fmtDate },
  { title: 'Ownership', dataIndex: 'ownershipStatus', render: (v) => v ?? '—' },
  { title: 'Repossession', dataIndex: 'repossessionStatus', render: (v) => v ?? '—' },
  { title: 'Legal charge', dataIndex: 'legalChargeStatus', render: (v) => v ?? '—' },
];

export default function Loans() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openLoanId, setOpenLoanId] = useState(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['loans', { search, page }],
    queryFn: async () =>
      (await api.get('/loans', { params: { search: search || undefined, page, pageSize: 20 } }))
        .data,
  });

  const { data: detail } = useQuery({
    queryKey: ['loans', openLoanId],
    queryFn: async () => (await api.get(`/loans/${openLoanId}`)).data.loan,
    enabled: Boolean(openLoanId),
  });

  const columns = [
    { title: 'Loan ID', dataIndex: 'loanId' },
    { title: 'Customer', dataIndex: 'customerName' },
    { title: 'Product', dataIndex: 'product' },
    { title: 'City', dataIndex: 'city' },
    { title: 'Mobile', dataIndex: 'mobile' },
    { title: 'DPD', dataIndex: 'currentDpd' },
    { title: 'Principal outstanding', dataIndex: 'totalPrincipalOutstanding', render: formatMoney },
  ];

  return (
    <div>
      <Typography.Title level={3}>Loans</Typography.Title>
      <Typography.Paragraph type="secondary">
        Loans brought in by Data management uploads.
      </Typography.Paragraph>
      <Input.Search
        allowClear
        placeholder="Search loan ID, customer name or mobile"
        style={{ width: 320, marginBottom: 16 }}
        onSearch={(v) => {
          setPage(1);
          setSearch(v);
        }}
      />
      {error && (
        <Alert
          type="error"
          showIcon
          message={apiError(error).message}
          style={{ marginBottom: 12 }}
        />
      )}
      <Table
        rowKey="loanId"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items}
        onRow={(record) => ({ onClick: () => setOpenLoanId(record.loanId) })}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total,
          onChange: setPage,
          showSizeChanger: false,
        }}
        locale={{ emptyText: 'No loans yet — upload a file in Data management' }}
      />
      <Drawer
        title={openLoanId}
        open={Boolean(openLoanId)}
        onClose={() => setOpenLoanId(null)}
        width={480}
      >
        {detail && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="Customer">{detail.customerName}</Descriptions.Item>
            <Descriptions.Item label="Mobile">{detail.mobile}</Descriptions.Item>
            <Descriptions.Item label="Email">{detail.email ?? '—'}</Descriptions.Item>
            <Descriptions.Item label="Product">
              {detail.product} {detail.subProduct ? `/ ${detail.subProduct}` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="City / State">
              {detail.city ?? '—'} {detail.state ? `, ${detail.state}` : ''}
            </Descriptions.Item>
            <Descriptions.Item label="Current DPD">{detail.currentDpd}</Descriptions.Item>
            <Descriptions.Item label="NPA">{detail.isNpa ? 'Yes' : 'No'}</Descriptions.Item>
            <Descriptions.Item label="Principal outstanding">
              {formatMoney(detail.totalPrincipalOutstanding)}
            </Descriptions.Item>
            <Descriptions.Item label="Interest due">{formatMoney(detail.totalInterestDue)}</Descriptions.Item>
            <Descriptions.Item label="Fees due">{formatMoney(detail.totalFeesDue)}</Descriptions.Item>
            <Descriptions.Item label="Total outstanding">
              {formatMoney(detail.totalOutstanding)}
            </Descriptions.Item>
            <Descriptions.Item label="Open case">{detail.openCaseId ?? 'None'}</Descriptions.Item>
          </Descriptions>
        )}

        {detail && (
          <>
            <Typography.Title level={5} style={{ marginTop: 24 }}>
              Collateral
            </Typography.Title>
            {detail.collaterals.length === 0 ? (
              <Typography.Text type="secondary">No collateral on file</Typography.Text>
            ) : (
              <Table
                rowKey={(r) => r.id}
                size="small"
                columns={COLLATERAL_COLUMNS}
                dataSource={detail.collaterals}
                pagination={false}
                scroll={{ x: true }}
              />
            )}
          </>
        )}

        {detail && (
          <>
            <Typography.Title level={5} style={{ marginTop: 24 }}>
              Additional data
            </Typography.Title>
            {!detail.additionalData ? (
              <Typography.Text type="secondary">No additional data on file</Typography.Text>
            ) : (
              <Descriptions column={1} bordered size="small">
                <Descriptions.Item label="Guarantor name">
                  {detail.additionalData.guarantorName ?? '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Guarantor mobile">
                  {detail.additionalData.guarantorMobile ?? '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Last contact date">
                  {fmtDate(detail.additionalData.lastContactDate)}
                </Descriptions.Item>
                <Descriptions.Item label="Contact outcome">
                  {detail.additionalData.contactOutcome ?? '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Legal case status">
                  {detail.additionalData.legalCaseStatus ?? '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Previous settlement">
                  {detail.additionalData.previousSettlementFlag ? 'Yes' : 'No'}
                </Descriptions.Item>
                <Descriptions.Item label="Hardship reason">
                  {detail.additionalData.customerHardshipReason ?? '—'}
                </Descriptions.Item>
                <Descriptions.Item label="Remarks">
                  {detail.additionalData.remarks ?? '—'}
                </Descriptions.Item>
              </Descriptions>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
}
