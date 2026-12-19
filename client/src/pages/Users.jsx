import { useState } from 'react';
import { Alert, Button, Input, Popconfirm, Select, Space, Table, Tag, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function Users() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: me } = useAuth();
  const [filters, setFilters] = useState({ role: undefined, status: undefined, search: '' });
  const [page, setPage] = useState(1);

  const params = { ...filters, page, pageSize: 20 };
  Object.keys(params).forEach(
    (k) => (params[k] === undefined || params[k] === '') && delete params[k],
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ['users', params],
    queryFn: async () => (await api.get('/users', { params })).data,
  });

  // Names for the "reporting manager" column.
  const { data: everyone } = useQuery({
    queryKey: ['users', 'names'],
    queryFn: async () => (await api.get('/users', { params: { pageSize: 100 } })).data.items,
  });
  const nameOf = (id) => everyone?.find((u) => u.id === id)?.name ?? '—';

  const toggle = useMutation({
    mutationFn: ({ id, isActive }) => api.put(`/users/${id}`, { isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const columns = [
    { title: 'Name', dataIndex: 'name' },
    { title: 'Employee ID', dataIndex: 'employeeId' },
    { title: 'Role', dataIndex: 'role', render: (r) => <Tag>{r}</Tag> },
    { title: 'Designation', dataIndex: 'designation', render: (d) => d ?? '—' },
    {
      title: 'Reporting manager',
      dataIndex: 'reportingManagerId',
      render: (id) => (id ? nameOf(id) : '—'),
    },
    {
      title: 'Status',
      dataIndex: 'isActive',
      render: (a) => <Tag color={a ? 'green' : 'default'}>{a ? 'Active' : 'Inactive'}</Tag>,
    },
    {
      title: 'Action',
      render: (_, u) =>
        u.id === me.id ? null : (
          <Popconfirm
            title={u.isActive ? 'Deactivate this user?' : 'Reactivate this user?'}
            onConfirm={() => toggle.mutate({ id: u.id, isActive: !u.isActive })}
          >
            <Button size="small" type="link" danger={u.isActive}>
              {u.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </Popconfirm>
        ),
    },
  ];

  return (
    <div>
      <Space style={{ width: '100%', justifyContent: 'space-between' }}>
        <div>
          <Typography.Title level={3} style={{ marginBottom: 0 }}>
            Users
          </Typography.Title>
          <Typography.Text type="secondary">
            Everyone who can sign in to the platform.
          </Typography.Text>
        </div>
        <Button type="primary" onClick={() => navigate('/users/new')}>
          + Create user
        </Button>
      </Space>

      <Space style={{ margin: '16px 0' }} wrap>
        <Select
          allowClear
          placeholder="All roles"
          style={{ width: 160 }}
          value={filters.role}
          onChange={(role) => (setPage(1), setFilters((f) => ({ ...f, role })))}
          options={['maker', 'checker', 'admin'].map((r) => ({ value: r, label: r }))}
        />
        <Select
          allowClear
          placeholder="All statuses"
          style={{ width: 160 }}
          value={filters.status}
          onChange={(status) => (setPage(1), setFilters((f) => ({ ...f, status })))}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
        />
        <Input.Search
          allowClear
          placeholder="Search name, employee ID, email"
          style={{ width: 280 }}
          onSearch={(search) => (setPage(1), setFilters((f) => ({ ...f, search })))}
        />
      </Space>

      {error && (
        <Alert
          type="error"
          showIcon
          message={apiError(error).message}
          style={{ marginBottom: 12 }}
        />
      )}
      {toggle.error && (
        <Alert
          type="error"
          showIcon
          message={apiError(toggle.error).message}
          style={{ marginBottom: 12 }}
        />
      )}
      <Table
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total,
          onChange: setPage,
          showSizeChanger: false,
        }}
        locale={{ emptyText: 'No users match these filters' }}
      />
    </div>
  );
}
