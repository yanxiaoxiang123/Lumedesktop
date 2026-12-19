import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {installFixture,items} from './wallpaper-fixture.mjs';

export const sampleLibrary = count => items(count).map((item,index)=>({...item,
  title:index%3===0?`Forest Autumn Valley - UHD - Winter Edition - ${index} - 2026.jpg`:
    index%3===1?`Forest${'a'.repeat(160)}${index}.jpg`:`森林 ${index}.jpg`,
  missing:index===5,
}));

export async function withManager(run,root=fileURLToPath(new URL('../',import.meta.url))) {
  const {chromium}=createRequire(import.meta.url)(process.env.LUME_PLAYWRIGHT_DIR ||
    path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
  const base=path.resolve(root);
  const server=createServer(async(req,res)=>{
    try {
      const route=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      const target=path.resolve(base,route==='/'?'index.html':route.slice(1));
      if(!target.startsWith(base+path.sep))return res.writeHead(403).end();
      const type={'.html':'text/html;charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml',
        '.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'}[path.extname(target)];
      const data=await readFile(target);
      res.writeHead(200,{'Content-Type':type||'application/octet-stream'}).end(data);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.LUME_BROWSER_EXECUTABLE?
      {executablePath:process.env.LUME_BROWSER_EXECUTABLE}:{channel:'msedge'})});
    const url=`http://127.0.0.1:${server.address().port}/`;
    const open=async({width=1280,height=720,library=sampleLibrary(42),setup,scale=1,...options}={})=>{
      const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:scale,reducedMotion:'reduce'});
      page.setDefaultTimeout(6000);
      page.errors=[];
      page.on('pageerror',error=>page.errors.push(error.message));
      await page.route('https://lume-wallpaper.local/**',route=>route.fulfill({contentType:'image/svg+xml',
        body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#446279"/><path d="M0 140L98 60L178 145L246 80L320 158V180H0Z" fill="#2b454f"/></svg>'}));
      await page.addInitScript(installFixture,{library,...options});
      if(setup)await setup(page);
      await page.goto(url);
      await page.waitForFunction(()=>window.testCommands.includes('v1|ready'));
      await page.evaluate(()=>document.fonts.ready);
      return page;
    };
    await run({browser,url,open});
  }finally{await browser?.close();server.close();}
}
