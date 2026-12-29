import { useEffect, useRef, useState } from "react";
import { api, DEMO } from "../api/client";
import { CategoryNote } from "../components/Badges";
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
  useToast,
} from "../components/ui";
import {
  currentYearMonth,
  formatDate,
  formatMoney,
  hasCents,
  toMinor,
  todayIso,
} from "../lib/format";
import type { Category, Transaction, TxType } from "../types";

const emptyForm = () => ({
  type: "expense" as TxType,
  amount: "",
  date: todayIso(),
  description: "",
  category_id: "",
});

export default function Transactions() {
  const [txs, setTxs] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [ym, setYm] = useState(currentYearMonth());
  const [typeFilter, setTypeFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const lastLoad = useRef(0);
  const toast = useToast();
  const confirm = useConfirm();

  async function load() {
    const id = ++lastLoad.current;
    setLoading(true);
    setLoadError("");
    try {
      const [t, c] = await Promise.all([
        api.listTransactions({
          year_month: ym,
          type: typeFilter || undefined,
          category_id: catFilter ? Number(catFilter) : undefined,
        }),
        api.listCategories(),
      ]);
      // Al cambiar de mes rápido, una respuesta vieja no debe pisar a la nueva.
      if (id !== lastLoad.current) return;
      setTxs(t);
      setCategories(c);
    } catch (err) {
      if (id === lastLoad.current)
        setLoadError(errorText(err, "No se pudieron cargar los movimientos."));
    } finally {
      if (id === lastLoad.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ym, typeFilter, catFilter]);

  async function act(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      toast(done, "success");
    } catch (err) {
      toast(errorText(err, "No se pudo completar la acción."), "error");
    }
    await load();
  }

  async function createTx(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const amount_minor = toMinor(form.amount);
    if (amount_minor == null) {
      setError("El monto debe ser un número mayor que cero.");
      return;
    }
    if (!form.date) {
      setError("Elige la fecha del movimiento.");
      return;
    }
    setSaving(true);
    try {
      await api.createTransaction({
        type: form.type,
        amount_minor,
        currency: "COP",
        date: form.date,
        description: form.description || null,
        category_id: form.category_id ? Number(form.category_id) : null,
      });
      setForm(emptyForm());
      toast("Movimiento agregado.", "success");
      await load();
    } catch (err) {
      setError(errorText(err, "No se pudo agregar el movimiento."));
    } finally {
      setSaving(false);
    }
  }

  async function remove(tx: Transaction) {
    const ok = await confirm({
      title: "Eliminar movimiento",
      message: `${tx.description || "Sin descripción"}, ${formatMoney(tx.amount_minor, tx.currency)}. Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar",
      danger: true,
    });
    if (ok) await act(() => api.deleteTransaction(tx.id), "Movimiento eliminado.");
  }

  async function doReset() {
    const ok = await confirm({
      title: "Empezar de cero",
      message:
        "Se borrarán todos tus datos: movimientos, presupuestos, metas y categorías propias.",
      confirmLabel: "Borrar todo",
      danger: true,
    });
    if (ok) await act(api.reset, "Datos borrados.");
  }

  async function doReseed() {
    const ok = await confirm({
      title: "Recargar datos de ejemplo",
      message: `Tus datos actuales se reemplazarán por unos ${DEMO ? "seis" : "tres"} meses de datos de ejemplo.`,
      confirmLabel: "Reemplazar",
      danger: true,
    });
    if (ok) await act(api.reseed, "Datos de ejemplo recargados.");
  }

  const firstLoad = loading && categories.length === 0;
  const cents = txs.some((t) => hasCents(t.amount_minor, t.currency));

  return (
    <div className="split">
      <section className="split-entry">
        <h2>Nuevo movimiento</h2>
        <form onSubmit={createTx} className="form">
          <fieldset className="segmented">
            <legend className="sr-only">Tipo de movimiento</legend>
            {(["expense", "income"] as const).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="type"
                  checked={form.type === type}
                  onChange={() => setForm({ ...form, type })}
                />
                <span>{type === "expense" ? "Gasto" : "Ingreso"}</span>
              </label>
            ))}
          </fieldset>
          <Field label="Monto">
            <MoneyInput
              value={form.amount}
              onChange={(amount) => setForm({ ...form, amount })}
              placeholder="50.000"
            />
          </Field>
          <Field label="Fecha">
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </Field>
          <Field label="Descripción">
            <input
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Mercado de la semana"
            />
          </Field>
          <Field label="Categoría">
            <select
              value={form.category_id}
              onChange={(e) => setForm({ ...form, category_id: e.target.value })}
            >
              <option value="">Según la descripción</option>
              <CategoryOptions categories={categories} />
            </select>
          </Field>
          <FormError>{error}</FormError>
          <button className="btn primary" type="submit" disabled={saving}>
            {saving ? "Agregando…" : "Agregar movimiento"}
          </button>
        </form>
      </section>

      <section className="split-main panel" aria-label="Lista de movimientos" aria-busy={loading}>
        <div className="toolbar">
          <MonthPicker value={ym} onChange={setYm} allowAll />
          <select
            aria-label="Filtrar por tipo"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="">Gastos e ingresos</option>
            <option value="expense">Solo gastos</option>
            <option value="income">Solo ingresos</option>
          </select>
          <select
            aria-label="Filtrar por categoría"
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
          >
            <option value="">Todas las categorías</option>
            <CategoryOptions categories={categories} />
          </select>
          <span className="count" role="status">
            {!firstLoad &&
              !loadError &&
              `${txs.length} ${txs.length === 1 ? "movimiento" : "movimientos"}`}
          </span>
        </div>

        {loadError ? (
          <LoadError message={loadError} onRetry={load} />
        ) : firstLoad ? (
          <div className="skeleton-rows">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} height={36} />
            ))}
          </div>
        ) : txs.length === 0 ? (
          <EmptyState
            icon="transactions"
            title="No hay movimientos con este filtro"
            hint="Prueba con otro mes o agrega un movimiento."
          />
        ) : (
          <table className="ledger tx-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Descripción</th>
                <th>Categoría</th>
                <th className="num">Monto</th>
                <th>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {txs.map((t, i) => (
                <tr key={t.id} className={t.date === txs[i - 1]?.date ? "same-day" : ""}>
                  <td className="date">
                    <span>{formatDate(t.date)}</span>
                  </td>
                  <td className="desc">
                    {t.description || <span className="muted">Sin descripción</span>}
                    <CategoryNote tx={t} />
                  </td>
                  <td className="cat">
                    <select
                      className="quiet"
                      aria-label={`Categoría de ${t.description || "movimiento sin descripción"}`}
                      value={t.category_id ?? ""}
                      onChange={(e) => {
                        const category_id = e.target.value ? Number(e.target.value) : null;
                        act(
                          () => api.updateTransaction(t.id, { category_id }),
                          "Categoría actualizada.",
                        );
                      }}
                    >
                      <option value="">Sin categorizar</option>
                      <CategoryOptions categories={categories} />
                    </select>
                  </td>
                  <td className={`num amount ${t.type}`}>
                    <span className="sr-only">{t.type === "income" ? "Ingreso" : "Gasto"} </span>
                    {t.type === "income" ? "+" : "\u2212"}{" "}
                    <Money minor={t.amount_minor} currency={t.currency} cents={cents} />
                  </td>
                  <td className="actions">
                    <button
                      className="icon-btn"
                      onClick={() => remove(t)}
                      aria-label={`Eliminar ${t.description || "movimiento sin descripción"}`}
                    >
                      <Icon name="trash" size={17} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="split-extra">
        <CategoryManager categories={categories} onChange={load} />
        <section>
          <h2>Datos de la aplicación</h2>
          <div className="button-row">
            <button className="btn" onClick={doReseed}>
              <Icon name="reload" size={16} /> Recargar datos de ejemplo
            </button>
            <button className="btn danger" onClick={doReset}>
              <Icon name="reset" size={16} /> Empezar de cero
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function CategoryOptions({ categories }: { categories: Category[] }) {
  return (
    <>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </>
  );
}

function CategoryManager({
  categories,
  onChange,
}: {
  categories: Category[];
  onChange: () => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("expense");
  const [error, setError] = useState("");
  const toast = useToast();
  const own = categories.filter((c) => !c.is_system);
  const fixed = categories.filter((c) => c.is_system);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.createCategory({ name, kind });
      setName("");
      toast("Categoría creada.", "success");
      onChange();
    } catch (err) {
      setError(errorText(err, "No se pudo crear la categoría."));
    }
  }

  async function remove(id: number) {
    setError("");
    try {
      await api.deleteCategory(id);
      toast("Categoría eliminada.", "success");
      onChange();
    } catch (err) {
      setError(errorText(err, "No se pudo eliminar la categoría."));
    }
  }

  return (
    <section>
      <h2>Categorías propias</h2>
      {fixed.length > 0 && (
        <p className="hint">Se suman a las fijas: {fixed.map((c) => c.name).join(", ")}.</p>
      )}
      {own.length > 0 && (
        <ul className="chips">
          {own.map((c) => (
            <li key={c.id}>
              {c.name}
              <button onClick={() => remove(c.id)} aria-label={`Eliminar la categoría ${c.name}`}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={create} className="form">
        <Field label="Nombre">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Mascotas"
            required
          />
        </Field>
        <Field label="Se usa en">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="expense">Gastos</option>
            <option value="income">Ingresos</option>
            <option value="both">Gastos e ingresos</option>
          </select>
        </Field>
        <FormError>{error}</FormError>
        <button className="btn" type="submit">
          <Icon name="plus" size={16} /> Crear categoría
        </button>
      </form>
    </section>
  );
}
