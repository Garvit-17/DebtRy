import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Input,
  InputNumber,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { api, apiError } from '../api/client.js';

const COMPONENTS = [
  { key: 'principal', label: 'Principal', field: 'totalPrincipalOutstanding' },
  { key: 'interest', label: 'Interest', field: 'totalInterestDue' },
  { key: 'charges', label: 'Charges', field: 'totalFeesDue' },
];

let nextId = 1;
const uid = () => nextId++;

function pct(waiver, outstanding) {
  return outstanding > 0 ? Math.round((waiver / outstanding) * 10000) / 100 : 0;
}

// Display-only rounding: the server independently validates money in paise.
const round2 = (n) => Math.round(n * 100) / 100;

export default function CreateCase() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [loanIdInput, setLoanIdInput] = useState('');
  const [loan, setLoan] = useState(null);
  const [loanError, setLoanError] = useState(null);
  const [waivers, setWaivers] = useState({ principal: 0, interest: 0, charges: 0 });
  const [plan, setPlan] = useState([{ id: uid(), due_date: null, amount: 0 }]);
  const [remarks, setRemarks] = useState('');
  const [files, setFiles] = useState([]);
  const [previewResult, setPreviewResult] = useState(null);
  const [submitError, setSubmitError] = useState(null);

  const outstandingByComponent = useMemo(() => {
    const out = {};
    for (const c of COMPONENTS) out[c.key] = Number(loan?.[c.field] ?? 0);
    return out;
  }, [loan]);

  const totalOutstanding = Object.values(outstandingByComponent).reduce((a, b) => a + b, 0);
  const totalWaiver = Object.values(waivers).reduce((a, b) => a + Number(b || 0), 0);
  const finalSettlementAmount = totalOutstanding - totalWaiver;
  const planSum = plan.reduce((a, p) => a + Number(p.amount || 0), 0);
  const remainingToAllocate = finalSettlementAmount - planSum;

  const loadLoan = useMutation({
    mutationFn: async () => (await api.get(`/loans/${loanIdInput.trim()}`)).data.loan,
    onSuccess: (l) => {
      setLoan(l);
      setLoanError(null);
      setPreviewResult(null);
    },
    onError: (err) => {
      setLoan(null);
      setLoanError(apiError(err).message);
    },
  });

  const preview = useMutation({
    mutationFn: async () =>
      (
        await api.post('/cases/preview-route', {
          loan_id: loan.loanId,
          waivers,
        })
      ).data,
    onSuccess: (result) => setPreviewResult(result),
  });

  const submit = useMutation({
    mutationFn: async () => {
      const created = (
        await api.post('/cases', {
          loan_id: loan.loanId,
          waivers,
          payment_plan: plan.map((p) => ({
            due_date: p.due_date ? p.due_date.format('YYYY-MM-DD') : null,
            amount: Number(p.amount || 0),
          })),
          maker_remarks: remarks || undefined,
        })
      ).data.case;
      if (files.length > 0) {
        const form = new FormData();
        for (const f of files) form.append('files', f);
        await api.post(`/cases/${created.id}/documents`, form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }
      return created;
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['cases'] });
      navigate(`/cases/${created.id}`);
    },
    onError: (err) => setSubmitError(apiError(err)),
  });

  const updatePlanRow = (id, patch) =>
    setPlan(plan.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  return (
    <div>
      <Typography.Title level={3}>Create settlement offer</Typography.Title>

      <Card size="small" title="1. Pick a loan" style={{ marginBottom: 16 }}>
        <Space>
          <Input
            placeholder="Loan ID"
            value={loanIdInput}
            onChange={(e) => setLoanIdInput(e.target.value)}
            onPressEnter={() => loadLoan.mutate()}
            style={{ width: 240 }}
          />
          <Button onClick={() => loadLoan.mutate()} loading={loadLoan.isPending}>
            Load loan
          </Button>
        </Space>
        {loanError && <Alert type="error" showIcon message={loanError} style={{ marginTop: 12 }} />}
        {loan && (
          <Descriptions column={2} bordered size="small" style={{ marginTop: 16 }}>
            <Descriptions.Item label="Customer">{loan.customerName}</Descriptions.Item>
            <Descriptions.Item label="Product">{loan.product}</Descriptions.Item>
            <Descriptions.Item label="Principal outstanding">
              ₹{loan.totalPrincipalOutstanding}
            </Descriptions.Item>
            <Descriptions.Item label="Interest due">₹{loan.totalInterestDue}</Descriptions.Item>
            <Descriptions.Item label="Fees due">₹{loan.totalFeesDue}</Descriptions.Item>
            <Descriptions.Item label="Open case">{loan.openCaseId ?? 'None'}</Descriptions.Item>
            <Descriptions.Item label="Collateral" span={2}>
              {loan.collaterals?.length
                ? loan.collaterals.map((c) => c.collateralType).join(', ')
                : 'None on file'}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Card>

      {loan && (
        <>
          <Card size="small" title="2. Waiver by component" style={{ marginBottom: 16 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              {COMPONENTS.map((c) => (
                <Space key={c.key} wrap>
                  <Typography.Text style={{ width: 90, display: 'inline-block' }}>
                    {c.label}
                  </Typography.Text>
                  <Typography.Text type="secondary">
                    Outstanding ₹{outstandingByComponent[c.key]}
                  </Typography.Text>
                  <InputNumber
                    addonBefore="Waiver"
                    min={0}
                    max={outstandingByComponent[c.key]}
                    value={waivers[c.key]}
                    onChange={(v) => setWaivers({ ...waivers, [c.key]: v ?? 0 })}
                  />
                  <Tag>{pct(waivers[c.key], outstandingByComponent[c.key])}%</Tag>
                </Space>
              ))}
            </Space>
            <Descriptions column={3} size="small" style={{ marginTop: 16 }}>
              <Descriptions.Item label="Total outstanding">₹{round2(totalOutstanding)}</Descriptions.Item>
              <Descriptions.Item label="Total waiver">₹{round2(totalWaiver)}</Descriptions.Item>
              <Descriptions.Item label="Final settlement">
                ₹{round2(finalSettlementAmount)}
              </Descriptions.Item>
            </Descriptions>
            <Space style={{ marginTop: 12 }}>
              <Button onClick={() => preview.mutate()} loading={preview.isPending} disabled={totalWaiver <= 0}>
                Preview approval route
              </Button>
              {preview.isError && <Alert type="error" showIcon message={apiError(preview.error).message} />}
            </Space>
            {previewResult && (
              <div style={{ marginTop: 12 }}>
                {previewResult.levels.length === 0 ? (
                  <Typography.Text type="secondary">No approval levels for this waiver</Typography.Text>
                ) : (
                  <Space wrap>
                    {previewResult.levels.map((l) => (
                      <Tag key={l.level} color="blue">
                        L{l.level}: {l.designations.join(l.type === 'AND' ? ' & ' : ' or ')}
                      </Tag>
                    ))}
                  </Space>
                )}
              </div>
            )}
          </Card>

          <Card size="small" title="3. Payment plan" style={{ marginBottom: 16 }}>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={plan}
              columns={[
                {
                  title: 'Instalment',
                  render: (_, __, i) => i + 1,
                },
                {
                  title: 'Due date',
                  render: (_, row) => (
                    <DatePicker
                      value={row.due_date}
                      onChange={(d) => updatePlanRow(row.id, { due_date: d })}
                      disabledDate={(d) => d && d < dayjs().startOf('day')}
                    />
                  ),
                },
                {
                  title: 'Amount',
                  render: (_, row) => (
                    <InputNumber
                      min={0}
                      value={row.amount}
                      onChange={(v) => updatePlanRow(row.id, { amount: v ?? 0 })}
                    />
                  ),
                },
                {
                  title: '',
                  render: (_, row) => (
                    <Button
                      icon={<DeleteOutlined />}
                      onClick={() => setPlan(plan.filter((p) => p.id !== row.id))}
                    />
                  ),
                },
              ]}
            />
            <Button
              size="small"
              icon={<PlusOutlined />}
              style={{ marginTop: 8 }}
              onClick={() => setPlan([...plan, { id: uid(), due_date: null, amount: 0 }])}
            >
              Add instalment
            </Button>
            <Typography.Paragraph style={{ marginTop: 12 }}>
              Remaining to allocate: <strong>₹{round2(remainingToAllocate)}</strong>
            </Typography.Paragraph>
          </Card>

          <Card size="small" title="4. Remarks and documents" style={{ marginBottom: 16 }}>
            <Input.TextArea
              rows={3}
              placeholder="Maker remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </Card>

          {submitError && (
            <Alert
              type="error"
              showIcon
              message={submitError.message}
              description={submitError.details?.map((d) => (
                <div key={d.path}>
                  {d.path}: {d.message}
                </div>
              ))}
              style={{ marginBottom: 16 }}
            />
          )}
          <Button type="primary" onClick={() => submit.mutate()} loading={submit.isPending}>
            Submit
          </Button>
        </>
      )}
    </div>
  );
}
