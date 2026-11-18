const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
import { exercise } from "../tests/interactions.mjs";
import { exerciseExtra } from "../tests/extra-interactions.mjs";
import fs from "node:fs";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  recordHar: {
    path: new URL("../capture/interactions.har", import.meta.url).pathname,
    content: "embed",
    mode: "full",
  },
  acceptDownloads: true,
});
const page = await context.newPage();
page.setDefaultTimeout(10000);
try {
  const evidence = await exercise(page, {
    onStep: (name) => console.log(name),
  });
  evidence.push(...(await exerciseExtra(page)));
  fs.writeFileSync(
    new URL("../capture/live-interactions.json", import.meta.url),
    JSON.stringify(evidence, null, 2) + "\n",
  );
} finally {
  await context.close();
  await browser.close();
}
