import type { BudgetStatus, GoalStatus, Transaction } from "../types";

const BUDGET_LABELS: Record<BudgetStatus, string> = {
  ok: "Dentro del límite",
  near: "Cerca del límite",
  exceeded: "Excedido",
};

const GOAL_LABELS: Record<GoalStatus, string> = {
  in_progress: "En progreso",
  reached: "Alcanzada",
  overdue: "Vencida",
};

export function StatusBadge({ status }: { status: BudgetStatus | GoalStatus }) {
  const label = { ...BUDGET_LABELS, ...GOAL_LABELS }[status];
  return <span className={`badge ${status}`}>{label}</span>;
}

// Dice quién propuso la categoría. El backend marca como `ai_suggested` también las que salen
// de palabras clave; esas llegan sin confianza y no se le atribuyen a la IA.
export function CategoryNote({ tx }: { tx: Transaction }) {
  if (tx.category_status !== "ai_suggested") return null;
  return (
    <span className="category-note">
      {tx.ai_confidence == null
        ? "Categoría sugerida por palabra clave"
        : `Categoría sugerida por IA, ${Math.round(tx.ai_confidence * 100)}\u00a0% de confianza`}
    </span>
  );
}
