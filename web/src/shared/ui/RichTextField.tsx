import { useEffect, useRef } from 'react';
import { Button, Space } from 'antd';
import DOMPurify from 'dompurify';

const allowed = { ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'blockquote'], ALLOWED_ATTR: [] };
export function RichText({ html }: { html: string }) { return <div className="rich-text" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html, allowed) }}/>; }
export default function RichTextField({ value = '', onChange }: { value?: string; onChange?: (html: string) => void }) {
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => { if (editor.current && editor.current.innerHTML !== value) editor.current.innerHTML = DOMPurify.sanitize(value, allowed); }, [value]);
  const emit = () => { if (editor.current) onChange?.(editor.current.innerHTML); };
  const format = (tag: 'strong' | 'em') => {
    const selection = window.getSelection(); if (!selection?.rangeCount || !editor.current) return;
    const range = selection.getRangeAt(0); if (!editor.current.contains(range.commonAncestorContainer)) return;
    const wrapper = document.createElement(tag); wrapper.append(range.extractContents()); range.insertNode(wrapper);
    range.selectNodeContents(wrapper); selection.removeAllRanges(); selection.addRange(range); emit();
  };
  return <div className="rich-editor">
    <Space className="rich-toolbar"><Button size="small" onMouseDown={e => e.preventDefault()} onClick={() => format('strong')}>加粗</Button><Button size="small" onMouseDown={e => e.preventDefault()} onClick={() => format('em')}>斜体</Button><span>选中文字后设置格式</span></Space>
    <div ref={editor} role="textbox" aria-label="课程大纲" aria-multiline="true" contentEditable suppressContentEditableWarning onInput={emit}
      onDrop={e => e.preventDefault()} onPaste={e => {
        e.preventDefault(); const selection = window.getSelection(); if (!selection?.rangeCount) return;
        const range = selection.getRangeAt(0); if (!editor.current?.contains(range.commonAncestorContainer)) return;
        range.deleteContents(); const text = document.createTextNode(e.clipboardData.getData('text/plain')); range.insertNode(text);
        range.setStartAfter(text); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); emit();
      }}/>
  </div>;
}
