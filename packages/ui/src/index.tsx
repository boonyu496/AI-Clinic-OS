import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  PropsWithChildren,
  ReactNode,
} from "react";

type ButtonVariant = "primary" | "secondary" | "quiet";
export type FontScale = "standard" | "large" | "xlarge";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export function Button({
  children,
  className = "",
  type = "button",
  variant = "secondary",
  ...props
}: PropsWithChildren<ButtonProps>) {
  return (
    <button
      className={`clinic-button clinic-button--${variant} ${className}`.trim()}
      type={type}
      {...props}
    >
      {children}
    </button>
  );
}

export interface CardProps extends HTMLAttributes<HTMLElement> {
  title?: string;
  action?: ReactNode;
}

export function Card({
  action,
  children,
  className = "",
  title,
  ...props
}: PropsWithChildren<CardProps>) {
  return (
    <section className={`clinic-card ${className}`.trim()} {...props}>
      {(title || action) && (
        <header className="clinic-card__header">
          {title && <h2 className="clinic-card__title">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

export interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusTone;
}

export function StatusBadge({
  children,
  className = "",
  tone = "neutral",
  ...props
}: PropsWithChildren<StatusBadgeProps>) {
  return (
    <span
      className={`clinic-status clinic-status--${tone} ${className}`.trim()}
      {...props}
    >
      {children}
    </span>
  );
}

const FONT_SCALE_LABELS: Record<FontScale, string> = {
  standard: "标准",
  large: "大号",
  xlarge: "特大",
};

export interface FontScaleToggleProps {
  value: FontScale;
  onChange: (value: FontScale) => void;
}

export function FontScaleToggle({ value, onChange }: FontScaleToggleProps) {
  return (
    <div aria-label="字号" className="clinic-font-scale" role="group">
      <span className="clinic-font-scale__label">字号</span>
      {(Object.keys(FONT_SCALE_LABELS) as FontScale[]).map((scale) => (
        <button
          aria-pressed={value === scale}
          className={
            value === scale
              ? "clinic-font-scale__option clinic-font-scale__option--active"
              : "clinic-font-scale__option"
          }
          key={scale}
          onClick={() => onChange(scale)}
          type="button"
        >
          {FONT_SCALE_LABELS[scale]}
        </button>
      ))}
    </div>
  );
}
