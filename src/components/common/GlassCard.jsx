import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const GlassCard = ({ children, className = '', glow = false, onClick, ...props }) => {
  return (
    <div
      onClick={onClick}
      className={twMerge(
        clsx(
          'glass-panel rounded-2xl p-4 sm:p-6 transition-all duration-300 ease-out min-w-0 animate-fade-up',
          glow && 'hover:shadow-glass-glow',
          onClick && 'cursor-pointer hover:-translate-y-0.5 hover:border-indigo-500/30',
          className
        )
      )}
      {...props}
    >
      {children}
    </div>
  );
};
