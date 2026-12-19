import { useState } from 'react';
import { Alert, Button, Card, Form, Input, Select, Space, Typography } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, apiError } from '../api/client.js';

const DESIGNATIONS = ['ACM', 'ZCM', 'NCM', 'ED', 'CEO'];

export default function UserCreate() {
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const role = Form.useWatch('role', form);

  const { data: managers } = useQuery({
    queryKey: ['users', 'managers'],
    queryFn: async () =>
      (await api.get('/users', { params: { status: 'active', pageSize: 100 } })).data.items,
  });

  const onFinish = async (values) => {
    setSubmitting(true);
    setFormError(null);
    try {
      await api.post('/users', {
        ...values,
        designation: values.role === 'checker' ? values.designation : null,
        reportingManagerId: values.reportingManagerId ?? null,
      });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      navigate('/users');
    } catch (err) {
      const { message, details } = apiError(err);
      // Show server messages next to the field they belong to.
      const fields = details
        .filter((d) => d.path)
        .map((d) => ({ name: d.path, errors: [d.message] }));
      if (fields.length) form.setFields(fields);
      else setFormError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 640 }}>
      <Button type="link" style={{ padding: 0 }} onClick={() => navigate('/users')}>
        ← All users
      </Button>
      <Typography.Title level={3}>Create user</Typography.Title>
      {formError && (
        <Alert type="error" showIcon message={formError} style={{ marginBottom: 16 }} />
      )}
      <Form form={form} layout="vertical" onFinish={onFinish} scrollToFirstError>
        <Card title="Personal details" style={{ marginBottom: 16 }}>
          <Space style={{ display: 'flex' }} align="start">
            <Form.Item
              name="firstName"
              label="First name"
              rules={[{ required: true, whitespace: true }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="lastName"
              label="Last name"
              rules={[{ required: true, whitespace: true }]}
            >
              <Input />
            </Form.Item>
          </Space>
          <Form.Item
            name="employeeId"
            label="Employee ID"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="mobile"
            label="Mobile number"
            rules={[
              { required: true, pattern: /^\d{10}$/, message: 'Enter a 10-digit mobile number' },
            ]}
          >
            <Input addonBefore="+91" maxLength={10} />
          </Form.Item>
        </Card>

        <Card title="Login credentials" style={{ marginBottom: 16 }}>
          <Form.Item
            name="email"
            label="Email ID"
            extra="Used to sign in to the platform"
            rules={[{ required: true, type: 'email', message: 'Enter a valid email' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item
            name="password"
            label="Password"
            extra="At least 8 characters, with a letter and a number"
            rules={[
              { required: true, message: 'Enter a password' },
              {
                pattern: /^(?=.*[A-Za-z])(?=.*\d).{8,}$/,
                message: 'At least 8 characters, with a letter and a number',
              },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Card>

        <Card title="Role & hierarchy" style={{ marginBottom: 16 }}>
          <Form.Item
            name="role"
            label="Role"
            rules={[{ required: true, message: 'Choose a role' }]}
          >
            <Select
              placeholder="Select role"
              options={[
                { value: 'maker', label: 'Settlement maker' },
                { value: 'checker', label: 'Settlement checker' },
                { value: 'admin', label: 'Admin' },
              ]}
              onChange={() => form.setFieldValue('designation', undefined)}
            />
          </Form.Item>
          {role === 'checker' && (
            <Form.Item
              name="designation"
              label="Designation"
              rules={[{ required: true, message: 'Designation is required for checkers' }]}
            >
              <Select
                placeholder="Select designation"
                options={DESIGNATIONS.map((d) => ({ value: d, label: d }))}
              />
            </Form.Item>
          )}
          <Form.Item
            name="reportingManagerId"
            label="Reporting manager"
            extra="Only active users are listed"
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Select manager"
              options={(managers ?? []).map((m) => ({
                value: m.id,
                label: `${m.name} (${m.employeeId})`,
              }))}
            />
          </Form.Item>
        </Card>

        <Space>
          <Button type="primary" htmlType="submit" loading={submitting}>
            Create user
          </Button>
          <Button onClick={() => navigate('/users')}>Cancel</Button>
        </Space>
      </Form>
    </div>
  );
}
