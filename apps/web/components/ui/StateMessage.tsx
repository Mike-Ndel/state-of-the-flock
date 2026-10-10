interface StateMessageProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  tone?: 'empty' | 'error';
}

export function StateMessage({ title, description, action, tone = 'empty' }: StateMessageProps) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border border-border bg-bg-subtle px-6 py-10 text-center">
      <p className={`text-sm font-semibold ${tone === 'error' ? 'text-danger' : 'text-text-primary'}`}>{title}</p>
      {description && <p className="text-sm text-text-secondary">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center py-10">
      <span className="text-sm text-text-secondary">{label}</span>
    </div>
  );
}
