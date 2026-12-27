import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatDate,
  formatMillions,
  formatMoney,
  humanizeAnswer,
  moneyTicks,
  shiftMonth,
  toMinor,
} from "../src/lib/format.ts";

// Los espacios de las cifras son duros para que "$" no quede suelto al final de una línea.
const plain = (text) => text.replaceAll("\u00a0", " ");

test("formatMoney omite los céntimos solo si son cero", () => {
  assert.equal(plain(formatMoney(247403280)), "$ 2.474.032,80");
  assert.equal(plain(formatMoney(350000000)), "$ 3.500.000");
  assert.equal(plain(formatMoney(120000)), "$ 1.200");
  assert.equal(plain(formatMoney(4500000, "COP", true)), "$ 45.000,00");
  assert.equal(plain(formatMoney(-4550)), "\u2212$ 45,50");
  assert.equal(plain(formatMoney(150000, "USD")), "1.500 USD");
});

test("fechas y meses en español, sin correr el día ni el año", () => {
  assert.equal(formatDate("2026-12-03"), "3 dic 2026");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
});

test("humanizeAnswer cambia la escritura, no la cifra", () => {
  assert.equal(
    plain(humanizeAnswer("Gasto en Comida en 2026-11: 143.099,99 COP.")),
    "Gasto en Comida en noviembre de 2026: $ 143.099,99.",
  );
  assert.equal(
    plain(humanizeAnswer("neto (2026-12): -1.500,00 COP")),
    "neto (diciembre de 2026): \u2212$ 1.500",
  );
  assert.equal(humanizeAnswer("El 2026-12-03 no cambia"), "El 2026-12-03 no cambia");
});

test("moneyTicks da marcas redondas que cubren los datos", () => {
  assert.deepEqual(moneyTicks(0, 350000000), [0, 100000000, 200000000, 300000000, 400000000]);
  assert.deepEqual(moneyTicks(0, 0), [0]);
  const ticks = moneyTicks(-30000000, 120000000);
  assert.ok(ticks[0] <= -30000000 && ticks.at(-1) >= 120000000 && ticks.includes(0));
  assert.equal(plain(formatMillions(250000000)), "$ 2,5 M");
});

test("toMinor entiende la escritura colombiana", () => {
  assert.equal(toMinor("50.000"), 5000000);
  assert.equal(toMinor("$ 1.234.567,50"), 123456750);
  assert.equal(toMinor("0"), null);
});
