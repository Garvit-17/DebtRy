import { useState } from 'react';
import { Alert, Button, Input, Table, Tabs, Tag, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatMoney } from '../lib/format.js';

const STATUSES = [
  'Pending',
  'Rework',
  'Approved',
  'Consent',
  'Accepted',
  'Rejected',
  'CustRejected',
  'InLedger',
  'Closed',
];

const money = formatMoney;

export default function CaseList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ['cases', { status, search, page }],
    queryFn: async () =>
      (
        await api.get('/cases', {
          params: {
            status: status === 'all' ? undefined : status,
            search: search || undefined,
            page,
            pageSize: 20,
          },
        })
      ).data,
  });

  const columns = [
    { title: 'Case ID', dataIndex: 'id' },
    { title: 'Loan ID', dataIndex: 'loanId' },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (v) => <Tag color={v === 'Pending' ? 'gold' : v === 'Approved' ? 'green' : undefined}>{v}</Tag>,
    },
    { title: 'Level', dataIndex: 'currentLevel' },
    { title: 'Total waiver', dataIndex: 'totalWaiver', render: money },
    { title: 'Final settlement', dataIndex: 'finalSettlementAmount', render: money },
    { title: 'Created', dataIndex: 'createdAt', render: (d) => new Date(d).toLocaleString() },
  ];

  return (
    <div>
      <Typography.Title level={3}>Case management</Typography.Title>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Input.Search
          allowClear
          placeholder="Search case ID, loan ID or customer name"
          style={{ width: 320 }}
          onSearch={(v) => {
            setPage(1);
            setSearch(v);
          }}
        />
        {user.role === 'maker' && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/cases/new')}>
            Create settlement offer
          </Button>
        )}
      </div>

      <Tabs
        activeKey={status}
        onChange={(key) => {
          setPage(1);
          setStatus(key);
        }}
        items={[{ key: 'all', label: 'All' }, ...STATUSES.map((s) => ({ key: s, label: s }))]}
      />

      {error && (
        <Alert type="error" showIcon message={apiError(error).message} style={{ marginBottom: 12 }} />
      )}

      <Table
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items}
        onRow={(record) => ({ onClick: () => navigate(`/cases/${record.id}`) })}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total,
          onChange: setPage,
          showSizeChanger: false,
        }}
        locale={{ emptyText: 'No settlement cases yet' }}
      />
    </div>
  );
}
