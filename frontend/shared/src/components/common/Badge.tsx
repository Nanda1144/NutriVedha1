import React from 'react';

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'vata' | 'pitta' | 'kapha' | 'forest' | 'olive' | 'sand' | 'neutral' | 'success' | 'warning' | 'danger';
  size?: 'sm' | 'md';
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  size = 'md',
  className = '',
}) => {
  const sizeStyles = {
    sm: 'px-2 py-0.5 text-[11px]',
    md: 'px-2.5 py-1 text-xs',
  };

  const variantStyles = {
    vata: 'bg-teal-soft text-teal border border-teal/20',
    pitta: 'bg-amber-50 text-amber-800 border border-amber-200',
    kapha: 'bg-mint-soft text-forest border border-mint/40',
    forest: 'bg-forest text-white border border-forest',
    olive: 'bg-teal/10 text-teal border border-teal/20',
    sand: 'bg-mint-soft text-forest border border-mint/30',
    neutral: 'bg-surface-base text-ink-muted border border-surface-border',
    success: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    warning: 'bg-amber-50 text-amber-800 border border-amber-200',
    danger: 'bg-red-50 text-red-700 border border-red-200',
  };

  return (
    <span
      className={`inline-flex items-center font-medium rounded-sm ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};
