import { useEffect, useState } from "react";
import { api, DEMO } from "./api/client";
import { DemoNotice } from "./components/DemoNotice";
import { Icon, Logo, type IconName } from "./components/Icon";
import { ThemeToggle } from "./components/ui";
import { currentYearMonth, formatMonth } from "./lib/format";
import Dashboard from "./pages/Dashboard";
import Transactions from "./pages/Transactions";
import Budgets from "./pages/Budgets";
import ImportPage from "./pages/ImportPage";
import Chat from "./pages/Chat";

type Tab = "dashboard" | "transactions" | "budgets" | "import" | "chat";

const TABS: { id: Tab; label: string; short?: string; icon: IconName; title: string }[] = [
  {
    id: "dashboard",
    label: "Resumen",
    icon: "summary",
    title: `Resumen de ${formatMonth(currentYearMonth())}`,
  },
  { id: "transactions", label: "Movimientos", icon: "transactions", title: "Movimientos" },
  {
    id: "budgets",
    label: "Presupuestos y metas",
    short: "Metas",
    icon: "budgets",
    title: "Presupuestos y metas",
  },
  { id: "import", label: "Importar", icon: "import", title: "Importar movimientos" },
  { id: "chat", label: "Chat", icon: "chat", title: "Pregunta por tus cuentas" },
];

type AiMode = "checking" | "on" | "off" | "offline";

const AI_MODE: Record<AiMode, string> = {
  checking: "Conectando…",
  on: "Con redacción de IA",
  off: "Cálculo exacto, sin IA",
  offline: "Sin conexión con el servidor",
};

export default function App() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [aiMode, setAiMode] = useState<AiMode>("checking");

  // Se consulta en cada sección: así el aviso se corrige solo si el servidor cae o vuelve.
  useEffect(() => {
    api
      .health()
      .then((h) => setAiMode(h.ai_available ? "on" : "off"))
      .catch(() => setAiMode("offline"));
  }, [tab]);

  const active = TABS.find((t) => t.id === tab)!;

  useEffect(() => {
    document.title = `${active.title} · Asistente de Finanzas IA`;
    window.scrollTo(0, 0);
  }, [active.title]);

  return (
    <div className="app">
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <aside className="sidebar">
        <div className="brand">
          <Logo size={34} />
          <span>
            Asistente
            <br />
            de Finanzas
          </span>
        </div>

        <nav className="nav" aria-label="Secciones">
          {TABS.map((t) => (
            <button
              key={t.id}
              className="nav-item"
              aria-current={tab === t.id ? "page" : undefined}
              aria-label={t.label}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} size={20} />
              <span className={t.short && "nav-long"}>{t.label}</span>
              {t.short && <span className="nav-short">{t.short}</span>}
            </button>
          ))}
        </nav>

        <p className="ai-mode">{AI_MODE[aiMode]}</p>
      </aside>

      <main className={`content page-${tab}`} id="contenido" tabIndex={-1} key={tab}>
        <header className="page-head">
          <h1>{active.title}</h1>
          <ThemeToggle />
        </header>
        {DEMO && <DemoNotice />}
        {tab === "dashboard" && <Dashboard />}
        {tab === "transactions" && <Transactions />}
        {tab === "budgets" && <Budgets />}
        {tab === "import" && <ImportPage />}
        {tab === "chat" && <Chat aiAvailable={aiMode === "on"} />}
      </main>
    </div>
  );
}
