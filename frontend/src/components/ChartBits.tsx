// Piezas compartidas por los gráficos de Recharts. Los colores salen de los tokens de
// index.css, así que cambian solos con el tema.

import { formatMillions, formatMoney, formatMonth, moneyTicks, shortMonth } from "../lib/format";

interface TooltipEntry {
  name?: string;
  value?: number;
  color?: string;
}

export function MoneyTooltip({
  active,
  payload,
  label,
  currency = "COP",
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
  currency?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      {label && <div className="tt-label">{formatMonth(label)}</div>}
      {payload.map((e) => (
        <div className="tt-row" key={e.name}>
          <span className="key" style={{ background: e.color }} />
          <span>{e.name}</span>
          <strong>{formatMoney(Number(e.value ?? 0), currency)}</strong>
        </div>
      ))}
    </div>
  );
}

const AXIS = { tick: { fill: "var(--muted)", fontSize: 12 }, tickLine: false };

export const monthAxis = {
  ...AXIS,
  dataKey: "year_month",
  interval: 0,
  tickFormatter: shortMonth,
  axisLine: { stroke: "var(--rule)" },
};

export function moneyAxis(values: number[], currency: string) {
  const ticks = moneyTicks(Math.min(...values), Math.max(...values));
  return {
    ...AXIS,
    ticks,
    domain: [ticks[0], ticks[ticks.length - 1]],
    axisLine: false,
    width: 58,
    tickFormatter: (v: number) => formatMillions(v, currency),
  };
}
