// Primitivas de UI compartidas: tema (claro/oscuro), avisos, diálogos (confirmación y monto)
// y las piezas pequeñas que repiten todas las páginas.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { currentYearMonth, formatMoney, formatMonth, hasCents, shiftMonth } from "../lib/format";
import { ApiRequestError } from "../api/client";
import { Icon, type IconName } from "./Icon";

/* ---------------------------------- Tema ---------------------------------- */

export type Theme = "light" | "dark";

interface ThemeCtx {
  theme: Theme;
  toggle: () => void;
}
const ThemeContext = createContext<ThemeCtx>({ theme: "dark", toggle: () => {} });
export const useTheme = () => useContext(ThemeContext);

function readInitialTheme(): Theme {
  const attr = document.documentElement.getAttribute("data-theme");
  return attr === "light" ? "light" : "dark";
}

/* --------------------------------- Toasts --------------------------------- */

type ToastKind = "success" | "error" | "info";
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}
const ToastContext = createContext<(message: string, kind?: ToastKind) => void>(() => {});
export const useToast = () => useContext(ToastContext);

/* ------------------------------- Confirmación ----------------------------- */

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
}
interface PromptOptions {
  title: string;
  message?: string;
  label?: string;
  placeholder?: string;
  confirmLabel?: string;
}
interface DialogCtx {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  prompt: (opts: PromptOptions) => Promise<string | null>;
}
const DialogContext = createContext<DialogCtx>({
  confirm: async () => false,
  prompt: async () => null,
});
export const useConfirm = () => useContext(DialogContext).confirm;
export const usePrompt = () => useContext(DialogContext).prompt;

/* ----------------------------- Proveedor único ---------------------------- */

type DialogState =
  | { kind: "confirm"; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: "prompt"; opts: PromptOptions; resolve: (v: string | null) => void }
  | null;

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [promptValue, setPromptValue] = useState("");
  const nextId = useRef(1);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* almacenamiento no disponible */
    }
  }, [theme]);

  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);

  const pushToast = useCallback((message: string, kind: ToastKind = "info") => {
    const id = nextId.current++;
    setToasts((list) => [...list, { id, kind, message }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4200);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => setDialog({ kind: "confirm", opts, resolve })),
    [],
  );
  const prompt = useCallback(
    (opts: PromptOptions) =>
      new Promise<string | null>((resolve) => {
        setPromptValue("");
        setDialog({ kind: "prompt", opts, resolve });
      }),
    [],
  );

  const closeDialog = useCallback(
    (result: boolean | string | null) => {
      if (!dialog) return;
      if (dialog.kind === "confirm") dialog.resolve(result as boolean);
      else dialog.resolve(result as string | null);
      dialogRef.current?.close();
      setDialog(null);
    },
    [dialog],
  );

  const dismiss = () => closeDialog(dialog?.kind === "confirm" ? false : null);

  // El <dialog> nativo ya retiene el foco y lo devuelve al cerrar.
  useEffect(() => {
    if (dialog) dialogRef.current?.showModal();
  }, [dialog]);

  const dialogApi = useMemo(() => ({ confirm, prompt }), [confirm, prompt]);
  const themeApi = useMemo(() => ({ theme, toggle }), [theme, toggle]);

  const toastIcon: Record<ToastKind, IconName> = {
    success: "check",
    error: "alert",
    info: "info",
  };

  return (
    <ThemeContext.Provider value={themeApi}>
      <ToastContext.Provider value={pushToast}>
        <DialogContext.Provider value={dialogApi}>
          {children}

          {/* Toasts */}
          <div className="toast-stack" role="status" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.kind}`}>
                <Icon name={toastIcon[t.kind]} size={18} />
                <span>{t.message}</span>
              </div>
            ))}
          </div>

          {dialog && (
            <dialog
              ref={dialogRef}
              className="modal"
              aria-labelledby="dialog-title"
              onCancel={(e) => {
                e.preventDefault();
                dismiss();
              }}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) dismiss();
              }}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  closeDialog(dialog.kind === "confirm" ? true : promptValue);
                }}
              >
                <h2 id="dialog-title">{dialog.opts.title}</h2>
                {dialog.opts.message && <p>{dialog.opts.message}</p>}
                {dialog.kind === "prompt" && (
                  <Field label={dialog.opts.label ?? dialog.opts.title}>
                    <MoneyInput
                      value={promptValue}
                      placeholder={dialog.opts.placeholder}
                      onChange={setPromptValue}
                    />
                  </Field>
                )}
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={dismiss}>
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className={`btn ${
                      dialog.kind === "confirm" && dialog.opts.danger ? "danger-solid" : "primary"
                    }`}
                  >
                    {dialog.opts.confirmLabel ?? "Aceptar"}
                  </button>
                </div>
              </form>
            </dialog>
          )}
        </DialogContext.Provider>
      </ToastContext.Provider>
    </ThemeContext.Provider>
  );
}

/* --------------------------- Componentes de apoyo ------------------------- */

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <button
      className="icon-btn"
      onClick={toggle}
      title={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      aria-label={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
    </button>
  );
}

export function Skeleton({
  height = 16,
  width = "100%",
  radius = 8,
  style,
}: {
  height?: number | string;
  width?: number | string;
  radius?: number;
  style?: React.CSSProperties;
}) {
  return <span className="skeleton" style={{ height, width, borderRadius: radius, ...style }} />;
}

export function EmptyState({
  icon = "info",
  title,
  hint,
}: {
  icon?: IconName;
  title: string;
  hint?: string;
}) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={28} />
      <p className="empty-title">{title}</p>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="empty-state" role="alert">
      <Icon name="alert" size={28} />
      <p className="empty-title">{message}</p>
      <p className="hint">Revisa que el servidor esté encendido y vuelve a intentarlo.</p>
      <button className="btn" onClick={onRetry}>
        <Icon name="reload" size={16} /> Reintentar
      </button>
    </div>
  );
}

export function FormError({ children }: { children: string }) {
  if (!children) return null;
  return (
    <p className="error-msg" role="alert">
      <Icon name="alert" size={16} /> {children}
    </p>
  );
}

export function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiRequestError ? err.message : fallback;
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function MoneyInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <span className="money-input">
      <span aria-hidden="true">$</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode="decimal"
        autoComplete="off"
      />
    </span>
  );
}

// Dinero con los céntimos en segundo plano: están, pero no compiten con los pesos.
export function Money({
  minor,
  currency = "COP",
  cents = hasCents(minor, currency),
}: {
  minor: number;
  currency?: string;
  cents?: boolean;
}) {
  const [major, rest] = formatMoney(minor, currency, cents).split(",");
  return (
    <span className="money">
      {major}
      {rest != null && <small>,{rest}</small>}
    </span>
  );
}

export function MonthPicker({
  value,
  onChange,
  allowAll,
}: {
  value: string; // "" = todos los meses (solo con `allowAll`)
  onChange: (yearMonth: string) => void;
  allowAll?: boolean;
}) {
  return (
    <div className="month-picker" role="group" aria-label="Mes">
      {value && (
        <button
          type="button"
          className="icon-btn"
          aria-label="Mes anterior"
          onClick={() => onChange(shiftMonth(value, -1))}
        >
          <Icon name="left" size={18} />
        </button>
      )}
      <strong aria-live="polite">{value ? formatMonth(value) : "Todos los meses"}</strong>
      {value && (
        <button
          type="button"
          className="icon-btn"
          aria-label="Mes siguiente"
          onClick={() => onChange(shiftMonth(value, 1))}
        >
          <Icon name="right" size={18} />
        </button>
      )}
      {allowAll && (
        <button
          type="button"
          className="link-btn"
          onClick={() => onChange(value ? "" : currentYearMonth())}
        >
          {value ? "Ver todos" : "Ver un mes"}
        </button>
      )}
    </div>
  );
}
