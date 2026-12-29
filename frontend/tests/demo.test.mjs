import assert from "node:assert/strict";
import { test } from "node:test";
import { demoFetch, isWaking } from "../src/api/demo.ts";

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("la demo espera al servidor, no repite los cambios y sí las consultas", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let up = false;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    if (!up) throw new TypeError("Failed to fetch");
    return new Response("{}");
  };
  const sent = (call) => calls.filter((c) => c === call).length;

  // Dos peticiones a la vez con el servidor dormido: una sola espera y ningún error.
  const first = Promise.all([demoFetch("", "/goals", {}), demoFetch("", "/budgets", {})]);
  await flush();
  assert.equal(isWaking(), false);
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(isWaking(), true);
  assert.deepEqual(calls, ["GET /status", "GET /status"]);

  up = true;
  t.mock.timers.tick(3000);
  assert.deepEqual((await first).map((r) => r.status), [200, 200]);
  assert.equal(isWaking(), false);

  // Se cae a mitad de la visita: el cambio falla y se avisa; la consulta espera y sale.
  up = false;
  await assert.rejects(demoFetch("", "/goals", { method: "POST" }));
  assert.equal(sent("POST /goals"), 1);
  const later = demoFetch("", "/goals", {});
  await flush();
  up = true;
  t.mock.timers.tick(3000);
  assert.equal((await later).status, 200);
});
