import { Alert, Button, Card, Space, Table, Tag, Typography } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '../api/client.js';

const STATUS_COLOR = { Reviewed: 'gold', Imported: 'green' };

export default function DataManagement() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({
    queryKey: ['uploads'],
    queryFn: async () => (await api.get('/uploads', { params: { pageSize: 20 } })).data,
  });

  const columns = [
    { title: 'Upload type', dataIndex: 'uploadType' },
    { title: 'File name', dataIndex: 'fileName' },
    { title: 'Uploaded on', dataIndex: 'createdAt', render: (d) => new Date(d).toLocaleString() },
    { title: 'Rows', dataIndex: 'totalRows' },
    { title: 'New', dataIndex: 'newRows' },
    { title: 'Updated', dataIndex: 'updatedRows' },
    { title: 'Failed', dataIndex: 'failedRows' },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (s) => <Tag color={STATUS_COLOR[s] ?? 'default'}>{s}</Tag>,
    },
  ];

  return (
    <div>
      <Typography.Title level={3}>Data management</Typography.Title>
      <Typography.Paragraph type="secondary">
        Bring data into the platform with Excel uploads.
      </Typography.Paragraph>

      <Space size="large" style={{ marginBottom: 24 }} wrap>
        <Card title="Settlement eligible cases" style={{ width: 340 }}>
          <Typography.Paragraph type="secondary">
            Loans, customer and outstanding amounts. They become available in Case management.
          </Typography.Paragraph>
          <Button type="primary" onClick={() => navigate('/data/loan/upload')}>
            Upload file
          </Button>
        </Card>
        <Card title="Collateral data" style={{ width: 340 }}>
          <Typography.Paragraph type="secondary">
            Collateral held against each loan. A loan&apos;s existing collateral is replaced by
            its latest upload.
          </Typography.Paragraph>
          <Button type="primary" onClick={() => navigate('/data/collateral/upload')}>
            Upload file
          </Button>
        </Card>
        <Card title="Additional data" style={{ width: 340 }}>
          <Typography.Paragraph type="secondary">
            Guarantor and contact details per loan, shown on the loan detail view.
          </Typography.Paragraph>
          <Button type="primary" onClick={() => navigate('/data/additional/upload')}>
            Upload file
          </Button>
        </Card>
      </Space>

      <Typography.Title level={4}>Upload history</Typography.Title>
      {error && (
        <Alert
          type="error"
          showIcon
          message={apiError(error).message}
          style={{ marginBottom: 12 }}
        />
      )}
      <Table
        rowKey="id"
        loading={isLoading}
        columns={columns}
        dataSource={data?.items}
        pagination={false}
        locale={{ emptyText: 'No uploads yet' }}
      />
    </div>
  );
}
