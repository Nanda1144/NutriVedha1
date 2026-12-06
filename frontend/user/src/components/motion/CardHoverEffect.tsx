import React, { useEffect } from 'react';

const CARD_SELECTOR =
  '.nv-dark-fluid main .earth-card, .nv-dark-fluid main .bg-white, .nv-dark-fluid main .bg-white\\/95';

const RADIUS = 260;
const MAX_TILT = 5;
const MAX_LIFT = 8;

/**
 * Adds a proximity-driven tilt/lift to cards on the public pages.
 * Cards start moving as the pointer approaches and follow it on hover,
 * while the WebGL fluid animation stays visible behind the translucent surfaces.
 */
export const CardHoverEffect: React.FC = () => {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) return;

    let frame = 0;
    let px = -10000;
    let py = -10000;
    let active = false;

    const reset = (card: HTMLElement) => {
      card.style.transform = '';
      card.style.setProperty('--nv-card-glow', '0');
    };

    const update = () => {
      frame = 0;
      if (!active) return;
      const cards = document.querySelectorAll<HTMLElement>(CARD_SELECTOR);
      cards.forEach((card) => {
        const rect = card.getBoundingClientRect();
        if (
          rect.bottom < -RADIUS ||
          rect.top > window.innerHeight + RADIUS ||
          rect.right < -RADIUS ||
          rect.left > window.innerWidth + RADIUS
        ) {
          reset(card);
          return;
        }
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = px - cx;
        const dy = py - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > RADIUS) {
          reset(card);
          return;
        }
        const power = 1 - dist / RADIUS;
        const rotY = (dx / Math.max(rect.width / 2, 1)) * MAX_TILT * power;
        const rotX = -(dy / Math.max(rect.height / 2, 1)) * MAX_TILT * power;
        const lift = -MAX_LIFT * power;
        card.style.transform = `perspective(1000px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(
          2
        )}deg) translateY(${lift.toFixed(2)}px) scale(${(1 + 0.012 * power).toFixed(3)})`;
        card.style.setProperty('--nv-card-glow', power.toFixed(3));
      });
    };

    const onMove = (event: PointerEvent) => {
      px = event.clientX;
      py = event.clientY;
      active = true;
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const onLeave = () => {
      active = false;
      document.querySelectorAll<HTMLElement>(CARD_SELECTOR).forEach(reset);
    };

    const onScroll = () => {
      if (active && !frame) frame = window.requestAnimationFrame(update);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      document.querySelectorAll<HTMLElement>(CARD_SELECTOR).forEach(reset);
    };
  }, []);

  return null;
};

export default CardHoverEffect;
