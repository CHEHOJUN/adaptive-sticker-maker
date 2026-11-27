import { useEffect, useRef } from 'react';
import type { RGBAImage } from '../types';
import { toCanvas } from '../lib/browserImage';

/** RGBAImage をそのまま表示する */
export function ImageView({ image, scale = 1, className }: { image: RGBAImage; scale?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) toCanvas(image, ref.current);
  }, [image]);
  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: image.width * scale, height: image.height * scale, display: 'block' }}
    />
  );
}

export function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`toggle ${on ? 'on' : ''}`}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
    />
  );
}
