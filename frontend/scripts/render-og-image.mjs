// Renders scripts/og-image.html to public/og-image.png (1200×630) with headless Chrome.
//   node frontend/scripts/render-og-image.mjs
// Set CHROME_PATH if Chrome isn't in a standard location.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = pathToFileURL(resolve(here, "og-image.html")).href;
const output = resolve(here, "../public/og-image.png");

const candidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const chrome = candidates.find((p) => existsSync(p));
if (!chrome) throw new Error("Chrome not found; set CHROME_PATH.");

execFileSync(chrome, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--allow-file-access-from-files",
  "--force-device-scale-factor=1",
  "--window-size=1200,630",
  // Gives the Google Fonts time to load before the screenshot.
  "--virtual-time-budget=8000",
  `--screenshot=${output}`,
  source,
], { stdio: "inherit" });

console.log(`Wrote ${output}`);
