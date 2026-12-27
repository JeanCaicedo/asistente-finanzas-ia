import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { Icon } from "../components/Icon";
import { errorText, FormError, Money } from "../components/ui";
import { humanizeAnswer } from "../lib/format";
import type { ChatAnswer } from "../types";

interface Msg {
  role: "user" | "bot" | "error";
  text: string; // en un error, la pregunta que quedó sin respuesta
  error?: string;
  answer?: ChatAnswer;
}

const SUGGESTIONS = [
  "¿Cuánto gasté en comida este mes?",
  "¿Cuál fue mi neto el mes pasado?",
  "¿Puedo permitirme un gasto de 300 mil este mes?",
];

export default function Chat({ aiAvailable }: { aiAvailable: boolean }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages, busy]);

  async function send(question: string) {
    if (!question.trim() || busy) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setBusy(true);
    inputRef.current?.focus();
    try {
      const answer = await api.chat(question);
      setMessages((m) => [...m, { role: "bot", text: humanizeAnswer(answer.answer), answer }]);
    } catch (err) {
      const error = errorText(err, "No se pudo responder.");
      setMessages((m) => [...m, { role: "error", text: question, error }]);
    } finally {
      setBusy(false);
    }
  }

  // Vuelve a enviar la pregunta de un intento fallido, sin repetirla en la conversación.
  function retry(index: number) {
    setMessages((m) => m.filter((_, i) => i !== index && i !== index - 1));
    send(messages[index].text);
  }

  const suggestions = (
    <ul className="suggestions">
      {SUGGESTIONS.map((s) => (
        <li key={s}>
          <button onClick={() => send(s)} disabled={busy}>
            {s}
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="split">
      <section className="split-entry chat-aside">
        <h2>Prueba con</h2>
        {suggestions}
        <h2>Cómo responde</h2>
        <p className="hint">
          {aiAvailable
            ? "Las cifras se calculan con tus movimientos. La IA solo redacta la respuesta; si escribe un monto distinto, se muestra el texto calculado."
            : "Las cifras se calculan con tus movimientos y se muestran tal cual. No hay una IA conectada que redacte las respuestas."}
        </p>
        <p className="hint">
          {"Entiende un mes a la vez y montos como «5\u00a0millones» o «50\u00a0mil»."}
        </p>
      </section>

      <section className="split-main panel chat" aria-label="Conversación">
        <div className="chat-log" ref={logRef} aria-live="polite" tabIndex={0}>
          {messages.length === 0 && (
            <div className="empty-state">
              <Icon name="chat" size={28} />
              <p className="empty-title">¿Qué quieres saber de tus cuentas?</p>
              <p className="hint">
                Pregunta por una categoría, por el neto de un mes o si te alcanza para un gasto.
              </p>
              {/* En pantallas angostas la columna lateral queda debajo del chat */}
              {suggestions}
            </div>
          )}
          {messages.map((m, i) =>
            m.role === "user" ? (
              <p key={i} className="question">
                {m.text}
              </p>
            ) : m.role === "error" ? (
              <div key={i} className="answer">
                <FormError>{m.error!}</FormError>
                <button className="link-btn" onClick={() => retry(i)} disabled={busy}>
                  Volver a preguntar
                </button>
              </div>
            ) : (
              <Answer key={i} msg={m} />
            ),
          )}
          {busy && <p className="muted">Calculando…</p>}
        </div>

        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            ref={inputRef}
            aria-label="Tu pregunta"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="¿Cuánto gasté en transporte en noviembre?"
          />
          <button
            className="btn primary"
            type="submit"
            aria-label="Preguntar"
            disabled={busy || !input.trim()}
          >
            <span>Preguntar</span> <Icon name="send" size={18} />
          </button>
        </form>
      </section>
    </div>
  );
}

// Quién escribió la respuesta: nunca se le atribuye a la IA un texto que no redactó.
function authorship({ needs_input, degraded }: ChatAnswer): string {
  if (needs_input) return "Falta un dato para calcular";
  return degraded ? "Cálculo exacto, sin IA" : "Cifras calculadas, redacción de IA";
}

function Answer({ msg: { text, answer } }: { msg: Msg }) {
  return (
    <div className="answer">
      <p className="answer-text">{text}</p>
      {answer && answer.citations.length > 0 && (
        <dl className="sources">
          {answer.citations.map((c) => (
            <div key={c.label}>
              <dt>
                {humanizeAnswer(c.label)}
                {c.transaction_ids.length > 0 && (
                  <small>
                    {c.transaction_ids.length === 1
                      ? "1 movimiento"
                      : `${c.transaction_ids.length} movimientos`}
                  </small>
                )}
              </dt>
              <dd>{c.amount_minor != null && <Money minor={c.amount_minor} />}</dd>
            </div>
          ))}
        </dl>
      )}
      {answer && <p className="authorship">{authorship(answer)}</p>}
    </div>
  );
}
