import { HTMLAttributes } from 'react';

export function Card({ className = '', children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`rounded-md border border-border bg-white p-6 shadow-resting ${className}`} {...rest}>
      {children}
    </div>
  );
}
