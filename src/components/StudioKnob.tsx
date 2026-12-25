import { useRef, useState } from 'react';

interface StudioKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  displayValue?: string;
  onChange: (value: number) => void;
}

export function StudioKnob({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  displayValue,
  onChange,
}: StudioKnobProps) {
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef(0);
  const startValRef = useRef(value);

  const clamped = Math.max(min, Math.min(max, value));
  const ratio = max > min ? (clamped - min) / (max - min) : 0;

  // Sweep from -135 deg to +135 deg (270 deg arc)
  const angleDeg = -135 + ratio * 270;
  const radius = 22;
  const cx = 30;
  const cy = 30;
  const circumference = 2 * Math.PI * radius;
  const arcTotal = circumference * (270 / 360);
  const arcFill = arcTotal * ratio;

  const snap = (raw: number) => {
    const c = Math.max(min, Math.min(max, raw));
    const snapped = Math.round(c / step) * step;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(2));
  };

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        title="Drag up/down to adjust · Double-click to reset"
        onDoubleClick={() => onChange(snap(defaultValue))}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          startYRef.current = e.clientY;
          startValRef.current = clamped;
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          const dy = startYRef.current - e.clientY;
          const delta = (dy / 130) * (max - min);
          onChange(snap(startValRef.current + delta));
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onWheel={(e) => {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          onChange(snap(clamped + dir * step));
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(snap(clamped + step));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(snap(clamped - step));
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(snap(min));
          } else if (e.key === 'End') {
            e.preventDefault();
            onChange(snap(max));
          }
        }}
        className={`relative w-[60px] h-[60px] rounded-full cursor-ns-resize focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 transition-transform ${
          dragging ? 'scale-105' : 'hover:scale-[1.03]'
        }`}
      >
        <svg viewBox="0 0 60 60" className="w-full h-full">
          <defs>
            <linearGradient id={`knob-grad-${label.replace(/\s+/g, '-')}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#8b5cf6" />
              <stop offset="100%" stopColor="#3b82f6" />
            </linearGradient>
          </defs>
          {/* Background track arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-zinc-200 dark:text-zinc-800"
            strokeWidth="4"
            strokeDasharray={`${arcTotal} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          {/* Active fill arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={`url(#knob-grad-${label.replace(/\s+/g, '-')})`}
            strokeWidth="4"
            strokeDasharray={`${arcFill} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          {/* Tactile metallic dial cap */}
          <circle
            cx={cx}
            cy={cy}
            r="16"
            className="fill-white dark:fill-zinc-900 stroke-zinc-300 dark:stroke-zinc-700"
            strokeWidth="1.5"
          />
          {/* Position indicator notch */}
          <g transform={`rotate(${angleDeg} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy - 12}
              x2={cx}
              y2={cy - 5}
              stroke="#8b5cf6"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>
      <div className="text-center leading-tight">
        <div className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 truncate max-w-[78px]">
          {label}
        </div>
        <div className="text-[10px] font-mono tabular-nums text-violet-600 dark:text-violet-400">
          {displayValue ?? `${clamped}`}
        </div>
      </div>
    </div>
  );
}
