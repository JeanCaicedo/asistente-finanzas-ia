import { Fragment, useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { moneyAxis, monthAxis, MoneyTooltip } from "../components/ChartBits";
import { EmptyState, errorText, LoadError, Money, Skeleton, useToast } from "../components/ui";
import {
  currentYearMonth,
  formatDate,
  formatMoney,
  formatMonth,
  formatPercent,
  hasCents,
} from "../lib/format";
import type { CategoryReport, CategoryReportItem, MonthlyPoint, Transaction } from "../types";

export default function Dashboard() {
  const [ym] = useState(currentYearMonth());
  const [report, setReport] = useState<CategoryReport | null>(null);
  const [monthly, setMonthly] = useState<MonthlyPoint[]>([]);
  const [error, setError] = useState("");

  function load() {
    setError("");
    Promise.all([api.reportByCategory(ym), api.reportMonthly(6)])
      .then(([r, m]) => {
        setReport(r);
        setMonthly(m);
      })
      .catch((err) => setError(errorText(err, "No se pudo cargar el resumen.")));
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [ym]);

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!report) return <DashboardSkeleton />;

  if (!monthly.some((m) => m.income_minor || m.expense_minor)) {
    return (
      <section className="panel">
        <EmptyState
          icon="summary"
          title="Todavía no hay cuentas que resumir"
          hint="Agrega un movimiento o importa un archivo y aquí verás en qué se va el dinero."
        />
      </section>
    );
  }

  const totals = monthly.find((m) => m.year_month === ym);
  const { currency } = report;
  const unit = currency === "COP" ? "Millones de pesos" : `Millones (${currency})`;

  return (
    <>
      <dl className="statement">
        <div>
          <dt>Ingresos</dt>
          <dd className="income">
            <Money minor={totals?.income_minor ?? 0} currency={currency} />
          </dd>
        </div>
        <div className="minus">
          <dt>Gastos</dt>
          <dd>
            <Money minor={totals?.expense_minor ?? 0} currency={currency} />
          </dd>
        </div>
        <div className="equals">
          <dt>Neto del mes</dt>
          <dd className={(totals?.net_minor ?? 0) < 0 ? "negative" : ""}>
            <span className="total">
              <Money minor={totals?.net_minor ?? 0} currency={currency} />
            </span>
          </dd>
        </div>
      </dl>

      <div className="overview">
        <section className="panel">
          <div className="panel-head">
            <h2>Gasto por categoría</h2>
            {report.items.length > 0 && <p>Abre una para ver los movimientos que la componen</p>}
          </div>
          {report.items.length === 0 ? (
            <EmptyState
              icon="summary"
              title="Sin gastos este mes"
              hint="Registra o importa movimientos para ver el desglose."
            />
          ) : (
            <CategoryLedger report={report} ym={ym} />
          )}
        </section>

        <div className="charts">
          <section className="panel">
            <div className="panel-head">
              <h2>Ingresos y gastos</h2>
              <ul className="legend">
                <li>
                  <span className="key" style={{ background: "var(--chart-income)" }} /> Ingresos
                </li>
                <li>
                  <span className="key" style={{ background: "var(--chart-expense)" }} /> Gastos
                </li>
              </ul>
              <p>{unit}, últimos seis meses</p>
            </div>
            <ResponsiveContainer width="100%" height={214}>
              <BarChart data={monthly} barGap={2} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} syncWithTicks />
                <XAxis {...monthAxis} />
                <YAxis
                  {...moneyAxis(
                    monthly.flatMap((m) => [m.income_minor, m.expense_minor]),
                    currency,
                  )}
                />
                <Tooltip
                  cursor={{ fill: "var(--sub)" }}
                  content={<MoneyTooltip currency={currency} />}
                />
                <Bar
                  dataKey="income_minor"
                  name="Ingresos"
                  fill="var(--chart-income)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={22}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="expense_minor"
                  name="Gastos"
                  fill="var(--chart-expense)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={22}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Neto de cada mes</h2>
              <p>{unit} que quedaron después de los gastos</p>
            </div>
            <ResponsiveContainer width="100%" height={166}>
              <AreaChart data={monthly} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} syncWithTicks />
                <XAxis {...monthAxis} axisLine={false} padding={{ left: 36, right: 36 }} />
                <YAxis
                  {...moneyAxis(
                    monthly.map((m) => m.net_minor),
                    currency,
                  )}
                />
                <ReferenceLine y={0} stroke="var(--rule)" />
                <Tooltip
                  cursor={{ stroke: "var(--rule)" }}
                  content={<MoneyTooltip currency={currency} />}
                />
                <Area
                  type="linear"
                  dataKey="net_minor"
                  name="Neto"
                  stroke="var(--chart-income)"
                  strokeWidth={2}
                  fill="var(--chart-income)"
                  fillOpacity={0.1}
                  dot={{
                    r: 4,
                    fill: "var(--chart-income)",
                    fillOpacity: 1,
                    stroke: "var(--surface)",
                  }}
                  activeDot={{ r: 5, stroke: "var(--surface)" }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </section>
        </div>
      </div>

      {/* Las mismas cifras de los gráficos, para lectores de pantalla */}
      <div className="sr-only">
        <table>
          <caption>Ingresos, gastos y neto de los últimos seis meses</caption>
          <thead>
            <tr>
              <th>Mes</th>
              <th>Ingresos</th>
              <th>Gastos</th>
              <th>Neto</th>
            </tr>
          </thead>
          <tbody>
            {monthly.map((m) => (
              <tr key={m.year_month}>
                <th>{formatMonth(m.year_month)}</th>
                <td>{formatMoney(m.income_minor, currency)}</td>
                <td>{formatMoney(m.expense_minor, currency)}</td>
                <td>{formatMoney(m.net_minor, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CategoryLedger({ report, ym }: { report: CategoryReport; ym: string }) {
  const [open, setOpen] = useState<{ item: CategoryReportItem; txs: Transaction[] } | null>(null);
  const toast = useToast();
  const { currency, items, total_minor } = report;
  const cents = items.some((i) => hasCents(i.amount_minor, currency));

  async function toggle(item: CategoryReportItem) {
    if (open?.item === item) return setOpen(null);
    // Trazabilidad (FR-016): mostrar las transacciones que componen la cifra.
    try {
      const all = await api.listTransactions({ year_month: ym, type: "expense" });
      setOpen({ item, txs: all.filter((t) => item.transaction_ids.includes(t.id)) });
    } catch (err) {
      toast(errorText(err, "No se pudieron cargar los movimientos."), "error");
    }
  }

  return (
    <div className="cat-ledger">
      {items.map((item) => {
        const isOpen = open?.item === item;
        return (
          <Fragment key={item.category_id ?? "none"}>
            <button className="cat-row" aria-expanded={isOpen} onClick={() => toggle(item)}>
              <span className="cat-name">{item.category_name}</span>
              <span className="cat-bar" aria-hidden="true">
                <span style={{ width: `${(item.amount_minor / items[0].amount_minor) * 100}%` }} />
              </span>
              <span className="cat-pct">{formatPercent(item.amount_minor / total_minor)}</span>
              <Money minor={item.amount_minor} currency={currency} cents={cents} />
              <Icon name="down" size={16} />
            </button>
            {isOpen && (
              <ul className="cat-detail">
                {open.txs.map((t) => (
                  <li key={t.id}>
                    <span className="muted">{formatDate(t.date)}</span>
                    <span>{t.description || "Sin descripción"}</span>
                    <Money minor={t.amount_minor} currency={t.currency} cents={cents} />
                  </li>
                ))}
              </ul>
            )}
          </Fragment>
        );
      })}
      <div className="cat-total">
        <span>Total de gastos</span>
        <span className="total">
          <Money minor={total_minor} currency={currency} cents={cents} />
        </span>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando el resumen">
      <div className="statement">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={56} />
        ))}
      </div>
      <div className="overview">
        <Skeleton height={480} />
        <Skeleton height={480} />
      </div>
    </div>
  );
}
