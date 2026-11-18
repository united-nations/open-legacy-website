import assert from "node:assert/strict";
import { dashboards, verifyDownload } from "./interactions.mjs";
const visible = (l) => l.filter({ visible: true });
export async function exerciseExtra(
  outerPage,
  { baseUrl = "https://open.un.org", navigate, onStep = () => {} } = {},
) {
  let target = outerPage;
  const page = new Proxy(outerPage, {
    get(o, k) {
      if (k === "goto")
        return async (u, opts) => {
          if (navigate) {
            target = await navigate(u, outerPage);
            return;
          }
          target = outerPage;
          return outerPage.goto(u, opts);
        };
      const src = [
        "setViewportSize",
        "waitForTimeout",
        "waitForEvent",
        "mouse",
        "keyboard",
      ].includes(k)
        ? outerPage
        : target;
      const v = src[k];
      return typeof v === "function" ? v.bind(src) : v;
    },
  });
  const evidence = [];
  async function step(n, f) {
    await f();
    evidence.push(n);
    console.log(n);
    await onStep(n, page);
  }
  const pause = () => page.waitForTimeout(500);
  for (const c of dashboards) {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto(baseUrl + c.path, {
      waitUntil: "networkidle",
      timeout: 90000,
    });
    await page.locator("#treemap-chart svg, #geo-chart svg").first().waitFor();
    await step(`${c.path}: desktop header submenus`, async () => {
      for (const label of [
        "UN System Financials",
        "UN Secretariat Financials",
        "More",
      ]) {
        let a = page.locator("header a.submenu").filter({ hasText: label });
        await a.click();
        assert.ok(await a.locator("..").locator("ul").isVisible());
        await a.click();
      }
    });
    if (await page.locator("#treemap-chart svg").count()) {
      await step(`${c.path}: treemap drilldown`, async () => {
        let before = await page.locator("#treemap-chart svg").innerHTML();
        await page
          .locator('#treemap-chart svg g[style*="cursor: pointer"] rect')
          .first()
          .click();
        await pause();
        assert.notEqual(
          await page.locator("#treemap-chart svg").innerHTML(),
          before,
        );
      });
    } else {
      await step(`${c.path}: map tooltip and country drilldown`, async () => {
        await page
          .locator('#geo-chart svg path[fill="#5f3526"]')
          .first()
          .click();
        let tip = visible(
          page.locator("#geo-chart .google-visualization-tooltip"),
        );
        await tip.waitFor();
        assert.ok((await tip.innerText()).length > 20);
        const country = await tip
          .locator(".google-visualization-tooltip-item")
          .first()
          .innerText();
        await tip.locator(".google-visualization-tooltip-item").first().click();
        await pause();
        assert.ok(
          (
            await page.locator("#financial-widget-wrapper").innerText()
          ).includes(country),
        );
      });
    }
    await page.goto(baseUrl + c.path, {
      waitUntil: "networkidle",
      timeout: 90000,
    });
    await page.locator("#treemap-chart svg, #geo-chart svg").first().waitFor();
    await step(`${c.path}: entity information popup`, async () => {
      const b = visible(
        page.locator('button[id^="entity-info-"]:enabled'),
      ).first();
      const before = await page.locator("body").innerText();
      await b.click();
      await pause();
      assert.notEqual(await page.locator("body").innerText(), before);
      await page
        .locator("#financial-widget-wrapper button:has(> i.fa-times)")
        .click();
    });
    await step(`${c.path}: table pagination`, async () => {
      const before = await page
        .locator("#financial-widget-wrapper")
        .innerText();
      await visible(
        page.locator("#financial-widget-wrapper button:has(i.fa-chevron-down)"),
      )
        .last()
        .click();
      await pause();
      assert.notEqual(
        await page.locator("#financial-widget-wrapper").innerText(),
        before,
      );
    });
    await step(`${c.path}: color legend`, async () => {
      const legend = visible(
        page
          .locator("div.group")
          .filter({ hasText: "What do colors represent?" }),
      ).last();
      await legend.hover();
      assert.ok(await legend.locator(".group-hover\\:block").isVisible());
      await page.mouse.move(1, 1);
    });
    await step(`${c.path}: financial footnotes`, async () => {
      await page
        .getByText("Footnotes", { exact: true })
        .locator("button")
        .click();
      await page.locator("ol li").first().waitFor();
      assert.equal(await page.locator("ol li").count(), 7);
      await page.locator("button:has(> i.fa-close)").click();
    });
    for (const selection of [false, true]) {
      if (selection) {
        const filter = page
          .locator(".top-filters-wrapper .toggle-filter")
          .last();
        await filter.click();
        await page
          .getByLabel(c.path.includes("secretariat") ? "OCHA" : "WFP", {
            exact: true,
          })
          .check();
        await pause();
        await filter.click();
        await pause();
      }
      await step(
        `${c.path}: ${selection ? "selection" : "yearly"} CSV download`,
        async () => {
          await page
            .getByRole("button", { name: "Download data", exact: true })
            .click();
          let modal = page.locator(".downloading-data-modal");
          const action = modal.getByRole("button", {
            name: selection ? /Selection only/ : /Yearly dataset/,
          });
          await action.waitFor();
          assert.ok(
            await action.isEnabled(),
            "CSV selection has rows: " + (await modal.innerText()),
          );
          const [d] = await Promise.all([
            page.waitForEvent("download", { timeout: 30000 }),
            action.click(),
          ]);
          await verifyDownload(
            d,
            c.path.split("/")[1] +
              "-" +
              c.path.split("/")[2] +
              "-" +
              (selection ? "selection" : "yearly") +
              ".csv",
          );
          if (await modal.isVisible())
            await page
              .getByRole("button", { name: "Download data", exact: true })
              .click();
        },
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await step(`${c.path}: mobile header menu`, async () => {
      const menu = page.locator("#main-menu");
      await page.locator("header a:has(i.fa-bars)").click();
      assert.ok(await menu.isVisible()); // Original Drupal once() permits opening only once; preserve that existing behavior.
      await page.locator("header a:has(i.fa-bars)").click();
      assert.ok(await menu.isVisible());
    });
  }
  return evidence;
}
