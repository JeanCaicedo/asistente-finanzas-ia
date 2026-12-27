// Iconos SVG propios, en línea: trazo de 1,75 sobre una cuadrícula de 24, heredan `currentColor`.

export type IconName =
  | "summary"
  | "transactions"
  | "budgets"
  | "import"
  | "chat"
  | "sun"
  | "moon"
  | "trash"
  | "plus"
  | "close"
  | "check"
  | "alert"
  | "info"
  | "target"
  | "send"
  | "reset"
  | "reload"
  | "file"
  | "left"
  | "right"
  | "down";

const PATHS: Record<IconName, string> = {
  summary: "M5 3.5h14v17H5zM9 3.5v17M12 8h4M12 12h4",
  transactions: "M4 6.5h10M4 12h10M4 17.5h10M18 6.5h2M18 12h2M18 17.5h2",
  budgets: "M4 7h16v4H4zM4 15h16v4H4zM14 7v4M9 15v4",
  import: "M12 3.5v11M7.5 10.5l4.5 4 4.5-4M4 16v4.5h16V16",
  chat: "M4 4.5h16v12h-9L6.5 20.5v-4H4zM8 9h8M8 12.5h5",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4",
  moon: "M20 14.2A8.5 8.5 0 1 1 9.8 4a7 7 0 0 0 10.2 10.2z",
  trash: "M4 6.5h16M9 6.5v-3h6v3M6 6.5l1 14h10l1-14M10 10.5v6M14 10.5v6",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 3.5L2.5 20.5h19zM12 10v4.5M12 17.3v.2",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 11v5.5M12 7.7v.2",
  target: "M6 21V3.5M6 4.5h12l-3 4 3 4H6",
  send: "M4 12h15M13 6l6 6-6 6",
  reset: "M4 4v5h5M4.6 9a8.3 8.3 0 1 1-.9 4.5",
  reload: "M20 4v5h-5M19.4 9a8.3 8.3 0 1 0 .9 4.5",
  file: "M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5M9 12.5h6M9 16h6",
  left: "M14.5 6l-6 6 6 6",
  right: "M9.5 6l6 6-6 6",
  down: "M6 9.5l6 6 6-6",
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

// Una cuenta cerrada: dos partidas, la raya de la suma y el doble subrayado del total.
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#dcebe2" />
      <g stroke="#143a2e" strokeWidth="2.4" strokeLinecap="round">
        <path d="M12 8h12M16 13h8" />
        <path d="M8 18.5h16" strokeWidth="1.6" />
        <path d="M8 23.5h16M8 26.8h16" stroke="#a65a12" strokeWidth="1.6" />
      </g>
    </svg>
  );
}
