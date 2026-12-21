import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Divider,
  Empty,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiError } from '../api/client.js';

const COMPONENTS = ['principal', 'interest', 'charges', 'total'];
const FIELDS = [
  'principal_waiver',
  'principal_waiver_pct',
  'interest_waiver',
  'interest_waiver_pct',
  'charges_waiver',
  'charges_waiver_pct',
  'total_waiver',
  'total_waiver_pct',
  'current_dpd',
  'is_npa',
];
const OPS = ['<', '<=', '>', '>=', '==', '!='];
const DESIGNATIONS = ['ACM', 'ZCM', 'NCM', 'ED', 'CEO'];

let nextId = 1;
const uid = () => nextId++;

const newCondition = () => ({ id: uid(), field: FIELDS[0], op: '<=', value: 0 });
const newLevel = () => ({ id: uid(), level: 1, designations: [], type: 'AND' });
const newRule = () => ({
  id: uid(),
  name: '',
  component: COMPONENTS[0],
  whenType: 'all',
  conditions: [newCondition()],
  then: [newLevel()],
  else: [],
});

function ConditionRow({ condition, onChange, onRemove }) {
  const isBool = condition.field === 'is_npa';
  return (
    <Space>
      <Select
        style={{ width: 200 }}
        value={condition.field}
        options={FIELDS.map((f) => ({ value: f, label: f }))}
        onChange={(field) => onChange({ ...condition, field, value: field === 'is_npa' ? true : 0 })}
      />
      <Select
        style={{ width: 80 }}
        value={condition.op}
        options={OPS.map((o) => ({ value: o, label: o }))}
        onChange={(op) => onChange({ ...condition, op })}
      />
      {isBool ? (
        <Select
          style={{ width: 100 }}
          value={condition.value}
          options={[
            { value: true, label: 'true' },
            { value: false, label: 'false' },
          ]}
          onChange={(value) => onChange({ ...condition, value })}
        />
      ) : (
        <InputNumber
          style={{ width: 120 }}
          value={condition.value}
          onChange={(value) => onChange({ ...condition, value: value ?? 0 })}
        />
      )}
      <Button icon={<DeleteOutlined />} onClick={onRemove} />
    </Space>
  );
}

function LevelEditor({ levels, onChange }) {
  const update = (id, patch) =>
    onChange(levels.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const remove = (id) => onChange(levels.filter((l) => l.id !== id));
  const add = () => onChange([...levels, { ...newLevel(), level: levels.length + 1 }]);

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      {levels.map((level) => (
        <Space key={level.id} wrap>
          <Typography.Text>Level</Typography.Text>
          <InputNumber
            style={{ width: 70 }}
            min={1}
            value={level.level}
            onChange={(v) => update(level.id, { level: v ?? 1 })}
          />
          <Select
            mode="multiple"
            style={{ width: 240 }}
            placeholder="Designations"
            value={level.designations}
            options={DESIGNATIONS.map((d) => ({ value: d, label: d }))}
            onChange={(designations) => update(level.id, { designations })}
          />
          <Radio.Group
            value={level.type}
            onChange={(e) => update(level.id, { type: e.target.value })}
            optionType="button"
            options={[
              { value: 'AND', label: 'AND' },
              { value: 'OR', label: 'OR' },
            ]}
          />
          <Button icon={<DeleteOutlined />} onClick={() => remove(level.id)} />
        </Space>
      ))}
      <Button size="small" icon={<PlusOutlined />} onClick={add}>
        Add level
      </Button>
    </Space>
  );
}

function RuleCard({ rule, onChange, onRemove }) {
  const update = (patch) => onChange({ ...rule, ...patch });

  return (
    <Card
      size="small"
      style={{ marginBottom: 16 }}
      title={
        <Input
          placeholder="Rule name"
          value={rule.name}
          onChange={(e) => update({ name: e.target.value })}
          style={{ maxWidth: 320 }}
        />
      }
      extra={<Button icon={<DeleteOutlined />} onClick={onRemove} danger />}
    >
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <Space>
          <Typography.Text>Component</Typography.Text>
          <Select
            style={{ width: 160 }}
            value={rule.component}
            options={COMPONENTS.map((c) => ({ value: c, label: c }))}
            onChange={(component) => update({ component })}
          />
        </Space>

        <div>
          <Space style={{ marginBottom: 8 }}>
            <Typography.Text strong>When</Typography.Text>
            <Radio.Group
              value={rule.whenType}
              onChange={(e) => update({ whenType: e.target.value })}
              optionType="button"
              size="small"
              options={[
                { value: 'all', label: 'all' },
                { value: 'any', label: 'any' },
              ]}
            />
          </Space>
          <Space direction="vertical">
            {rule.conditions.map((c) => (
              <ConditionRow
                key={c.id}
                condition={c}
                onChange={(next) =>
                  update({ conditions: rule.conditions.map((x) => (x.id === c.id ? next : x)) })
                }
                onRemove={() =>
                  update({ conditions: rule.conditions.filter((x) => x.id !== c.id) })
                }
              />
            ))}
            <Button
              size="small"
              icon={<PlusOutlined />}
              onClick={() => update({ conditions: [...rule.conditions, newCondition()] })}
            >
              Add condition
            </Button>
          </Space>
        </div>

        <div>
          <Typography.Text strong>Then</Typography.Text>
          <LevelEditor levels={rule.then} onChange={(then) => update({ then })} />
        </div>

        <div>
          <Typography.Text strong>Else</Typography.Text>
          {rule.else.length === 0 && (
            <Typography.Paragraph type="secondary" style={{ margin: '4px 0' }}>
              No else levels (nothing happens when the condition is false)
            </Typography.Paragraph>
          )}
          <LevelEditor levels={rule.else} onChange={(elseLevels) => update({ else: elseLevels })} />
        </div>
      </Space>
    </Card>
  );
}

// rules_json <-> editor state. The editor keeps a `whenType` + flat `conditions`
// list instead of the wire shape's `{ all: [...] } | { any: [...] }`.
function toRulesJson(rules) {
  return {
    rules: rules.map((r) => ({
      name: r.name,
      component: r.component,
      when: { [r.whenType]: r.conditions.map(({ field, op, value }) => ({ field, op, value })) },
      then: r.then.map(({ level, designations, type }) => ({ level, designations, type })),
      else: r.else.map(({ level, designations, type }) => ({ level, designations, type })),
    })),
  };
}

function fromRulesJson(rulesJson) {
  return (rulesJson?.rules ?? []).map((r) => {
    const whenType = r.when?.all ? 'all' : 'any';
    const conditions = (r.when?.[whenType] ?? []).map((c) => ({ id: uid(), ...c }));
    const toLevels = (levels) => (levels ?? []).map((l) => ({ id: uid(), ...l }));
    return {
      id: uid(),
      name: r.name,
      component: r.component,
      whenType,
      conditions: conditions.length ? conditions : [newCondition()],
      then: toLevels(r.then),
      else: toLevels(r.else),
    };
  });
}

const DEFAULT_SAMPLE = {
  principal_outstanding: 100000,
  interest_due: 50000,
  fees_due: 10000,
  principal_waiver: 0,
  interest_waiver: 0,
  charges_waiver: 0,
  current_dpd: 0,
  is_npa: false,
};

export default function PolicySetup() {
  const queryClient = useQueryClient();
  const [rules, setRules] = useState([]);
  const [sourceText, setSourceText] = useState('');
  const [saveMessage, setSaveMessage] = useState(null);
  const [sample, setSample] = useState(DEFAULT_SAMPLE);
  const [previewResult, setPreviewResult] = useState(null);

  const { data: active } = useQuery({
    queryKey: ['policy', 'active'],
    queryFn: async () => {
      try {
        return (await api.get('/policy')).data.policy;
      } catch (err) {
        if (err.response?.status === 404) return null;
        throw err;
      }
    },
  });

  const { data: versions } = useQuery({
    queryKey: ['policy', 'versions'],
    queryFn: async () => (await api.get('/policy/versions')).data.items,
  });

  const loadSample = useMutation({
    mutationFn: async () => (await api.get('/policy/sample')).data.rules_json,
    onSuccess: (rulesJson) => setRules(fromRulesJson(rulesJson)),
  });

  const save = useMutation({
    mutationFn: async () => {
      const rules_json = toRulesJson(rules);
      return (await api.put('/policy', { rules_json, source_text: sourceText })).data.policy;
    },
    onSuccess: async (policy) => {
      setSaveMessage(`Saved as version ${policy.version}`);
      await queryClient.invalidateQueries({ queryKey: ['policy'] });
    },
  });

  const preview = useMutation({
    mutationFn: async () => {
      const rules_json = toRulesJson(rules);
      return (await api.post('/policy/preview', { rules_json, sample })).data;
    },
    onSuccess: (result) => setPreviewResult(result),
  });

  const loadActiveIntoEditor = () => {
    if (active) {
      setRules(fromRulesJson(active.rulesJson));
      setSourceText(active.sourceText ?? '');
    }
  };

  return (
    <div>
      <Typography.Title level={3}>Policy setup</Typography.Title>
      <Typography.Paragraph type="secondary">
        Define the rules that decide who must approve a settlement. Each save creates a new
        version; the engine always runs on the active version.
      </Typography.Paragraph>

      <Space style={{ marginBottom: 16 }} wrap>
        <Button onClick={() => loadSample.mutate()} loading={loadSample.isPending}>
          Load sample policy
        </Button>
        <Button onClick={loadActiveIntoEditor} disabled={!active}>
          Load active policy into editor
        </Button>
        <Button onClick={() => setRules([...rules, newRule()])} icon={<PlusOutlined />}>
          Add rule
        </Button>
      </Space>

      {rules.length === 0 ? (
        <Empty description="No rules yet" style={{ margin: '24px 0' }} />
      ) : (
        rules.map((rule) => (
          <RuleCard
            key={rule.id}
            rule={rule}
            onChange={(next) => setRules(rules.map((r) => (r.id === rule.id ? next : r)))}
            onRemove={() => setRules(rules.filter((r) => r.id !== rule.id))}
          />
        ))
      )}

      <Card title="Policy notes" size="small" style={{ marginBottom: 16 }}>
        <Input.TextArea
          rows={3}
          placeholder="Plain-English notes about this policy (not used by the engine)"
          value={sourceText}
          onChange={(e) => setSourceText(e.target.value)}
        />
      </Card>

      {saveMessage && (
        <Alert type="success" showIcon message={saveMessage} style={{ marginBottom: 16 }} />
      )}
      {save.isError && (
        <Alert
          type="error"
          showIcon
          message={apiError(save.error).message}
          description={apiError(save.error).details.map((d) => (
            <div key={d.path}>
              {d.path}: {d.message}
            </div>
          ))}
          style={{ marginBottom: 16 }}
        />
      )}
      <Button type="primary" onClick={() => save.mutate()} loading={save.isPending}>
        Save policy
      </Button>

      <Divider />

      <Typography.Title level={4}>Version history</Typography.Title>
      <Table
        rowKey="id"
        size="small"
        dataSource={versions}
        pagination={false}
        locale={{ emptyText: 'No policy saved yet' }}
        columns={[
          { title: 'Version', dataIndex: 'version' },
          {
            title: 'Active',
            dataIndex: 'isActive',
            render: (v) => (v ? <Tag color="green">Active</Tag> : null),
          },
          { title: 'Notes', dataIndex: 'sourceText', render: (v) => v ?? '—' },
          { title: 'Saved', dataIndex: 'createdAt', render: (d) => new Date(d).toLocaleString() },
        ]}
      />

      <Divider />

      <Typography.Title level={4}>Test your policy</Typography.Title>
      <Typography.Paragraph type="secondary">
        Runs the rules above against sample waiver amounts, without saving anything.
      </Typography.Paragraph>
      <Space direction="vertical" size="middle" style={{ width: '100%', maxWidth: 480 }}>
        <Space wrap>
          <InputNumber
            addonBefore="Principal outstanding"
            value={sample.principal_outstanding}
            onChange={(v) => setSample({ ...sample, principal_outstanding: v ?? 0 })}
          />
          <InputNumber
            addonBefore="Principal waiver"
            value={sample.principal_waiver}
            onChange={(v) => setSample({ ...sample, principal_waiver: v ?? 0 })}
          />
        </Space>
        <Space wrap>
          <InputNumber
            addonBefore="Interest due"
            value={sample.interest_due}
            onChange={(v) => setSample({ ...sample, interest_due: v ?? 0 })}
          />
          <InputNumber
            addonBefore="Interest waiver"
            value={sample.interest_waiver}
            onChange={(v) => setSample({ ...sample, interest_waiver: v ?? 0 })}
          />
        </Space>
        <Space wrap>
          <InputNumber
            addonBefore="Fees due"
            value={sample.fees_due}
            onChange={(v) => setSample({ ...sample, fees_due: v ?? 0 })}
          />
          <InputNumber
            addonBefore="Charges waiver"
            value={sample.charges_waiver}
            onChange={(v) => setSample({ ...sample, charges_waiver: v ?? 0 })}
          />
        </Space>
        <Space wrap>
          <InputNumber
            addonBefore="Current DPD"
            value={sample.current_dpd}
            onChange={(v) => setSample({ ...sample, current_dpd: v ?? 0 })}
          />
          <Checkbox
            checked={sample.is_npa}
            onChange={(e) => setSample({ ...sample, is_npa: e.target.checked })}
          >
            Is NPA
          </Checkbox>
        </Space>
        <Button onClick={() => preview.mutate()} loading={preview.isPending}>
          Run test
        </Button>
        {preview.isError && (
          <Alert type="error" showIcon message={apiError(preview.error).message} />
        )}
        {previewResult && (
          <div>
            {previewResult.levels.length === 0 ? (
              <Typography.Text type="secondary">
                No approval levels — this settlement has no waiver, or no rule applies.
              </Typography.Text>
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
      </Space>
    </div>
  );
}
