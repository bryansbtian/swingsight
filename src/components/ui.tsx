import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { AlertCircle, ArrowUpRight, LoaderCircle, ScanLine } from 'lucide-react';
import { cn } from '../lib/utils';

export function Button({
  children,
  className,
  tone = 'primary',
  size = 'md',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'secondary' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <button
      className={cn(
        'button rounded-control text-label',
        `control-${size}`,
        `button-${tone}`,
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
export function Badge({
  children,
  variant = 'neutral',
}: {
  children: ReactNode;
  variant?: 'neutral' | 'success' | 'warning';
}) {
  return (
    <span className={cn('badge h-badge rounded-badge text-caption', `badge-${variant}`)}>
      {children}
    </span>
  );
}
export function ErrorNotice({ message }: { message: string }) {
  return (
    <div role="alert" className="error-notice text-body">
      <AlertCircle size={18} />
      <span>{message}</span>
    </div>
  );
}
export function Loading({ label = 'Loading Your Practice' }: { label?: string }) {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle className="spin" size={24} />
      <span>{label}</span>
    </div>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <ScanLine size={25} />
      </span>
      <h3 className="text-title">{title}</h3>
      <p className="text-body text-ink-subtle">{children}</p>
      {action}
    </div>
  );
}
export function PageTitle({
  eyebrow,
  title,
  children,
  action,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <p className="eyebrow text-caption">{eyebrow}</p>
        <h1 className="text-title">{title}</h1>
        <p className="text-body text-ink-subtle">{children}</p>
      </div>
      {action}
    </header>
  );
}
export function Logo() {
  return (
    <a href="#/" className="brand" aria-label="SwingSight Home">
      <span className="brand-icon">
        <ScanLine size={23} />
      </span>
      <span>
        Swing<span className="brand-light">Sight</span>
        <span className="brand-dot">.</span>
      </span>
    </a>
  );
}
export function TextLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="text-link text-label" onClick={onClick}>
      {children}
      <ArrowUpRight size={16} />
    </button>
  );
}
