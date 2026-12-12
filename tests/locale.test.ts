import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLocale, resolveLocale } from "../src/lib/locale";

test("parseLocale accepts only supported locales", () => {
  assert.equal(parseLocale("ru"), "ru");
  assert.equal(parseLocale(" EN "), "en");
  assert.equal(parseLocale("de"), undefined);
  assert.equal(parseLocale(null), undefined);
});

test("a saved choice wins over the browser language", () => {
  assert.equal(resolveLocale("en", "ru-RU,ru;q=0.9"), "en");
  assert.equal(resolveLocale("ru", "en-US"), "ru");
});

test("without a saved choice the browser's preferred supported language is used", () => {
  assert.equal(resolveLocale(undefined, "ru-RU,ru;q=0.9,en;q=0.8"), "ru");
  assert.equal(resolveLocale(undefined, "de-DE,de;q=0.9,ru;q=0.8,en;q=0.7"), "ru");
  assert.equal(resolveLocale(undefined, "en;q=0.5,ru;q=0.9"), "ru");
  assert.equal(resolveLocale(undefined, "de-DE"), "en");
  assert.equal(resolveLocale("xx", null), "en");
});
