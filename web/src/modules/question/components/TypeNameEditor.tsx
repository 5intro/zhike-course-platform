import { Alert, Form, Input, Modal, Select } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { errorText } from '../../../shared/http/client';
import { renameType } from '../api';
import type { TypeName } from '../model';

interface Props {
  courseId: string;
  types: TypeName[];
  close: () => void;
  saved: () => void;
}

export default function TypeNameEditor({ courseId, types, close, saved }: Props) {
  const [form] = Form.useForm<TypeName>();
  const save = useMutation({
    mutationFn: (type: TypeName) => renameType(courseId, type),
    onSuccess: saved,
  });
  return <Modal open title="修改题型名称" onCancel={close} onOk={() => form.submit()}
    confirmLoading={save.isPending} closable={!save.isPending} maskClosable={!save.isPending} keyboard={!save.isPending}>
    <Form form={form} layout="vertical" disabled={save.isPending} onFinish={type => save.mutate(type)}>
      <Form.Item label="题型" name="typeCode" initialValue={types[0].typeCode}>
        <Select options={types.map(t => ({ label: t.displayName, value: t.typeCode }))}
          onChange={code => form.setFieldValue('displayName', types.find(t => t.typeCode === code)?.displayName)}/>
      </Form.Item>
      <Form.Item label="本课程显示名" name="displayName" initialValue={types[0].displayName}
        rules={[{ required: true, whitespace: true, message: '请填写题型名称' }]}>
        <Input maxLength={40}/>
      </Form.Item>
      {save.isError && <Alert type="error" showIcon message={errorText(save.error)}/>}
    </Form>
  </Modal>;
}
