import { useState } from 'react';
import {
  Alert,
  Button,
  Space,
  Steps,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { InboxOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { Upload as AntUpload } from 'antd';
import { api, apiError, downloadFile } from '../api/client.js';

const RESULT_COLOR = { New: 'blue', Updated: 'gold', Error: 'red' };

const TYPE_CONFIG = {
  loan: {
    title: 'Upload settlement eligible cases',
    description:
      'Download the template, fill one row per loan, then upload it below. Columns marked ' +
      'required must be filled. Amounts are in ₹; dates are DD-MM-YYYY.',
    templateName: 'loan_template.xlsx',
  },
  collateral: {
    title: 'Upload collateral data',
    description:
      'Download the template, fill one row per collateral (a loan can have more than one), then ' +
      'upload it below. Loan ids must already exist. Re-uploading for a loan replaces its ' +
      'previous collateral rows. Amounts are in ₹; dates are DD-MM-YYYY.',
    templateName: 'collateral_template.xlsx',
  },
  additional: {
    title: 'Upload additional data',
    description:
      'Download the template, fill one row per loan, then upload it below. Loan ids must ' +
      'already exist. Re-uploading updates existing rows. Dates are DD-MM-YYYY.',
    templateName: 'additional_template.xlsx',
  },
};

export default function DataUpload() {
  const { type } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [uploadId, setUploadId] = useState(null);
  const [fileList, setFileList] = useState([]);
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);

  const config = TYPE_CONFIG[type];

  const review = useMutation({
    mutationFn: async (file) => {
      const form = new FormData();
      form.append('file', file);
      return (await api.post(`/uploads/${type}`, form)).data.upload;
    },
    onSuccess: (upload) => setUploadId(upload.id),
  });

  const importMutation = useMutation({
    mutationFn: async () => (await api.post(`/uploads/${uploadId}/import`)).data.upload,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['uploads'] });
      navigate('/data');
    },
  });

  const { data: upload } = useQuery({
    queryKey: ['uploads', uploadId],
    queryFn: async () => (await api.get(`/uploads/${uploadId}`)).data.upload,
    enabled: Boolean(uploadId),
  });

  const { data: rows, isLoading: rowsLoading } = useQuery({
    queryKey: ['uploads', uploadId, 'rows', tab, page],
    queryFn: async () =>
      (
        await api.get(`/uploads/${uploadId}/rows`, {
          params: { page, pageSize: 20, ...(tab === 'errors' ? { result: 'Error' } : {}) },
        })
      ).data,
    enabled: Boolean(uploadId),
  });

  if (!config) {
    return <Alert type="error" showIcon message={`Unknown upload type: ${type}`} />;
  }

  const step = uploadId ? (upload?.status === 'Imported' ? 2 : 1) : 0;

  const reset = () => {
    setUploadId(null);
    setFileList([]);
    setTab('all');
    setPage(1);
    review.reset();
  };

  const columns = [
    { title: 'Row', dataIndex: 'rowNo' },
    { title: 'Result', dataIndex: 'result', render: (r) => <Tag color={RESULT_COLOR[r]}>{r}</Tag> },
    { title: 'Loan ID', dataIndex: 'loanId' },
    { title: 'Issue', dataIndex: 'issue', render: (v) => v ?? '—' },
  ];

  return (
    <div>
      <Button type="link" style={{ padding: 0 }} onClick={() => navigate('/data')}>
        ← Data management
      </Button>
      <Typography.Title level={3}>{config.title}</Typography.Title>

      <Steps
        current={step}
        style={{ marginBottom: 24 }}
        items={[
          { title: 'Download template' },
          { title: 'Upload file' },
          { title: 'Review and import' },
        ]}
      />

      {step === 0 && (
        <Space direction="vertical" size="large">
          <Typography.Paragraph>{config.description}</Typography.Paragraph>
          <Button onClick={() => downloadFile(`/uploads/template/${type}`, config.templateName)}>
            Download template (.xlsx)
          </Button>
          <AntUpload.Dragger
            accept=".xlsx,.csv"
            maxCount={1}
            fileList={fileList}
            beforeUpload={(file) => {
              setFileList([file]);
              review.mutate(file);
              return false;
            }}
            onRemove={() => setFileList([])}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p>Choose a file or drop it here</p>
            <p style={{ color: 'rgba(0,0,0,0.45)' }}>.xlsx or .csv · up to 10,000 rows</p>
          </AntUpload.Dragger>
          {review.isPending && <Typography.Text type="secondary">Reviewing file…</Typography.Text>}
          {review.isError && (
            <Alert type="error" showIcon message={apiError(review.error).message} />
          )}
        </Space>
      )}

      {step === 1 && upload && (
        <Space direction="vertical" size="large" style={{ width: '100%' }}>
          <Space size="large" wrap>
            <Typography.Text>
              <b>{upload.totalRows}</b> rows
            </Typography.Text>
            <Tag color="blue">{upload.newRows} New</Tag>
            <Tag color="gold">{upload.updatedRows} Updated</Tag>
            <Tag color="red">{upload.failedRows} Error</Tag>
          </Space>

          <Tabs
            activeKey={tab}
            onChange={(k) => {
              setTab(k);
              setPage(1);
            }}
            items={[
              { key: 'all', label: 'All rows' },
              { key: 'errors', label: `Errors only (${upload.failedRows})` },
            ]}
          />

          {upload.failedRows > 0 && (
            <Button
              onClick={() => downloadFile(`/uploads/${upload.id}/errors.csv`, 'upload_errors.csv')}
            >
              Download error report (.csv)
            </Button>
          )}

          <Table
            rowKey="id"
            size="small"
            loading={rowsLoading}
            columns={columns}
            dataSource={rows?.items}
            pagination={{
              current: page,
              pageSize: 20,
              total: rows?.total,
              onChange: setPage,
              showSizeChanger: false,
            }}
          />

          {importMutation.isError && (
            <Alert type="error" showIcon message={apiError(importMutation.error).message} />
          )}

          <Space>
            <Button
              type="primary"
              onClick={() => importMutation.mutate()}
              loading={importMutation.isPending}
            >
              Import
            </Button>
            <Button onClick={reset}>Choose another file</Button>
          </Space>
        </Space>
      )}
    </div>
  );
}
