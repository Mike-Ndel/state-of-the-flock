import { ButtonHTMLAttributes, forwardRef } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'outline';
  fullWidth?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', fullWidth = false, className = '', children, ...rest }, ref) => {
    const base = 'inline-flex items-center justify-center rounded-sm px-4 py-3 text-sm font-semibold transition-colors min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed';
    const variants = {
      primary: 'bg-primary text-white hover:bg-primary-dark shadow-resting',
      outline: 'bg-white text-primary border border-primary hover:bg-primary-soft',
    };
    const width = fullWidth ? 'w-full' : '';
    return (
      <button ref={ref} className={`${base} ${variants[variant]} ${width} ${className}`} {...rest}>
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
