import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Input,
  InputNumber,
  Modal,
  Select,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api, apiError } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatMoney as money } from '../lib/format.js';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '—');

const STATUS_COLOR = {
  Overdue: 'red',
  'Fully paid': 'green',
  'Partly paid': 'gold',
};

const PAYMENT_MODES = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
];

function RecordPaymentModal({ open, onCancel, onSubmit, submitting }) {
  const [paymentDate, setPaymentDate] = useState(null);
  const [amount, setAmount] = useState(null);
  const [mode, setMode] = useState('cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [remarks, setRemarks] = useState('');

  const canSubmit = Boolean(paymentDate) && amount > 0 && mode;

  return (
    <Modal
      title="Record payment"
      open={open}
      onCancel={onCancel}
      okButtonProps={{ disabled: !canSubmit, loading: submitting }}
      onOk={() =>
        onSubmit({
          payment_date: paymentDate.format('YYYY-MM-DD'),
          amount,
          mode,
          reference_no: referenceNo.trim() || undefined,
          remarks: remarks.trim() || undefined,
        })
      }
      okText="Record"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <DatePicker
          placeholder="Payment date"
          style={{ width: '100%' }}
          disabledDate={(d) => d && d.isAfter(dayjs(), 'day')}
          value={paymentDate}
          onChange={setPaymentDate}
        />
        <InputNumber
          placeholder="Amount"
          style={{ width: '100%' }}
          min={0.01}
          value={amount}
          onChange={setAmount}
        />
        <Select style={{ width: '100%' }} options={PAYMENT_MODES} value={mode} onChange={setMode} />
        <Input
          placeholder="Reference no. (optional)"
          value={referenceNo}
          onChange={(e) => setReferenceNo(e.target.value)}
        />
        <Input.TextArea
          rows={2}
          placeholder="Remarks (optional)"
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
        />
      </div>
    </Modal>
  );
}

export default function LedgerDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [actionError, setActionError] = useState(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ledger', id],
    queryFn: async () => (await api.get(`/ledger/${id}`)).data.entry,
  });

  const recordPayment = useMutation({
    mutationFn: async (body) => (await api.post(`/ledger/${id}/payments`, body)).data.entry,
    onSuccess: async () => {
      setModalOpen(false);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['ledger', id] });
      await queryClient.invalidateQueries({ queryKey: ['ledger'] });
      await queryClient.invalidateQueries({ queryKey: ['cases'] });
    },
    onError: (err) => setActionError(apiError(err).message),
  });

  if (isLoading) {
    return (
      <div style={{ textAlign: 'center', padding: 48 }}>
        <Spin size="large" />
      </div>
    );
  }
  if (error) return <Alert type="error" showIcon message={apiError(error).message} />;
  if (!data) return null;

  const canRecordPayment = user.role === 'maker' && data.status !== 'Fully paid';

  return (
    <div>
      <Typography.Title level={3}>
        {data.id} <Tag color={STATUS_COLOR[data.status]}>{data.status}</Tag>
      </Typography.Title>

      {actionError && (
        <Alert
          type="error"
          showIcon
          message={actionError}
          style={{ marginBottom: 12 }}
          closable
          onClose={() => setActionError(null)}
        />
      )}

      <Card size="small" title="Settlement summary" style={{ marginBottom: 16 }}>
        <Descriptions column={3} size="small">
          <Descriptions.Item label="Loan ID">{data.loanId}</Descriptions.Item>
          <Descriptions.Item label="Customer">{data.loan?.customerName ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="Source">{data.source}</Descriptions.Item>
          <Descriptions.Item label="Settlement amount">{money(data.settlementAmount)}</Descriptions.Item>
          <Descriptions.Item label="Case" span={2}>
            {data.caseId ?? '—'}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card
        size="small"
        title="Instalments"
        style={{ marginBottom: 16 }}
        extra={
          canRecordPayment && (
            <Button type="primary" size="small" onClick={() => setModalOpen(true)}>
              Record payment
            </Button>
          )
        }
      >
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={data.instalments}
          columns={[
            { title: 'Instalment', dataIndex: 'instalmentNo' },
            { title: 'Due date', dataIndex: 'dueDate', render: fmtDate },
            { title: 'Amount', dataIndex: 'amount', render: money },
            { title: 'Paid', dataIndex: 'paidAmount', render: money },
            {
              title: 'Status',
              dataIndex: 'status',
              render: (v) => <Tag color={v === 'paid' ? 'green' : v === 'partly_paid' ? 'gold' : undefined}>{v}</Tag>,
            },
          ]}
        />
      </Card>

      <Card size="small" title="Payment history">
        {data.payments.length === 0 ? (
          <Typography.Text type="secondary">No payments recorded yet</Typography.Text>
        ) : (
          <Table
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={[...data.payments].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))}
            columns={[
              { title: 'Date', dataIndex: 'paymentDate', render: fmtDate },
              { title: 'Amount', dataIndex: 'amount', render: money },
              { title: 'Mode', dataIndex: 'mode' },
              { title: 'Reference', dataIndex: 'referenceNo', render: (v) => v ?? '—' },
              { title: 'Remarks', dataIndex: 'remarks', render: (v) => v ?? '—' },
            ]}
          />
        )}
      </Card>

      <RecordPaymentModal
        open={modalOpen}
        submitting={recordPayment.isPending}
        onCancel={() => setModalOpen(false)}
        onSubmit={(body) => recordPayment.mutate(body)}
      />
    </div>
  );
}
