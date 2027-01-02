import { useState } from 'react';
import { Alert, Button, Checkbox, Drawer, Form, Input, Radio, Select, Space } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { ApiError, errorText } from '../../../shared/http/client';
import { createQuestion, isQuestionStateConflict, reviseQuestion } from '../api';
import { difficulties, draftFromDetail, initialAnswer, isChoice, type Detail, type Draft, type Option, type TypeCode, type TypeName } from '../model';

const required = { required: true, message: '请填写此项' };
const requiredText = { ...required, whitespace: true };
const editorFields = ['typeCode', 'difficulty', 'stem', 'options', 'answer', 'explanation'] as const satisfies readonly (keyof Draft)[];

function ChoiceFields({ single }: { single: boolean }) {
  const form = Form.useFormInstance();
  const options: Option[] = Form.useWatch('options', form) ?? [];
  const choices = options.map(({ id }) => ({ label: id, value: id }));

  return <>
    <Form.List name="options">
      {(fields, { add, remove }) => <>
        {fields.map(({ key, name }) => (
          <div className="question-option" key={key}>
            <Form.Item label={`选项 ${options[name]?.id ?? ''}`} name={[name, 'text']} rules={[requiredText]}>
              <Input maxLength={500}/>
            </Form.Item>
            <Button disabled={fields.length <= 2} onClick={() => {
              remove(name);
              form.setFieldValue('answer', undefined);
            }}>移除</Button>
          </div>
        ))}
        <Button disabled={fields.length >= 26} onClick={() => {
          const id = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').find(letter => !options.some(o => o.id === letter));
          if (id) add({ id, text: '' });
        }}>添加选项</Button>
      </>}
    </Form.List>
    <Form.Item label="正确答案" name="answer" rules={[{ required: true, message: '请选择正确答案' }]}>
      {single ? <Radio.Group options={choices}/> : <Checkbox.Group options={choices}/>}
    </Form.Item>
  </>;
}

interface EditorProps {
  types: TypeName[];
  courseId: string;
  close: () => void;
  saved: () => void;
}

type Props = EditorProps & (
  | { initialType: TypeCode; current?: never; reload?: never }
  | { initialType?: never; current: Detail; reload: () => Promise<void> }
);

export default function QuestionEditor({ types, courseId, initialType, current, reload, close, saved }: Props) {
  const [form] = Form.useForm<Draft>();
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<unknown>();
  const startingType = current?.typeCode ?? initialType ?? 'SINGLE_CHOICE';
  const type = Form.useWatch('typeCode', form) ?? startingType;
  const save = useMutation({
    mutationFn: (draft: Draft) => current ? reviseQuestion(courseId, current, draft) : createQuestion(courseId, draft),
    onSuccess: saved,
    onError: error => {
      if (error instanceof ApiError && error.fieldErrors) {
        const errors = error.fieldErrors;
        const fields = editorFields.flatMap(name => errors[name] ? [{ name, errors: [errors[name]] }] : []);
        form.setFields(fields);
        if (fields.length) form.scrollToField(fields[0].name);
      }
    },
  });
  const stale = isQuestionStateConflict(save.error);
  const busy = save.isPending || reloading;

  const loadLatest = async () => {
    if (!reload) return;
    setReloading(true);
    setReloadError(undefined);
    try {
      await reload();
    } catch (error) {
      setReloadError(error);
    } finally {
      setReloading(false);
    }
  };

  return <Drawer open title={current ? '编辑试题' : '新建试题'} width="min(600px, 100%)" onClose={close} closable={!busy}
    maskClosable={!busy} keyboard={!busy}>
    {current && <p className="muted question-revision-note">
      当前为第 {current.version} 版。保存会创建新版本，已发布的试卷继续使用原试题。
    </p>}
    <Form form={form} layout="vertical" disabled={busy} scrollToFirstError
      initialValues={current ? draftFromDetail(current) : { typeCode: startingType, difficulty: 'MEDIUM', ...initialAnswer(startingType) }}
      onFinish={draft => { if (!stale && !busy) save.mutate(draft); }}>
      <div className="two-columns">
        <Form.Item label="题型" name="typeCode" rules={[required]}>
          <Select disabled={!!current} options={types.map(t => ({ value: t.typeCode, label: t.displayName }))}
            onChange={(code: TypeCode) => form.setFieldsValue({ options: undefined, answer: undefined, ...initialAnswer(code) })}/>
        </Form.Item>
        <Form.Item label="难度" name="difficulty" rules={[required]}>
          <Select options={Object.entries(difficulties).map(([value, label]) => ({ value, label }))}/>
        </Form.Item>
      </div>
      <Form.Item label="题干" name="stem" rules={[requiredText]}>
        <Input.TextArea rows={4} maxLength={4000} showCount/>
      </Form.Item>
      {isChoice(type) && <ChoiceFields single={type === 'SINGLE_CHOICE'}/>}
      {type === 'TRUE_FALSE' && <Form.Item label="正确答案" name="answer" rules={[required]}>
        <Radio.Group options={[{ label: '正确', value: true }, { label: '错误', value: false }]}/>
      </Form.Item>}
      {type === 'SHORT_ANSWER' && <Form.Item label="参考答案" name="answer" rules={[requiredText]}>
        <Input.TextArea rows={4} maxLength={4000}/>
      </Form.Item>}
      <Form.Item label="解析（选填）" name="explanation">
        <Input.TextArea rows={3} maxLength={4000}/>
      </Form.Item>
      {save.isError && <Alert className="question-editor-feedback" type={stale ? 'warning' : 'error'} showIcon message={errorText(save.error)}
        description={stale ? '试题版本或状态已变更。请保留需要的内容，读取最新版本会替换当前表单。'
          : save.error instanceof ApiError && save.error.status < 500 ? undefined : '请先核对题库是否已保存，再决定是否重试。'}/>}
      {reloadError !== undefined && <Alert className="question-editor-feedback" type="error" showIcon message={errorText(reloadError)}/>}
      <Space wrap>
        <Button type="primary" htmlType="submit" loading={save.isPending} disabled={stale || reloading}>
          {current ? '保存新版本' : '保存试题'}
        </Button>
        {stale && reload && <Button onClick={() => void loadLatest()} loading={reloading}>读取最新版本</Button>}
        <Button disabled={busy} onClick={close}>取消</Button>
      </Space>
    </Form>
  </Drawer>;
}
