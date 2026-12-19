import { Typography, Empty } from 'antd';

export default function Placeholder({ title }) {
  return (
    <div>
      <Typography.Title level={3}>{title}</Typography.Title>
      <Empty description="Coming soon" />
    </div>
  );
}
