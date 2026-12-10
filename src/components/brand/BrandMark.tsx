import { cn } from "@/lib/utils";

/**
 * Storeifly mark: a shopping bag whose contents are a live equalizer —
 * shopping meets music. Colours come from the theme (primary / primary-foreground).
 */
export function BrandMark({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      role="img"
      aria-label="Yosti Store"
      className={cn("h-9 w-9 shrink-0", className)}
    >
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path
        d="M12 12.5V10.8a4 4 0 0 1 8 0v1.7"
        fill="none"
        strokeWidth="2.2"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
      <rect
        x="7.5"
        y="12"
        width="17"
        height="13.5"
        rx="3"
        fill="none"
        strokeWidth="2.2"
        className="stroke-primary-foreground"
      />
      <g className="fill-primary-foreground">
        <rect
          x="11.4"
          y="17"
          width="2.2"
          height="5.5"
          rx="1.1"
          className={animated ? "eq-bar eq-bar-1" : undefined}
        />
        <rect
          x="14.9"
          y="15.2"
          width="2.2"
          height="7.3"
          rx="1.1"
          className={animated ? "eq-bar eq-bar-2" : undefined}
        />
        <rect
          x="18.4"
          y="18.2"
          width="2.2"
          height="4.3"
          rx="1.1"
          className={animated ? "eq-bar eq-bar-3" : undefined}
        />
      </g>
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "whitespace-nowrap shrink-0 font-display text-xl font-extrabold tracking-tight",
        className,
      )}
    >
      Yosti Store
    </span>
  );
}
