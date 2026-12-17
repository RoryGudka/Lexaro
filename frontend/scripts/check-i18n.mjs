#!/usr/bin/env node
// Verifies every locale file has exactly the keys of en.json, the same {placeholders} per key,
// and no empty strings. Exits non-zero on any mismatch. Run with `npm run i18n:check`.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "app", "_i18n", "locales");
const EXPECTED = ["en", "es", "fr", "de", "it", "pt", "ru", "tr", "ja", "ko", "zh-Hans", "zh-Hant", "vi", "id"];

const read = (locale) => {
  const file = join(dir, `${locale}.json`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${locale}.json: ${error.message}`);
  }
};

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

const problems = [];
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
for (const locale of EXPECTED) if (!files.includes(locale)) problems.push(`missing locale file ${locale}.json`);
for (const locale of files) if (!EXPECTED.includes(locale)) problems.push(`unexpected locale file ${locale}.json`);

let reference;
try {
  reference = read("en");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const refKeys = Object.keys(reference);

for (const key of refKeys) {
  if (key.endsWith("_one") && !(`${key.slice(0, -4)}_other` in reference)) problems.push(`en: ${key} has no _other form`);
}

for (const locale of EXPECTED.filter((l) => l !== "en" && files.includes(l))) {
  let messages;
  try {
    messages = read(locale);
  } catch (error) {
    problems.push(error.message);
    continue;
  }
  for (const key of refKeys) {
    if (!(key in messages)) {
      problems.push(`${locale}: missing key ${key}`);
      continue;
    }
    const value = messages[key];
    if (typeof value !== "string" || !value.trim()) {
      problems.push(`${locale}: ${key} is empty or not a string`);
      continue;
    }
    if (placeholders(value) !== placeholders(reference[key])) {
      problems.push(`${locale}: ${key} placeholders {${placeholders(value)}} != en {${placeholders(reference[key])}}`);
    }
  }
  for (const key of Object.keys(messages)) if (!(key in reference)) problems.push(`${locale}: extra key ${key}`);
}

if (problems.length) {
  console.error(`i18n check failed (${problems.length} problem${problems.length === 1 ? "" : "s"}):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`i18n check passed: ${EXPECTED.length} locales x ${refKeys.length} keys.`);
