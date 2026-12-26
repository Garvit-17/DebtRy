import { useState } from 'react';
import { Alert, Input, Table, Tabs, Tag, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '../api/client.js';
import { formatMoney as money } from '../lib/format.js';

const STATUSES = ['Not started', 'Partly paid', 'Overdue', 'Fully paid'];

const STATUS_COLOR = {
  Overdue: 'red',
  'Fully paid': 'green',
  'Partly paid': 'gold',
};

export default function LedgerList() {
  const navigate = useNavigate();
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ['ledger', { status, search, page }],
    queryFn: async () =>
      (
        await api.get('/ledger', {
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
    { title: 'Ledger ID', dataIndex: 'id' },
    { title: 'Loan ID', dataIndex: 'loanId' },
    { title: 'Customer', dataIndex: ['loan', 'customerName'] },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (v) => <Tag color={STATUS_COLOR[v]}>{v}</Tag>,
    },
    { title: 'Settlement amount', dataIndex: 'settlementAmount', render: money },
    { title: 'Created', dataIndex: 'createdAt', render: (d) => new Date(d).toLocaleString() },
  ];

  return (
    <div>
      <Typography.Title level={3}>Settlement ledger</Typography.Title>
      <div style={{ marginBottom: 12 }}>
        <Input.Search
          allowClear
          placeholder="Search ledger ID, loan ID or customer name"
          style={{ width: 320 }}
          onSearch={(v) => {
            setPage(1);
            setSearch(v);
          }}
        />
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
        onRow={(record) => ({ onClick: () => navigate(`/ledger/${record.id}`) })}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total,
          onChange: setPage,
          showSizeChanger: false,
        }}
        locale={{ emptyText: 'No settlement ledger entries yet' }}
      />
    </div>
  );
}
