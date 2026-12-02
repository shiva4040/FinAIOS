import React, { useEffect, useRef, useState } from 'react';

/**
 * Scroll-triggered minimal animation wrapper powered by IntersectionObserver.
 * Supports subtle slide, scale, and staggered entrance animations without layout shift.
 */
export function Reveal({
  children,
  className = '',
  delay = 0,
  variant = 'up',
  as: Component = 'div',
  threshold = 0.12,
  ...props
}) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;

    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold, rootMargin: '0px 0px -36px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  const variantClass =
    variant === 'scale'
      ? 'reveal-scale'
      : variant === 'left'
        ? 'reveal-left'
        : variant === 'right'
          ? 'reveal-right'
          : 'reveal-up';

  return (
    <Component
      ref={ref}
      style={{ transitionDelay: `${delay}ms` }}
      className={`reveal-base ${variantClass} ${visible ? 'is-visible' : ''} ${className}`}
      {...props}
    >
      {children}
    </Component>
  );
}
