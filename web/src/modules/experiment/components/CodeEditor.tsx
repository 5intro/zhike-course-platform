import { useId, useRef } from 'react';
import { SOURCE_LIMIT } from '../model';

export default function CodeEditor({ source, onChange, byteSize, error }: {
  source: string;
  onChange: (source: string) => void;
  byteSize: number;
  error?: string;
}) {
  const labelId = useId();
  const gutter = useRef<HTMLPreElement>(null);
  const lines = source.split('\n').length;
  const limitError = byteSize > SOURCE_LIMIT ? '源码超过 64 KiB。' : undefined;
  const hint = error ?? limitError;
  return <>
    <div className="lab-code-editor">
      <pre className="lab-editor-gutter" ref={gutter} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
      </pre>
      <textarea className="lab-editor lab-mono" value={source} rows={16} spellCheck={false}
        autoCapitalize="off" autoComplete="off" wrap="off"
        aria-label="C17 源码编辑器" placeholder="在这里输入 C17 源码"
        aria-invalid={Boolean(hint)} aria-describedby={labelId}
        onScroll={event => { if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop; }}
        onChange={event => onChange(event.target.value)}/>
    </div>
    <div className="lab-editor-meta" id={labelId}>
      <span>{byteSize.toLocaleString('zh-CN')} / {SOURCE_LIMIT.toLocaleString('zh-CN')} 字节</span>
      <span>单文件 · 标准输入与输出</span>
      {hint && <div role="alert" className="error-text lab-code-hint">{hint}</div>}
    </div>
  </>;
}
