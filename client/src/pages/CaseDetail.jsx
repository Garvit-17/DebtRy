import { Alert, Card, Descriptions, Steps, Table, Tag, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { api, apiError } from '../api/client.js';

const money = (v) => (v != null ? `₹${v}` : '—');
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');

export default function CaseDetail() {
  const { id } = useParams();

  const { data, isLoading, error } = useQuery({
    queryKey: ['cases', id],
    queryFn: async () => (await api.get(`/cases/${id}`)).data.case,
  });

  if (isLoading) return null;
  if (error) return <Alert type="error" showIcon message={apiError(error).message} />;
  if (!data) return null;

  const levels = [...new Set(data.approvalSteps.map((s) => s.level))].sort((a, b) => a - b);

  return (
    <div>
      <Typography.Title level={3}>
        {data.id} <Tag>{data.status}</Tag>
      </Typography.Title>

      <Card size="small" title="Settlement summary" style={{ marginBottom: 16 }}>
        <Descriptions column={3} size="small">
          <Descriptions.Item label="Loan ID">{data.loanId}</Descriptions.Item>
          <Descriptions.Item label="Revision">{data.revision}</Descriptions.Item>
          <Descriptions.Item label="Current level">{data.currentLevel}</Descriptions.Item>
          <Descriptions.Item label="Total outstanding">{money(data.totalOutstanding)}</Descriptions.Item>
          <Descriptions.Item label="Total waiver">{money(data.totalWaiver)}</Descriptions.Item>
          <Descriptions.Item label="Final settlement">
            {money(data.finalSettlementAmount)}
          </Descriptions.Item>
          <Descriptions.Item label="Maker remarks" span={3}>
            {data.makerRemarks ?? '—'}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card size="small" title="Waiver by component" style={{ marginBottom: 16 }}>
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={data.components}
          columns={[
            { title: 'Component', dataIndex: 'component' },
            { title: 'Outstanding', dataIndex: 'outstanding', render: money },
            { title: 'Waiver amount', dataIndex: 'waiverAmount', render: money },
            { title: 'Waiver %', dataIndex: 'waiverPct', render: (v) => `${v}%` },
          ]}
        />
      </Card>

      <Card size="small" title="Payment plan" style={{ marginBottom: 16 }}>
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={data.paymentPlan}
          columns={[
            { title: 'Instalment', dataIndex: 'instalmentNo' },
            { title: 'Due date', dataIndex: 'dueDate', render: fmtDate },
            { title: 'Amount', dataIndex: 'amount', render: money },
          ]}
        />
      </Card>

      <Card size="small" title="Approval timeline" style={{ marginBottom: 16 }}>
        <Steps
          direction="vertical"
          size="small"
          items={levels.map((level) => {
            const stepsAtLevel = data.approvalSteps.filter((s) => s.level === level);
            const status = stepsAtLevel.some((s) => s.status === 'rejected' || s.status === 'sent_back')
              ? 'error'
              : stepsAtLevel.every((s) => s.status === 'approved' || s.status === 'skipped')
                ? 'finish'
                : stepsAtLevel.some((s) => s.status === 'pending')
                  ? 'process'
                  : 'wait';
            return {
              title: `Level ${level}`,
              status,
              description: stepsAtLevel.map((s) => (
                <div key={s.id}>
                  {s.designation} — {s.status}
                  {s.deciderName ? ` (${s.deciderName})` : ''}
                  {s.comment ? `: ${s.comment}` : ''}
                </div>
              )),
            };
          })}
        />
      </Card>

      <Card size="small" title="Documents" style={{ marginBottom: 16 }}>
        {data.documents.length === 0 ? (
          <Typography.Text type="secondary">No documents attached</Typography.Text>
        ) : (
          <Table
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={data.documents}
            columns={[
              { title: 'File name', dataIndex: 'fileName' },
              { title: 'Size', dataIndex: 'size', render: (v) => `${Math.round(v / 1024)} KB` },
              { title: 'Uploaded', dataIndex: 'createdAt', render: (d) => new Date(d).toLocaleString() },
            ]}
          />
        )}
      </Card>

      <Card size="small" title="Loan summary" style={{ marginBottom: 16 }}>
        <Descriptions column={2} size="small">
          <Descriptions.Item label="Customer">{data.loan.customerName}</Descriptions.Item>
          <Descriptions.Item label="Product">{data.loan.product}</Descriptions.Item>
          <Descriptions.Item label="Principal outstanding">
            {money(data.loan.totalPrincipalOutstanding)}
          </Descriptions.Item>
          <Descriptions.Item label="Interest due">{money(data.loan.totalInterestDue)}</Descriptions.Item>
          <Descriptions.Item label="Fees due">{money(data.loan.totalFeesDue)}</Descriptions.Item>
          <Descriptions.Item label="Current DPD">{data.loan.currentDpd}</Descriptions.Item>
          <Descriptions.Item label="Collateral" span={2}>
            {data.loan.collaterals?.length
              ? data.loan.collaterals.map((c) => c.collateralType).join(', ')
              : 'None on file'}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card size="small" title="Audit history">
        {data.auditHistory.length === 0 ? (
          <Typography.Text type="secondary">No audit entries yet</Typography.Text>
        ) : (
          <Table
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={[...data.auditHistory].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))}
            columns={[
              { title: 'Action', dataIndex: 'action' },
              { title: 'Before', dataIndex: 'beforeJson', render: (v) => v?.status ?? '—' },
              { title: 'After', dataIndex: 'afterJson', render: (v) => v?.status ?? '—' },
              { title: 'Comment', dataIndex: 'afterJson', render: (v) => v?.comment ?? '—' },
              { title: 'When', dataIndex: 'createdAt', render: (d) => new Date(d).toLocaleString() },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
