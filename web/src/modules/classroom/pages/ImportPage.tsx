import { useRef, useState } from 'react';
import { PageHeader } from '../../../shared/ui/Page';
import { App, Alert, Button, Card, Popconfirm, Select, Space, Steps, Table, Tag, Upload } from 'antd';
import { DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';
import type { Course } from '../../course/public';
import type { Classroom } from '../public';
import { credentialsCsv, validateRosterFile } from '../model/credentials.mjs';

interface ImportRow { rowNo: number; studentNo: string; displayName: string; error: string; studentId?: string; createdAccount: boolean }
interface Preview { id: string; status: string; courseId: string; classId: string; rows: ImportRow[]; canConfirm: boolean }
interface Credential { studentNo: string; displayName: string; initialPassword: string }
interface ImportResult { id: string; total: number; createdAccounts: number; replayed: boolean; initialCredentials: Credential[] }
export default function ImportPage() {
  const { user } = useAuth(); const [params] = useSearchParams(); const { message } = App.useApp(); const cache = useQueryClient();
  const [courseId, setCourseId] = useState<string>(); const [classId, setClassId] = useState<string | undefined>(params.get('classId') ?? undefined);
  const [preview, setPreview] = useState<Preview>(); const [result, setResult] = useState<ImportResult>(); const key = useRef('');
  const courses = useQuery({ queryKey: ['courses-picker', user?.id], queryFn: ({ signal }) => api<PageResult<Course>>('/courses?pageSize=100', { signal }) });
  const classes = useQuery({ queryKey: ['course-classes', user?.id, courseId], enabled: !!courseId, queryFn: ({ signal }) => api<Classroom[]>(`/courses/${courseId}/classes`, { signal }) });
  const upload = useMutation({ mutationFn: (file: File) => { const form = new FormData(); form.set('file', file); form.set('courseId', courseId!); form.set('classId', classId!); return api<Preview>('/student-imports/preview', { method: 'POST', body: form }); }, onSuccess: value => { setPreview(value); setResult(undefined); key.current = crypto.randomUUID(); }, onError: e => message.error(errorText(e)) });
  const confirm = useMutation({ mutationFn: () => api<ImportResult>(`/student-imports/${preview!.id}/confirm`, { method: 'POST', headers: { 'Idempotency-Key': key.current } }), onSuccess: value => { setResult(value); for (const name of ['classes', 'class', 'members', 'course-classes']) cache.invalidateQueries({ queryKey: [name] }); message.success('学生名单已确认'); }, onError: e => message.error(errorText(e)) });
  const busy = upload.isPending || confirm.isPending;
  const downloadCredentials = () => {
    if (!result?.initialCredentials.length) return;
    const url = URL.createObjectURL(new Blob([credentialsCsv(result.initialCredentials)], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `initial-credentials-${result.id}.csv`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <>
    <PageHeader eyebrow="STUDENT ROSTER" title="名单导入"
      description="先检查，再确认。已有学生只补充关联，不覆盖姓名和密码。"
      actions={<Button href="/api/v1/student-imports/template">下载 CSV 模板</Button>}/>
    <Steps className="section-gap" current={result ? 2 : preview ? 1 : 0} items={[{ title: '选择名单' }, { title: '检查并确认' }, { title: '导入结果' }]}/>
    <Card title="目标课程与班级" className="section-gap"><div className="two-columns"><div><label className="field-label">课程</label><Select style={{ width: '100%' }} aria-label="目标课程" placeholder="选择课程" value={courseId} disabled={busy} loading={courses.isPending} onChange={value => { setCourseId(value); setClassId(undefined); setPreview(undefined); setResult(undefined); }} options={(courses.data?.items ?? []).filter(c => c.status !== 'ARCHIVED').map(c => ({ value: c.id, label: `${c.title} · ${c.term}` }))}/></div>
      <div><label className="field-label">班级</label><Select style={{ width: '100%' }} aria-label="目标班级" placeholder="先在课程详情中关联班级" value={classes.data?.some(c => c.id === classId) ? classId : undefined} disabled={!courseId || busy} loading={classes.isPending} onChange={value => { setClassId(value); setPreview(undefined); setResult(undefined); }} options={(classes.data ?? []).map(c => ({ value: c.id, label: `${c.grade} · ${c.name}` }))}/></div></div>
      {courses.isError && <Failure error={courses.error}/>} {classes.isError && <Failure error={classes.error}/>}
      <div className="upload-area"><Upload accept=".csv,.xlsx" showUploadList={false} disabled={!courseId || !classes.data?.some(c => c.id === classId) || busy} beforeUpload={file => { const error = validateRosterFile(file.name, file.size); if (error) message.error(error); else { setPreview(undefined); setResult(undefined); upload.mutate(file); } return false; }}><Button icon={<UploadOutlined/>} loading={upload.isPending} disabled={!courseId || !classes.data?.some(c => c.id === classId) || busy}>上传并预检名单</Button></Upload><p className="form-hint">仅包含「学号」「姓名」两列，最多500人、5MB。XLSX学号须为文本，CSV使用UTF-8编码。</p></div>
    </Card>
    {preview && <Card title={`预检结果 · ${preview.rows.length} 人`} extra={!result && <Popconfirm title="确认建立账号和课程、班级关联？" onConfirm={() => confirm.mutate()} disabled={!preview.canConfirm || busy}><Button type="primary" disabled={!preview.canConfirm || busy} loading={confirm.isPending}>确认导入</Button></Popconfirm>} className="section-gap">
      {!preview.canConfirm && <Alert className="section-gap" type="warning" showIcon message="请修正错误行后重新上传；当前未创建任何账号。"/>}
      <Table rowKey="rowNo" size="small" dataSource={preview.rows} pagination={{ pageSize: 10, showSizeChanger: false }} columns={[{ title: '文件行', dataIndex: 'rowNo' }, { title: '学号', dataIndex: 'studentNo' }, { title: '姓名', dataIndex: 'displayName' }, { title: '检查结果', dataIndex: 'error', render: (error: string) => error ? <span className="error-text">{error}</span> : <Tag color="success">通过</Tag> }]}/>
    </Card>}
    {result && <Card title="导入完成"><Alert type="success" showIcon message={`已处理 ${result.total} 人，新建账号 ${result.createdAccounts} 个`} description={result.replayed ? '这是已完成任务的重复确认，没有重复建号。初始密码不再次展示；如首次响应丢失，请由管理员重置。' : '新账号首次登录需要修改初始密码。已有账号保留原密码。'}/>
      {!!result.initialCredentials.length && <><Alert className="section-gap credential-note" type="warning" message="初始密码只在本次响应中提供，刷新或离开后不再展示。请妥善交给对应学生。"/><Space><Button icon={<DownloadOutlined/>} onClick={downloadCredentials}>下载新账号初始凭据</Button><Button onClick={() => setResult({ ...result, initialCredentials: [] })}>清除页面中的凭据</Button></Space></>}
    </Card>}
  </>;
}
