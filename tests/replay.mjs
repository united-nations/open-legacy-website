import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {createHash} from "node:crypto";
import { pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const base = process.env.ARCHIVE_URL || "http://127.0.0.1:8777/";
const origin = new URL(base).origin;
const browser = await chromium.launch({ headless: true });
const blocked = [];
const failures = [];
const errors = [];
const httpErrors = [];
const summaries = [];
const inventory=JSON.parse(await fs.readFile(new URL("../capture/inventory.json",import.meta.url),"utf8"));
try {
 const routes = ["/", "/un-systems-financials/revenue", "/un-systems-financials/expenditure", "/un-secretariat-financials/expenditure", "/about-un-transparency-gateway", "/resources/un-system-financial-data-standards", "/resources/un-development-system-funding-compact", "/resources/un-development-system-financing-report", "/un-systems-financials/expenses", "/un-secretariat-financials/expenses"];
 for (const route of routes) {
 const context = await browser.newContext({viewport:{width:1440,height:1000}});
 // Route browser-context requests, including service-worker-owned fetches.
 // Anything that escapes the local archive fails closed.
 await context.route("**/*", async route => {
  const url=route.request().url();
  if (url.startsWith("http") && new URL(url).origin !== origin) {
   blocked.push(url); return route.abort("blockedbyclient");
  }
  await route.continue();
 });
 const page = await context.newPage();
 page.on("pageerror", error=>errors.push(error.message));
 page.on("response", response=>{if(response.status()>=400)httpErrors.push({url:response.url(),status:response.status()});});
 page.on("requestfailed", request=>failures.push({url:request.url(), error:request.failure()?.errorText}));

  const target="https://open.un.org"+route;
  await page.goto(base+"?url="+encodeURIComponent(target),{waitUntil:"domcontentloaded"});
  let frame;
  for(let tries=0;tries<120;tries++) {
   frame=page.frames().find(f=>f.url().includes("/replay/w/") && f.url().includes("/https://open.un.org"));
   if(frame && await frame.locator("body").count()) break;
   await page.waitForTimeout(500);
  }
  assert.ok(frame,`Replay frame loaded for ${route}`);
  const expectedFinalUrl=inventory.pages[route]?.finalUrl || target;
  const actualOriginalUrl=frame.url().slice(frame.url().indexOf("/https://open.un.org")+1);
  assert.ok([target,expectedFinalUrl].includes(actualOriginalUrl), `Cold start opens requested URL or its recorded redirect ${route}; actual: ${actualOriginalUrl}; expected: ${expectedFinalUrl}`);
  if (/financials/.test(route)) {
   await frame.locator('svg[aria-label="A chart."]').first().waitFor({state:"attached",timeout:30000});
  } else {
   await frame.locator("h1").first().waitFor({state:"attached",timeout:30000});
  }
  await page.waitForTimeout(1500);
  const summary=await frame.evaluate(()=>({title:document.title,text:document.body.innerText.slice(0,500),svg:document.querySelectorAll("svg[aria-label=\"A chart.\"]").length,canvas:document.querySelectorAll("canvas").length,selectors:document.querySelectorAll("select").length}));
  summaries.push({route,expectedFinalUrl,coldStart:true,frame:frame.url(),...summary});
  assert.ok(!summary.text.includes("Sorry, this URL was not found"),`Captured route ${route}`);
  if(/financials/.test(route)) assert.ok(summary.svg+summary.canvas>0,`Charts initialize for ${route}`);
  await page.screenshot({path:new URL(`../capture/replay-${route.replaceAll("/","_")||"home"}.png`,import.meta.url).pathname,fullPage:true});
  await context.close();
 }
 const sourceFailures = /https:\/\/(?:www\.googletagmanager\.com\/(?:gtag\/js|a[?])|cdn\.rollbar\.com\/rollbarjs\/|news\.un\.org\/feed\/subscribe\/en\/news\/all\/rss\.xml)/;
 const expectedFailure = failure => sourceFailures.test(failure.url)
  || (failure.error === "net::ERR_ABORTED" && (failure.url === base+"open-un-org.wacz" || failure.url.startsWith(base+"replay/")))
  || (failure.error === "csp" && /^https:\/\/open\.un\.org\//.test(failure.url));
 const unexpectedFailures = failures.filter(failure=>!expectedFailure(failure));
 // The viewer probes for a previously imported collection before creating it.
 const initialCollectionProbe = failure => failure.status === 404 && /^\/replay\/w\/api\/c\/[^/]+$/.test(new URL(failure.url).pathname) && new URL(failure.url).search === "?all=1";
 const expectedViewerProbes = httpErrors.filter(initialCollectionProbe);
 const unexpectedHttpErrors = httpErrors.filter(failure=>!sourceFailures.test(failure.url) && !failure.url.endsWith("/favicon.ico") && !initialCollectionProbe(failure));
 const archiveSha256=createHash("sha256").update(await fs.readFile(new URL("../site/open-un-org.wacz",import.meta.url))).digest("hex");
 const report={expectedViewerProbes,archiveSha256,unexpectedFailures,unexpectedHttpErrors,httpErrors,checkedAt:new Date().toISOString(), externalNetworkBlocked:true,blocked,failures,errors,summaries};
 await fs.writeFile(new URL("../capture/replay-validation.json",import.meta.url),JSON.stringify(report,null,2)+"\n");
 console.log(JSON.stringify(report,null,2));
 assert.equal(blocked.length,0,"No runtime external network requests");
 assert.deepEqual(errors,[],"No uncaught JavaScript errors");
 assert.deepEqual(unexpectedFailures,[],"No unexpected failed requests");
 assert.deepEqual(unexpectedHttpErrors,[],"No unexpected HTTP errors");
} finally {await browser.close();}
