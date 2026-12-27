import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright';

const entries = JSON.parse(fs.readFileSync('src/content.generated.json','utf8'));
const built = JSON.parse(fs.readFileSync('src/publication.generated.json','utf8'));
const latest = {id:'99999999-9999-4999-8999-999999999999',created_at:'2099-01-01T00:00:00Z'};
const subtitles = {en:'lyrics/runtime-song/en.lrc','pt-br':'lyrics/runtime-song/pt-br.lrc'};
const doc = {section:'music',slug:'runtime-song',entries:['en','pt-br'].map(locale=>({section:'music',slug:'runtime-song',locale,date:'2026-11-14',title:locale==='en'?'Runtime song':'Música dinâmica',description:locale==='en'?'Published without a frontend build.':'Publicada sem rebuild do frontend.',body:'A newly published song. Search-only word: solidarity.\n\n<!-- lyrics-player -->',tags:['MPB'],player:{youtubeUrl:'https://www.youtube.com/watch?v=ixnCyOzNWx0',subtitles},lyricNotes:[{time:'00:01.16',language:'en',text:'Loving',explanation:'A contextual note.'}]})),assets:{[subtitles.en]:'[00:01.16] Loving and changing things\n[00:03.27] Interests me more',[subtitles['pt-br']]:'[00:01.16] Amar e mudar as coisas\n[00:03.27] Me interessa mais'}};
const summaries = [...entries,...doc.entries].map(({body,player,lyricNotes,lyrics,...e})=>({...e,body:''}));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.lrc':'text/plain','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
let server,browser,origin;
before(async()=>{
  server=http.createServer((req,res)=>{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    let file=path.resolve('dist','.'+pathname);
    if(!file.startsWith(path.resolve('dist')+path.sep)&&file!==path.resolve('dist')){res.writeHead(400);res.end();return;}
    if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
    if(!fs.existsSync(file)){file=path.resolve('dist/404.html');res.statusCode=404;}
    res.setHeader('Content-Type',mime[path.extname(file)]??'application/octet-stream');res.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  origin=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH});
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));});
async function setup({offline=false,manifest={...latest,entries:summaries},document=doc,denyStorage=false,mobile=false,noJs=false}={}){
  const context=await browser.newContext({javaScriptEnabled:!noJs,viewport:mobile?{width:390,height:844}:{width:1280,height:900}});
  context.setDefaultTimeout(10000);
  if(denyStorage)await context.addInitScript(()=>{Storage.prototype.getItem=()=>{throw Error('denied');};Storage.prototype.setItem=()=>{throw Error('denied');};});
  // Playback is unrelated to content loading; keep tests deterministic without contacting YouTube.
  await context.route('**/www.youtube.com/iframe_api',route=>route.fulfill({contentType:'application/javascript',body:'window.YT={Player:function(){this.destroy=function(){}}};window.onYouTubeIframeAPIReady?.();'}));
  const requests=[];
  await context.route('**/rest/v1/rpc/*',async route=>{
    const name=route.request().url().split('/').pop();const payload=route.request().postDataJSON();requests.push({name,payload});
    if(offline)return route.fulfill({status:503,body:'unavailable'});
    const data=name==='content_manifest'?manifest:name==='content_document'?document:name==='content_search'?['en/music/runtime-song','pt-br/music/runtime-song']:null;
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&/hydration|hydrating|Minified React error|didn't match/i.test(message.text()))errors.push(message.text());});
  return {context,page,requests,errors};
}
async function until(check){for(let n=0;n<100;n++){if(await check())return;await new Promise(r=>setTimeout(r,50));}assert.fail('Condition did not become true');}

test('new song loads through a real HTTP 404 shell with pinned bilingual lyrics, notes and locale metadata',async()=>{
  const {context,page,requests,errors}=await setup();
  try{
    const response=await page.goto(origin+'/en/music/runtime-song/');assert.equal(response.status(),404);
    await page.getByRole('heading',{name:'Runtime song',exact:true}).waitFor();
    await page.getByText('Loving and changing things',{exact:false}).first().waitFor({state:'attached'});
    assert.equal(await page.locator('.sync-pt').first().innerText(),'Amar e mudar as coisas');
    assert.equal(await page.title(),'Runtime song · ricardo malosso');
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),'https://ricardomalosso.github.io/en/music/runtime-song/');
    assert.equal(requests.filter(r=>r.name==='content_document').length,1);
    assert.equal(requests.find(r=>r.name==='content_document').payload.release_id,latest.id);
    assert.equal(await page.locator('.sync-en a,.sync-en button').count()>0,true);
    await page.locator('header a.locale').click();
    await page.getByRole('heading',{name:'Música dinâmica',exact:true}).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'),'pt-BR');
    assert.equal(requests.filter(r=>r.name==='content_document').length,1);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('listing discovers new publication, body search works and mobile layout does not overflow',async()=>{
  const {context,page,requests,errors}=await setup({mobile:true});
  try{
    await page.goto(origin+'/pt-br/music/');await page.getByRole('heading',{name:'Música dinâmica',exact:true}).waitFor();
    await page.getByRole('searchbox').fill('solidarity');
    await until(()=>requests.some(r=>r.name==='content_search'));
    await page.getByRole('heading',{name:'Música dinâmica',exact:true}).waitFor();
    await page.locator('a.entry-row').filter({hasText:'Música dinâmica'}).click();
    await page.locator('.sync-en').first().waitFor({state:'attached'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('paused database preserves static pages without hydration errors or content flashes',async()=>{
  const entry=entries.find(e=>e.section==='music'&&e.locale==='en');
  const {context,page,requests,errors}=await setup({offline:true});
  const lyricRequests=[];page.on('request',req=>{if(req.url().endsWith('.lrc'))lyricRequests.push(req.url());});
  try{
    const response=await page.goto(`${origin}/en/music/${entry.slug}/`);assert.equal(response.status(),200);
    await page.getByRole('heading',{name:entry.title,exact:true}).waitFor();
    await until(()=>requests.length>0);assert.deepEqual(errors,[]);
    assert.equal(await page.title(),`${entry.title} · ricardo malosso`);
    await page.locator('.sync-en').first().waitFor({state:'attached'});assert.equal(lyricRequests.length,0);
  }finally{await context.close();}
});

test('deployed song and both lyric columns remain readable without JavaScript',async()=>{
  const entry=entries.find(e=>e.section==='music'&&e.locale==='en');
  const {context,page,requests}=await setup({noJs:true});
  try{
    await page.goto(`${origin}/en/music/${entry.slug}/`);
    await page.getByRole('heading',{name:entry.title,exact:true}).waitFor();
    assert((await page.locator('.sync-en').first().innerText()).length>0);
    assert((await page.locator('.sync-pt').first().innerText()).length>0);assert.equal(requests.length,0);
  }finally{await context.close();}
});

test('blocked browser storage does not prevent loading a new post',async()=>{
  const {context,page,errors}=await setup({denyStorage:true});
  try{await page.goto(origin+'/en/music/runtime-song/');await page.getByRole('heading',{name:'Runtime song',exact:true}).waitFor();await page.locator('.sync-en').first().waitFor({state:'attached'});assert.deepEqual(errors,[]);}finally{await context.close();}
});

test('reload reuses the cached immutable document after checking the manifest',async()=>{
  const {context,page,requests,errors}=await setup();
  try{
    await page.goto(origin+'/en/music/runtime-song/');await page.locator('.sync-en').first().waitFor({state:'attached'});
    await page.reload();await page.locator('.sync-en').first().waitFor({state:'attached'});
    assert.equal(requests.filter(r=>r.name==='content_manifest').length,2);
    assert.equal(requests.filter(r=>r.name==='content_document').length,1);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('an edited static song receives new text, metadata and lyrics together',async()=>{
  const original=entries.find(e=>e.section==='music'&&e.locale==='en');
  const edited=structuredClone(doc);edited.slug=original.slug;
  for(const e of edited.entries){e.slug=original.slug;e.title='Updated song';}
  const manifest={...latest,entries:[...entries.filter(e=>e.section!=='music'||e.slug!==original.slug),...edited.entries].map(e=>({...e,body:''}))};
  const {context,page,errors}=await setup({manifest,document:edited});
  try{
    const response=await page.goto(`${origin}/en/music/${original.slug}/`);assert.equal(response.status(),200);
    await page.getByRole('heading',{name:'Updated song',exact:true}).waitFor();
    await page.getByText('Loving and changing things',{exact:false}).first().waitFor({state:'attached'});
    assert.equal(await page.title(),'Updated song · ricardo malosso');assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('confirmed archive replaces a stale static article with not-found content',async()=>{
  const entry=entries.find(e=>e.section==='music'&&e.locale==='en');
  const {context,page}=await setup({manifest:{...latest,entries:[]}});
  try{await page.goto(`${origin}/en/music/${entry.slug}/`);await until(async()=>await page.locator('h1').innerText()!==entry.title);assert.equal(await page.locator('.article').count(),0);}finally{await context.close();}
});

test('unchanged snapshot avoids document downloads',{skip:!built},async()=>{
  const entry=entries.find(e=>e.section==='music'&&e.locale==='en');
  const {context,page,requests,errors}=await setup({manifest:{...built,unchanged:true}});
  try{await page.goto(`${origin}/en/music/${entry.slug}/`);await until(()=>requests.length>0);assert.equal(requests.length,1);assert.equal(requests[0].payload.known_id,built.id);assert.deepEqual(errors,[]);}finally{await context.close();}
});

for (const mobile of [false, true]) {
  test(`immersive lyrics swap without restarting playback (${mobile ? 'portrait' : 'desktop'})`, async () => {
    const {context,page,errors}=await setup({mobile});
    try {
      await page.route('https://i.ytimg.com/**', route=>route.abort());
      await page.addInitScript(()=>{
        window.YT={Player:class {
          constructor(node, options) {
            this.frame=document.createElement('iframe');
            node.replaceWith(this.frame);
            this.time=1.5; this.events=options.events; this.state=-1; this.plays=0;
            window.testPlayer=this;
            options.events.onReady();
          }
          getPlayerState(){return this.state}
          playVideo(){this.plays++;this.state=1;this.events.onStateChange({data:1})}
          pauseVideo(){this.state=2;this.events.onStateChange({data:2})}
          getDuration(){return 120}
          getCurrentTime(){return this.time}
          getVolume(){return 80}
          isMuted(){return false}
          seekTo(time){this.time=time}
          destroy(){this.frame.remove()}
        }};
      });
      await page.goto(origin+'/en/music/runtime-song/');
      await page.locator('[data-view=preview]').waitFor();
      const launch=page.locator('.viewer-launch');
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.locator('.viewer-launch[data-pulse=true]').waitFor();
      assert.equal(await launch.evaluate(el=>getComputedStyle(el).animationName),'viewer-pulse');
      await launch.hover();
      await page.mouse.move(0,0);
      assert.equal(await launch.evaluate(el=>getComputedStyle(el).animationName),'none');
      await page.reload();
      await page.locator('[data-view=preview]').waitFor();
      assert.equal(await launch.getAttribute('data-pulse'),'false');
      assert.ok(await page.locator('.synced-lyrics').isHidden());
      assert.equal(await page.locator('.youtube-mount iframe').count(),0);
      await page.getByRole('button',{name:/Open player/}).click();
      await page.locator('.immersive[data-ready=true]').waitFor();
      assert.equal(await page.evaluate(()=>window.testPlayer.plays),0);
      const frame=await page.locator(".youtube-mount iframe").elementHandle();
      const play=page.locator('.play-control');
      await play.click();
      assert.equal(await page.evaluate(()=>window.testPlayer.state),1);
      await play.click();
      assert.equal(await page.evaluate(()=>window.testPlayer.state),2);
      assert.ok(await page.locator('.immersive').isVisible());
      await play.click();
      await page.locator('.sync-row.is-current').waitFor();
      await page.getByRole('button',{name:'Read article'}).click();
      await page.locator('[data-view=mini]').waitFor();
      assert.ok(await page.locator('.sync-row.is-current .sync-pt').isVisible());
      assert.ok(await page.locator('.sync-row.is-current .sync-en').isVisible());
      assert.ok(await frame.evaluate(el=>el.isConnected));
      if (mobile) assert.ok((await page.locator('[data-view=mini]').boundingBox()).height < 250);
      const reopen=page.getByRole('button',{name:/Open player/});
      assert.ok(await reopen.isVisible());
      await reopen.click();
      await page.locator('.immersive').waitFor();
      assert.ok(await frame.evaluate(el=>el===document.querySelector('.youtube-mount iframe')));
      assert.deepEqual(await page.evaluate(()=>[window.testPlayer.state,window.testPlayer.time,window.testPlayer.plays]),[1,1.5,2]);
      await page.getByRole('button',{name:'Read article'}).click();
      await page.keyboard.press('f');
      await page.locator('.immersive').waitFor();
      assert.equal(await page.locator('.viewer-tools select').inputValue(),'both');
      assert.ok(await page.locator('.sync-en').first().isVisible());
      assert.ok(await page.locator('.sync-pt').first().isVisible());
      const video=page.locator('.player-layout'), lyrics=page.locator('.synced-lyrics');
      const axis=mobile?'y':'x';
      const difference=async()=> (await video.boundingBox())[axis]-(await lyrics.boundingBox())[axis];
      assert.ok(await difference()<0);
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.getByRole('button',{name:'Swap sides'}).click();
      await video.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      assert.ok(await difference()>0);
      const theater=page.getByRole("button",{name:"Theater mode"});
      const width=(await video.boundingBox()).width;
      await theater.click();
      await video.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      const big=await video.boundingBox();
      assert.ok(big.width>width);
      assert.ok(big.y+big.height<=(await lyrics.boundingBox()).y);
      assert.ok(await frame.evaluate(el=>el.isConnected));
      await page.keyboard.press("t");
      await video.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
      assert.ok(await difference()>0);
      assert.equal(await page.evaluate(()=>window.testPlayer.time),1.5);
      await page.selectOption('.viewer-tools select','pt');
      assert.ok(await page.locator('.sync-en').first().isHidden());
      assert.ok(await page.locator('.sync-pt').first().isVisible());
      await page.locator('.sync-row').last().click();
      assert.equal(await page.evaluate(()=>window.testPlayer.time),3.27);
      await page.getByRole('button',{name:'Fullscreen',exact:true}).click();
      await page.getByRole('button',{name:'Exit fullscreen'}).click();
      await page.waitForFunction(()=>!document.fullscreenElement);
      await page.keyboard.press('Escape');
      await page.locator('[data-view=mini] .viewer-launch').click();
      assert.ok(await difference()>0);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.keyboard.press('s');
      await page.locator('.immersive[data-reverse=false]').waitFor();
      assert.equal(await video.evaluate(el=>el.getAnimations().length),0);
      assert.ok(await difference()<0);
      assert.ok(await frame.evaluate(el=>el===document.querySelector('.youtube-mount iframe')));
      await page.getByRole('button',{name:'Read article'}).click();
      await page.reload();
      await launch.click();
      await page.locator('.immersive[data-ready=true]').waitFor();
      assert.equal(await page.evaluate(()=>window.testPlayer.plays),0);
      await page.getByRole('button',{name:'Close',exact:true}).click();
      assert.ok(await page.locator('[data-view=preview]').isVisible());
      assert.deepEqual(errors,[]);
    } finally { await context.close(); }
  });
}
