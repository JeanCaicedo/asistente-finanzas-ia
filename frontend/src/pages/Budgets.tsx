import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { StatusBadge } from "../components/Badges";
import { Icon } from "../components/Icon";
import {
  EmptyState,
  errorText,
  Field,
  FormError,
  LoadError,
  Money,
  MoneyInput,
  MonthPicker,
  Skeleton,
  useConfirm,
  usePrompt,
  useToast,
} from "../components/ui";
import {
  currentYearMonth,
  formatDate,
  formatMonth,
  formatPercent,
  toMinor,
  todayIso,
} from "../lib/format";
import type { BudgetProgress, Category, GoalProgress } from "../types";

export default function Budgets() {
  const [ym, setYm] = useState(currentYearMonth());
  const [budgets, setBudgets] = useState<BudgetProgress[]>([]);
  const [goals, setGoals] = useState<GoalProgress[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [bError, setBError] = useState("");
  const [gError, setGError] = useState("");
  const [bForm, setBForm] = useState({ category_id: "", limit: "" });
  const [gForm, setGForm] = useState({ name: "", target: "", target_date: "" });
  const lastLoad = useRef(0);
  const toast = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();

  async function load() {
    const id = ++lastLoad.current;
    setLoading(true);
    setLoadError("");
    try {
      const [b, g, c] = await Promise.all([
        api.listBudgets(ym),
        api.listGoals(),
        api.listCategories(),
      ]);
      // Al cambiar de mes rápido, una respuesta vieja no debe pisar a la nueva.
      if (id !== lastLoad.current) return;
      setBudgets(b);
      setGoals(g);
      setCategories(c);
    } catch (err) {
      if (id === lastLoad.current)
        setLoadError(errorText(err, "No se pudieron cargar los presupuestos y las metas."));
    } finally {
      if (id === lastLoad.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ym]);

  async function createBudget(e: React.FormEvent) {
    e.preventDefault();
    setBError("");
    const limit_minor = toMinor(bForm.limit);
    if (!bForm.category_id || limit_minor == null) {
      setBError("Elige una categoría y un límite mayor que cero.");
      return;
    }
    setSaving(true);
    try {
      await api.createBudget({
        category_id: Number(bForm.category_id),
        year_month: ym,
        limit_minor,
        currency: "COP",
      });
      setBForm({ category_id: "", limit: "" });
      toast("Límite definido.", "success");
      await load();
    } catch (err) {
      setBError(errorText(err, "No se pudo definir el límite."));
    } finally {
      setSaving(false);
    }
  }

  async function createGoal(e: React.FormEvent) {
    e.preventDefault();
    setGError("");
    const target_minor = toMinor(gForm.target);
    if (!gForm.name || target_minor == null) {
      setGError("Escribe un nombre y un monto mayor que cero.");
      return;
    }
    setSaving(true);
    try {
      await api.createGoal({
        name: gForm.name,
        target_minor,
        currency: "COP",
        target_date: gForm.target_date || null,
      });
      setGForm({ name: "", target: "", target_date: "" });
      toast("Meta creada.", "success");
      await load();
    } catch (err) {
      setGError(errorText(err, "No se pudo crear la meta."));
    } finally {
      setSaving(false);
    }
  }

  async function contribute(goal: GoalProgress) {
    const raw = await prompt({
      title: `Aportar a ${goal.name}`,
      label: "Monto del aporte",
      placeholder: "200.000",
      confirmLabel: "Aportar",
    });
    if (raw == null) return;
    const amount_minor = toMinor(raw);
    if (amount_minor == null) {
      toast("El monto debe ser un número mayor que cero.", "error");
      return;
    }
    try {
      await api.addContribution(goal.id, { amount_minor, date: todayIso(), note: "Aporte manual" });
      toast("Aporte registrado.", "success");
      await load();
    } catch (err) {
      toast(errorText(err, "No se pudo registrar el aporte."), "error");
    }
  }

  async function deleteBudget(b: BudgetProgress) {
    const ok = await confirm({
      title: `Eliminar el límite de ${b.category_name}`,
      message: "Los movimientos de la categoría no se borran.",
      confirmLabel: "Eliminar",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteBudget(b.id);
      toast("Límite eliminado.", "success");
      await load();
    } catch (err) {
      toast(errorText(err, "No se pudo eliminar el límite."), "error");
    }
  }

  if (loadError) return <LoadError message={loadError} onRetry={load} />;

  const firstLoad = loading && categories.length === 0;
  const expenseCats = categories.filter((c) => c.kind === "expense" || c.kind === "both");
  const placeholder = (
    <div className="skeleton-rows">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} height={56} />
      ))}
    </div>
  );

  return (
    <>
      <div className="split">
        <section className="split-entry">
          <h2>Nuevo límite</h2>
          <form onSubmit={createBudget} className="form">
            <Field label="Categoría">
              <select
                value={bForm.category_id}
                onChange={(e) => setBForm({ ...bForm, category_id: e.target.value })}
              >
                <option value="">Elige una</option>
                {expenseCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Límite del mes">
              <MoneyInput
                value={bForm.limit}
                onChange={(limit) => setBForm({ ...bForm, limit })}
                placeholder="400.000"
              />
            </Field>
            <FormError>{bError}</FormError>
            <button className="btn primary" type="submit" disabled={saving}>
              Definir límite
            </button>
          </form>
        </section>

        <section className="split-main panel" aria-busy={loading}>
          <div className="toolbar">
            <h2>Presupuestos del mes</h2>
            <MonthPicker value={ym} onChange={setYm} />
          </div>
          {firstLoad ? (
            placeholder
          ) : budgets.length === 0 ? (
            <EmptyState
              icon="budgets"
              title={`Sin presupuestos para ${formatMonth(ym)}`}
              hint="Define un límite por categoría y verás cuándo te acercas a él o lo pasas."
            />
          ) : (
            <ul className="tracks">
              {budgets.map((b) => (
                <li key={b.id}>
                  <h3>{b.category_name}</h3>
                  <StatusBadge status={b.status} />
                  <Track percent={b.percent} status={b.status} />
                  <p className="figures">
                    <strong>
                      <Money minor={b.spent_minor} currency={b.currency} />
                    </strong>{" "}
                    de{"\u00a0"}<Money minor={b.limit_minor} currency={b.currency} />
                    {b.status === "exceeded" && (
                      <span className="negative">
                        , <Money minor={b.over_by_minor} currency={b.currency} /> de más
                      </span>
                    )}
                  </p>
                  <button
                    className="icon-btn"
                    aria-label={`Eliminar el límite de ${b.category_name}`}
                    onClick={() => deleteBudget(b)}
                  >
                    <Icon name="trash" size={17} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="split">
        <section className="split-entry">
          <h2>Nueva meta</h2>
          <form onSubmit={createGoal} className="form">
            <Field label="Nombre">
              <input
                value={gForm.name}
                onChange={(e) => setGForm({ ...gForm, name: e.target.value })}
                placeholder="Fondo de emergencia"
              />
            </Field>
            <Field label="Monto por reunir">
              <MoneyInput
                value={gForm.target}
                onChange={(target) => setGForm({ ...gForm, target })}
                placeholder="2.000.000"
              />
            </Field>
            <Field label="Fecha límite (opcional)">
              <input
                type="date"
                value={gForm.target_date}
                onChange={(e) => setGForm({ ...gForm, target_date: e.target.value })}
              />
            </Field>
            <FormError>{gError}</FormError>
            <button className="btn primary" type="submit" disabled={saving}>
              Crear meta
            </button>
          </form>
        </section>

        <section className="split-main panel" aria-busy={loading}>
          <div className="toolbar">
            <h2>Metas de ahorro</h2>
          </div>
          {firstLoad ? (
            placeholder
          ) : goals.length === 0 ? (
            <EmptyState
              icon="target"
              title="Aún no tienes metas"
              hint="Crea una y registra tus aportes para seguir el avance."
            />
          ) : (
            <ul className="tracks">
              {goals.map((g) => (
                <li key={g.id}>
                  <h3>
                    {g.name}
                    {g.target_date && <small>para el {formatDate(g.target_date)}</small>}
                  </h3>
                  <StatusBadge status={g.status} />
                  <Track percent={g.percent} status={g.status} />
                  <p className="figures">
                    <strong>
                      <Money minor={g.saved_minor} currency={g.currency} />
                    </strong>{" "}
                    de{"\u00a0"}<Money minor={g.target_minor} currency={g.currency} />
                  </p>
                  <button
                    className="btn small"
                    aria-label={`Aportar a ${g.name}`}
                    onClick={() => contribute(g)}
                  >
                    <Icon name="plus" size={16} /> Aportar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Track({ percent, status }: { percent: number; status: string }) {
  return (
    <div className="track">
      <div className={`track-bar ${status}`} aria-hidden="true">
        <span style={{ width: `${Math.min(100, percent * 100)}%` }} />
      </div>
      <span className="track-pct">{formatPercent(percent)}</span>
    </div>
  );
}
