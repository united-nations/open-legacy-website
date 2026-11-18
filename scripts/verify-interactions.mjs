import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
import { exercise } from "../tests/interactions.mjs";
import { exerciseExtra } from "../tests/extra-interactions.mjs";
const archiveBytes = fs.readFileSync(
  new URL("../site/open-un-org.wacz", import.meta.url),
);
const archiveSha256 = createHash("sha256").update(archiveBytes).digest("hex");
const archiveUrl = process.env.ARCHIVE_URL || "http://127.0.0.1:8777";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ acceptDownloads: true });
const blocked = [],
  errors = [];
await context.route("**/*", (route) => {
  const url = route.request().url();
  if (
    !url.startsWith(archiveUrl.replace(/\/$/, "") + "/") &&
    !url.startsWith("blob:") &&
    !url.startsWith("data:")
  ) {
    blocked.push(url);
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.on("pageerror", (e) => errors.push(e.message));
async function navigate(url, outer) {
  await outer.goto(
    archiveUrl.replace(/\/$/, "") + "/?url=" + encodeURIComponent(url),
    { waitUntil: "domcontentloaded", timeout: 90000 },
  );
  for (let i = 0; i < 240; i++) {
    const f = outer
      .frames()
      .find(
        (f) =>
          f.url().includes("/replay/w/") &&
          f.url().includes("/https://open.un.org"),
      );
    if (f && (await f.locator("#treemap-chart svg, #geo-chart svg").count()))
      return f;
    await outer.waitForTimeout(250);
  }
  console.error(
    JSON.stringify(
      {
        blocked,
        errors,
        frames: await Promise.all(
          outer.frames().map(async (f) => ({
            url: f.url(),
            body: await f
              .locator("body")
              .innerText()
              .catch((e) => e.message),
            charts: await f
              .locator('svg[aria-label=\"A chart.\"]')
              .count()
              .catch(() => -1),
          })),
        ),
      },
      null,
      2,
    ),
  );
  throw Error("Archived chart frame failed to load: " + url);
}
try {
  const evidence = await exercise(page, {
    navigate,
    onStep: (n) => console.log(n),
  });
  if (process.env.EXTRA !== "0")
    evidence.push(...(await exerciseExtra(page, { navigate })));
  assert.deepEqual(blocked, [], "Archive must not depend on live network");
  assert.deepEqual(errors, [], "No page errors");
  fs.writeFileSync(
    new URL("../capture/offline-interactions.json", import.meta.url),
    JSON.stringify(
      {
        archiveSha256,
        verifiedAt: new Date().toISOString(),
        evidence,
        blocked,
        errors,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`${evidence.length} offline interaction checks passed.`);
} finally {
  await context.close();
  await browser.close();
}
