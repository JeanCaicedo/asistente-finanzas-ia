import { useRef, useState } from "react";
import { api, DEMO } from "../api/client";
import { Icon } from "../components/Icon";
import { errorText, FormError, Money, useToast } from "../components/ui";
import { currentYearMonth, formatDate, hasCents } from "../lib/format";
import type { ImportPreview, ImportResult, TxType } from "../types";

const MAPPING = [
  ["Fecha", "date"],
  ["Descripción", "description"],
  ["Monto", "amount"],
  ["Tipo", "type"],
] as const;

// El backend cuenta las filas de datos desde 0; -1 es un problema del archivo entero.
function rowIssue({ row_index, reason }: { row_index: number; reason: string }): string {
  return row_index < 0 ? reason : `Fila ${row_index + 1}: ${reason}`;
}

// Para probar la importación en la demo sin usar un archivo propio.
function sampleFile(): File {
  const ym = currentYearMonth();
  const lines = [
    "fecha;descripción;monto",
    `${ym}-01;Venta de una bicicleta usada;420.000`,
    `${ym}-01;Mercado de la semana;-186.400`,
    `${ym}-01;Pasajes de bus;-24.000`,
    `${ym}-01;Libros para el curso;-78.900`,
    `${ym}-32;Fila con una fecha que no existe;-10.000`,
  ];
  return new File([lines.join("\n")], "ejemplo.csv", { type: "text/csv" });
}

export default function ImportPage() {
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  async function readFile(file: File | undefined) {
    if (!file) return;
    setError("");
    setResult(null);
    setFileName(file.name);
    setBusy(true);
    try {
      setPreview(await api.importPreview(file));
    } catch (err) {
      setError(errorText(err, "No se pudo leer el archivo."));
      setPreview(null);
    } finally {
      setBusy(false);
      // Permite volver a elegir el mismo archivo después de corregirlo.
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.importCommit(preview.valid_rows, skipDuplicates);
      setResult(res);
      setPreview(null);
      setFileName("");
      toast("Importación completada.", "success");
    } catch (err) {
      setError(errorText(err, "No se pudo importar."));
    } finally {
      setBusy(false);
    }
  }

  function setRowType(position: number, type: TxType) {
    if (!preview) return;
    const valid_rows = preview.valid_rows.map((r, i) => (i === position ? { ...r, type } : r));
    setPreview({ ...preview, valid_rows });
  }

  const dupIndexes = new Set((preview?.possible_duplicates ?? []).map((d) => d.row_index));
  const cents = preview?.valid_rows.some((r) => hasCents(r.amount_minor, r.currency));

  return (
    <div className="split">
      <section className="split-entry">
        <h2>Archivo</h2>
        <label className={`file-drop ${fileName ? "filled" : ""}`} aria-busy={busy}>
          <Icon name={fileName ? "file" : "import"} size={24} />
          <span>
            <strong>{fileName || "Elige o arrastra un archivo"}</strong>
            <small>
              {busy ? "Procesando…" : fileName ? "Elegir otro archivo" : "CSV o Excel (.xlsx)"}
            </small>
          </span>
          <input ref={inputRef} type="file" accept=".csv,.xlsx" onChange={(e) => readFile(e.target.files?.[0])} disabled={busy} />
        </label>
        {DEMO && (
          <p className="hint">
            En la demo, hasta 500 filas y 100 KB.{" "}
            <button className="link-btn" onClick={() => readFile(sampleFile())} disabled={busy}>
              Probar con un archivo de ejemplo
            </button>
          </p>
        )}
        <FormError>{error}</FormError>

        <div role="status">
          {preview && (
            <>
              <dl className="tally">
                <div>
                  <dt>Filas listas</dt>
                  <dd>{preview.valid_rows.length}</dd>
                </div>
                <div>
                  <dt>Posibles duplicados</dt>
                  <dd>{preview.possible_duplicates.length}</dd>
                </div>
                <div>
                  <dt>Con problemas</dt>
                  <dd className={preview.invalid_rows.length ? "negative" : ""}>
                    {preview.invalid_rows.length}
                  </dd>
                </div>
              </dl>
              {preview.invalid_rows.length > 0 && (
                <ul className="issues">
                  {preview.invalid_rows.map((r, i) => (
                    <li key={i}>{rowIssue(r)}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        {preview && preview.valid_rows.length > 0 && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
              />
              Omitir los duplicados
            </label>
            <button className="btn primary" onClick={commit} disabled={busy}>
              Confirmar importación
            </button>
          </>
        )}
      </section>

      <section className="split-main panel">
        {preview ? (
          <>
            <div className="panel-head">
              <h2>Revisa antes de guardar</h2>
              <p className="mapping">
                Columnas usadas:{" "}
                {MAPPING.map(([label, key]) => (
                  <span key={key}>
                    {label} <code>{preview.proposed_mapping[key] ?? "no viene"}</code>
                  </span>
                ))}
              </p>
            </div>
            {preview.valid_rows.length === 0 ? (
              <p className="hint">
                Ninguna fila se puede importar. Columnas del archivo: {preview.columns.join(", ")}.
              </p>
            ) : (
              <table className="ledger import-table">
                <thead>
                  <tr>
                    <th className="num">Fila</th>
                    <th>Fecha</th>
                    <th>Descripción</th>
                    <th>Tipo</th>
                    <th className="num">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.valid_rows.map((r, i) => (
                    <tr key={i}>
                      <td className="num row-n">{r.row_index != null && r.row_index + 1}</td>
                      <td className="date">{formatDate(r.date)}</td>
                      <td className="desc">
                        {r.description || <span className="muted">Sin descripción</span>}
                        {r.row_index != null && dupIndexes.has(r.row_index) && (
                          <span className="badge near">Posible duplicado</span>
                        )}
                      </td>
                      <td className="cat">
                        <select
                          className="quiet"
                          aria-label={`Tipo de la fila ${(r.row_index ?? i) + 1}`}
                          value={r.type}
                          onChange={(e) => setRowType(i, e.target.value as TxType)}
                        >
                          <option value="expense">Gasto</option>
                          <option value="income">Ingreso</option>
                        </select>
                      </td>
                      <td className={`num amount ${r.type}`}>
                        {r.type === "income" ? "+" : "\u2212"}{" "}
                        <Money minor={r.amount_minor} currency={r.currency} cents={cents} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : result ? (
          <div className="import-result">
            <Icon name="check" size={28} />
            <h2>
              {result.created_count === 1
                ? "Se agregó 1 movimiento"
                : `Se agregaron ${result.created_count} movimientos`}
            </h2>
            {result.skipped_count > 0 && (
              <>
                <p className="hint">Filas que no se importaron:</p>
                <ul className="issues">
                  {result.skipped.map((s, i) => (
                    <li key={i}>{rowIssue(s)}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : (
          <ImportGuide />
        )}
      </section>
    </div>
  );
}

function ImportGuide() {
  return (
    <>
      <div className="panel-head">
        <h2>Cómo debe venir el archivo</h2>
        <p>Una fila por movimiento y los títulos en la primera fila. Por ejemplo:</p>
      </div>
      <table className="ledger sample">
        <thead>
          <tr>
            <th>fecha</th>
            <th>descripción</th>
            <th className="num">monto</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>01/12/2026</td>
            <td>Pago de nómina</td>
            <td className="num">3.500.000</td>
          </tr>
          <tr>
            <td>03/12/2026</td>
            <td>Mercado de la semana</td>
            <td className="num">-186.400</td>
          </tr>
          <tr>
            <td>04/12/2026</td>
            <td>Pasajes de bus</td>
            <td className="num">-24.000</td>
          </tr>
        </tbody>
      </table>
      <ul className="notes">
        <li>Si hay montos negativos, esos son gastos y los positivos, ingresos.</li>
        <li>Si todos son positivos, entran como gastos, salvo que haya una columna de tipo.</li>
        <li>Nada se guarda hasta que confirmes. Antes puedes cambiar el tipo de cada fila.</li>
      </ul>
    </>
  );
}
