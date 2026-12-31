import type { ReactNode } from 'react';
import { Input, Tag } from 'antd';

interface PageHeaderProps {
  title: string;
  eyebrow?: string;
  description?: ReactNode;
  count?: number;
  status?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, eyebrow, description, count, status, actions }: PageHeaderProps) {
  return (
    <header className="page-heading">
      <div className="heading-copy">
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}{count !== undefined && <span className="heading-count">{count}</span>}</h1>
        {description && <p>{description}</p>}
        {status}
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </header>
  );
}

interface ListToolbarProps {
  title: string;
  searchLabel: string;
  placeholder?: string;
  onSearch: (value: string) => void;
  filters?: ReactNode;
}

export function ListToolbar({ title, searchLabel, placeholder, onSearch, filters }: ListToolbarProps) {
  return (
    <div className="list-toolbar" role="search" aria-label={searchLabel}>
      <h2>{title}</h2>
      {filters}
      <Input.Search
        aria-label={searchLabel}
        placeholder={placeholder ?? searchLabel}
        allowClear
        onSearch={value => onSearch(value.trim())}
      />
    </div>
  );
}

export function StatusTag({ label, color = 'default' }: { label: string; color?: string }) {
  return <Tag color={color}>{label}</Tag>;
}
