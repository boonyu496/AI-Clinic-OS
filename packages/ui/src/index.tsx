import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  PropsWithChildren,
  ReactNode,
} from "react";

type ButtonVariant = "primary" | "secondary" | "quiet";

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
