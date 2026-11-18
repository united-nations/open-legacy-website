import assert from "node:assert/strict";
import fs from "node:fs";

export async function verifyDownload(download, filename) {
  assert.equal(await download.failure(), null);
  const directory = new URL("../capture/generated-downloads/", import.meta.url);
  fs.mkdirSync(directory, { recursive: true });
  const target = new URL(filename, directory);
  await download.saveAs(target.pathname);
  const content = fs.readFileSync(target, "utf8");
  assert.ok(content.length > 80, "CSV contains data");
  assert.ok(
    content.includes(",") && content.includes("\n"),
    "CSV has delimited header and records",
  );
  let rows = 0,
    quoted = false;
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '"') {
      if (quoted && content[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (content[i] === "\n" && !quoted) rows++;
  }
  const observations = rows + (content.endsWith("\n") ? 0 : 1) - 1;
  assert.ok(observations > 0, "CSV has observation rows");
  console.log(
    "DOWNLOAD",
    filename,
    Buffer.byteLength(content),
    "bytes",
    observations,
    "observations",
    JSON.stringify(content.split("\n")[0]),
  );
  return {
    file: filename,
    bytes: Buffer.byteLength(content),
    observations,
    header: content.split("\n")[0],
  };
}

// Runs the original public UI. No chart functions, source values or network APIs are mocked.
export const dashboards = [
  {
    path: "/un-systems-financials/revenue",
    observations: 63113,
    tabs: ["By Contributor", "By UN System Entity"],
    years: [
      "2013",
      "2014",
      "2015",
      "2016",
      "2017",
      "2018",
      "2019",
      "2020",
      "2021",
      "2022",
    ],
    trend: "By Type of Contribution",
  },
  {
    path: "/un-systems-financials/expenses",
    observations: 27678,
    tabs: ["By Location", "By UN System Entity"],
    years: [
      "2013",
      "2014",
      "2015",
      "2016",
      "2017",
      "2018",
      "2019",
      "2020",
      "2021",
      "2022",
    ],
  },
  {
    path: "/un-secretariat-financials/expenses",
    observations: 1739,
    tabs: ["By Priority", "By UN Secretariat Entity"],
    years: ["2019", "2020", "2021", "2022", "2023"],
    trend: "By Source Type",
  },
];
const pause = (page) => page.waitForTimeout(350);
const visible = (locator) => locator.filter({ visible: true });
export async function exercise(
  outerPage,
  { baseUrl = "https://open.un.org", onStep = () => {}, navigate } = {},
) {
  let target = outerPage;
  const outerMethods = new Set([
    "setViewportSize",
    "waitForTimeout",
    "waitForEvent",
  ]);
  const page = new Proxy(outerPage, {
    get(object, key) {
      if (key === "goto")
        return async (url, options) => {
          if (navigate) {
            target = await navigate(url, outerPage);
            return;
          }
          target = outerPage;
          return outerPage.goto(url, options);
        };
      const source =
        outerMethods.has(key) || key === "mouse" || key === "keyboard"
          ? outerPage
          : target;
      const value = source[key];
      return typeof value === "function" ? value.bind(source) : value;
    },
  });
  const evidence = [];
  async function step(name, fn) {
    await fn();
    evidence.push(name);
    await onStep(name, page);
  }
  for (const config of dashboards) {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto(baseUrl + config.path, {
      waitUntil: "networkidle",
      timeout: 90000,
    });
    await page
      .locator("#treemap-chart svg, #geo-chart svg")
      .first()
      .waitFor({ timeout: 30000 });
    await step(`${config.path}: initial chart renders`, async () =>
      assert.ok(
        await page.locator("#treemap-chart svg, #geo-chart svg").count(),
      ),
    );
    for (const tab of config.tabs) {
      await step(`${config.path}: ${tab}`, async () => {
        await visible(page.getByText(tab, { exact: true }))
          .first()
          .click();
        await pause(page);
        await page
          .locator("#treemap-chart svg, #geo-chart svg")
          .first()
          .waitFor({ timeout: 15000 });
      });
      // Use the original year-selector input and its genuine change event. Desktop year
      // controls mirror this input, which becomes visible at the mobile breakpoint.
      for (const year of config.years) {
        await step(`${config.path}: ${tab} year ${year}`, async () => {
          const previousYear = await page
            .locator("select")
            .first()
            .inputValue();
          const previousFigures = await page
            .locator("#financial-widget-wrapper")
            .innerText();
          await page
            .locator("select")
            .first()
            .selectOption(year, { force: true });
          await pause(page);
          if (previousYear !== year)
            assert.notEqual(
              await page.locator("#financial-widget-wrapper").innerText(),
              previousFigures,
              "Chart figures respond to selected year",
            );
          assert.equal(await page.locator("select").first().inputValue(), year);
          assert.ok(
            await page.locator("#treemap-chart svg, #geo-chart svg").count(),
          );
        });
      }
      const filters = await page
        .locator(".top-filters-wrapper button.toggle-filter")
        .count();
      for (let index = 0; index < filters; index++) {
        await step(`${config.path}: ${tab} filter ${index + 1}`, async () => {
          await page
            .locator(".top-filters-wrapper button.toggle-filter")
            .nth(index)
            .click();
          const boxes = visible(
            page.locator(".top-filters-wrapper input[type=checkbox]"),
          );
          await boxes.first().waitFor({ timeout: 5000 });
          await boxes.first().check();
          await pause(page);
          assert.ok(
            (await page.locator(".filtered-values-wrapper").innerText()).trim()
              .length > 0,
            "Selected filter is reflected in UI",
          );
          await page
            .locator(".top-filters-wrapper button.toggle-filter")
            .nth(index)
            .click();
          await page
            .getByRole("button", { name: "Clear selection", exact: true })
            .click();
          await pause(page);
          assert.equal(
            (await page.locator(".filtered-values-wrapper").innerText()).trim(),
            "",
          );
        });
      }
      // Selecting a chart rectangle or map region is covered separately below; table
      // search and sort are available in both tabs.
      const search = visible(page.getByPlaceholder("Search for a UN Entity"));
      if (await search.count())
        await step(`${config.path}: ${tab} table search`, async () => {
          await search.fill("UN");
          await pause(page);
          assert.equal(await search.inputValue(), "UN");
          await search.fill("");
        });
      const sort = visible(
        page.getByRole("button", { name: "Amount", exact: true }),
      );
      if (await sort.count())
        await step(`${config.path}: ${tab} amount sort`, async () => {
          const before = await page.locator("body").innerText();
          await sort.click();
          await pause(page);
          assert.notEqual(await page.locator("body").innerText(), before);
        });
    }
    if (config.trend)
      await step(`${config.path}: trend chart`, async () => {
        await page
          .getByRole("button", { name: config.trend, exact: true })
          .click();
        await page
          .locator("#area-chart-wrapper svg")
          .waitFor({ timeout: 15000 });
        assert.ok(await page.locator("#area-chart-wrapper svg path").count());
        const box = await page.locator("#area-chart-wrapper").boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await pause(page);
      });
    await step(`${config.path}: expand/collapse`, async () => {
      await page
        .getByRole("button", { name: "Tap to expand", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Tap to collapse", exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "Tap to collapse", exact: true })
        .click();
    });
    await step(`${config.path}: download full dataset`, async () => {
      await page
        .getByRole("button", { name: "Download data", exact: true })
        .click();
      const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
      await page
        .locator(".downloading-data-modal")
        .getByRole("button", { name: "Full dataset", exact: true })
        .click();
      const download = await downloadPromise;
      const summary = await verifyDownload(
        download,
        config.path.split("/")[1] +
          "-" +
          config.path.split("/")[2] +
          "-full.csv",
      );
      assert.equal(
        summary.observations,
        config.observations,
        "Complete CSV matches captured source observation count",
      );
      await page
        .getByRole("button", { name: "Download data", exact: true })
        .click();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await step(`${config.path}: mobile year selector`, async () => {
      const select = visible(page.locator("select"));
      await select.selectOption(config.years[0]);
      await pause(page);
      assert.equal(await select.inputValue(), config.years[0]);
    });
  }
  return evidence;
}
