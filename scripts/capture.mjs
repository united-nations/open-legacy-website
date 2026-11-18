import { chromium } from 'playwright';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({ignoreHTTPSErrors:true,recordHar:{path:root+'/capture/site.har',content:'embed',mode:'full'},viewport:{width:1440,height:1000}});
await context.route(/google-analytics\.com|googletagmanager\.com|rollbar\.com/,r=>r.abort());
const page=await context.newPage();
const queue=['https://open.un.org/'];const visited=new Set();const records=[];
page.on('requestfailed',r=>console.log('FAILED',r.url(),r.failure()?.errorText));
for(let i=0;i<queue.length && i<100;i++){
 const url=queue[i];if(visited.has(url))continue;visited.add(url);console.log('PAGE',url);
 try{
 const response=await page.goto(url,{waitUntil:'networkidle',timeout:90000});await page.waitForTimeout(3000);
 const info=await page.evaluate(()=>({title:document.title,links:[...document.querySelectorAll('a[href]')].map(a=>a.href),selects:[...document.querySelectorAll('select')].map(s=>({name:s.name,options:[...s.options].map(o=>({text:o.text,value:o.value}))})),buttons:[...document.querySelectorAll('button')].map(b=>b.innerText)}));
 records.push({url,finalUrl:page.url(),status:response.status(),...info});
 for(const href of info.links){const u=new URL(href);u.hash='';if(u.origin==='https://open.un.org'&&!u.pathname.match(/\.(pdf|png|jpg|jpeg|svg|zip|csv|xlsx|docx)$/i)&&!queue.includes(u.href))queue.push(u.href)}
 await page.screenshot({path:root+'/capture/'+(i===0?'home':new URL(url).pathname.replace(/\W/g,'_'))+'.png',fullPage:true});
 for(let s=0;s<await page.locator('select').count();s++){
  const sel=page.locator('select').nth(s);if(!await sel.isVisible())continue;const options=await sel.locator('option').evaluateAll(o=>o.map(x=>x.value));
  for(const option of options){await sel.selectOption(option,{timeout:300,force:true}).catch(()=>{});await page.waitForTimeout(30);}
 }
 // Scroll through the whole document to trigger lazy resources.
 await page.evaluate(async()=>{for(let y=0;y<document.body.scrollHeight;y+=700){scrollTo(0,y);await new Promise(r=>setTimeout(r,100))}scrollTo(0,0)});
 }catch(e){console.log('ERROR',url,e.message);records.push({url,error:e.message});}
 fs.writeFileSync(root+'/capture/pages.json',JSON.stringify(records,null,2));
}
await context.close();await browser.close();console.log('COMPLETE',records.length);
