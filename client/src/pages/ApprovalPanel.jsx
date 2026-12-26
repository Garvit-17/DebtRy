import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Modal,
  Space,
  Steps,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiError } from '../api/client.js';
import { formatMoney as money } from '../lib/format.js';

function ApprovalTimeline({ approvalSteps }) {
  const levels = [...new Set(approvalSteps.map((s) => s.level))].sort((a, b) => a - b);
  return (
    <Steps
      size="small"
      items={levels.map((level) => {
        const stepsAtLevel = approvalSteps.filter((s) => s.level === level);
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
          description: stepsAtLevel.map((s) => `${s.designation} — ${s.status}`).join(', '),
        };
      })}
    />
  );
}

function CaseCard({ caseId, onDecide, busy }) {
  const [commentModal, setCommentModal] = useState(null); // 'reject' | 'send-back' | null
  const [comment, setComment] = useState('');

  const { data: detail, isLoading } = useQuery({
    queryKey: ['cases', caseId],
    queryFn: async () => (await api.get(`/cases/${caseId}`)).data.case,
  });

  if (isLoading || !detail) return <Card size="small" loading style={{ marginBottom: 16 }} />;

  const totalCollateral = (detail.loan.collaterals ?? []).reduce(
    (sum, c) => sum + Number(c.currentMarketValue ?? 0),
    0,
  );

  const openCommentModal = (action) => {
    setComment('');
    setCommentModal(action);
  };

  const confirmComment = () => {
    onDecide(caseId, commentModal, comment);
    setCommentModal(null);
  };

  return (
    <Card size="small" style={{ marginBottom: 16 }}>
      <Typography.Title level={5} style={{ marginTop: 0 }}>
        {detail.id} <Tag>Level {detail.currentLevel}</Tag>
      </Typography.Title>

      <Descriptions size="small" column={3} style={{ marginBottom: 12 }}>
        <Descriptions.Item label="Loan ID">{detail.loanId}</Descriptions.Item>
        <Descriptions.Item label="Customer">{detail.loan.customerName}</Descriptions.Item>
        <Descriptions.Item label="Total outstanding">{money(detail.totalOutstanding)}</Descriptions.Item>
        <Descriptions.Item label="Total waiver">{money(detail.totalWaiver)}</Descriptions.Item>
        <Descriptions.Item label="Final settlement">{money(detail.finalSettlementAmount)}</Descriptions.Item>
        <Descriptions.Item label="Collateral vs outstanding">
          {money(totalCollateral)} / {money(detail.totalOutstanding)}
        </Descriptions.Item>
      </Descriptions>

      <Table
        size="small"
        pagination={false}
        dataSource={detail.components}
        rowKey="id"
        style={{ marginBottom: 12 }}
        columns={[
          { title: 'Component', dataIndex: 'component' },
          { title: 'Outstanding', dataIndex: 'outstanding', render: money },
          { title: 'Waiver', dataIndex: 'waiverAmount', render: money },
          { title: 'Waiver %', dataIndex: 'waiverPct', render: (v) => `${v}%` },
        ]}
      />

      <Typography.Text strong>Documents: </Typography.Text>
      <Typography.Text type={detail.documents.length ? undefined : 'secondary'}>
        {detail.documents.length ? detail.documents.map((d) => d.fileName).join(', ') : 'None attached'}
      </Typography.Text>

      <div style={{ margin: '12px 0' }}>
        <ApprovalTimeline approvalSteps={detail.approvalSteps} />
      </div>

      <Space>
        <Button type="primary" loading={busy} onClick={() => onDecide(caseId, 'approve')}>
          Approve
        </Button>
        <Button onClick={() => openCommentModal('send-back')}>Send back</Button>
        <Button danger onClick={() => openCommentModal('reject')}>
          Reject
        </Button>
      </Space>

      <Modal
        title={commentModal === 'reject' ? 'Reject this case' : 'Send this case back for rework'}
        open={Boolean(commentModal)}
        onCancel={() => setCommentModal(null)}
        onOk={confirmComment}
        okButtonProps={{ disabled: !comment.trim(), danger: commentModal === 'reject' }}
        okText={commentModal === 'reject' ? 'Reject' : 'Send back'}
      >
        <Input.TextArea
          rows={3}
          placeholder="Comment (required)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </Modal>
    </Card>
  );
}

export default function ApprovalPanel() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['approvals', 'pending'],
    queryFn: async () => (await api.get('/approvals/pending')).data.cases,
  });

  const decide = useMutation({
    mutationFn: async ({ caseId, action, comment }) =>
      (await api.post(`/cases/${caseId}/${action}`, comment ? { comment } : {})).data.case,
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['approvals', 'pending'] });
      await queryClient.invalidateQueries({ queryKey: ['cases'] });
    },
    onError: (err) => setActionError(apiError(err).message),
  });

  const handleDecide = (caseId, action, comment) => {
    decide.mutate({ caseId, action, comment });
  };

  return (
    <div>
      <Typography.Title level={3}>Approval panel</Typography.Title>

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
      {error && <Alert type="error" showIcon message={apiError(error).message} style={{ marginBottom: 12 }} />}

      {!isLoading && !error && (!data || data.length === 0) && (
        <Empty description="No settlements waiting for your approval" />
      )}

      {data?.map((caseRow) => (
        <CaseCard
          key={caseRow.id}
          caseId={caseRow.id}
          busy={decide.isPending && decide.variables?.caseId === caseRow.id}
          onDecide={handleDecide}
        />
      ))}
    </div>
  );
}
