// Run with the browser tool's filename option. 需要留意 (app.js attentionBandHtml): a category view other than AI 订阅 gets the AI 额度
// band's look with one line per record that needs a look, red before amber, each with 查看; a view with nothing to say has no band,
// and AI 订阅 keeps its own band. Light and dark pass contrast; 390px does not overflow.
async (page) => {
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const contexts=[];
 try {
  for(const scheme of ['light','dark']){
   const c=await page.context().browser().newContext({viewport:{width:1400,height:900},colorScheme:scheme});contexts.push(c);
   await c.addInitScript(()=>{try{localStorage.setItem('assetboard-lang-v1','zh');}catch{}});
   const p=await c.newPage();await p.goto('http://127.0.0.1:4317/?demo');await p.waitForSelector('#board');
   const read=v=>p.evaluate(v=>{setView(v);const b=document.querySelector('#board .attention-band');return b&&{lines:[...b.querySelectorAll('.aq-line')].map(l=>({cls:l.className,text:l.querySelector('span').textContent,id:l.querySelector('[data-action="detail"]')?.dataset.id})),meta:b.querySelector('.aq-meta').textContent};},v);
   const domain=await read('domain');
   check(domain&&domain.lines.length===1&&domain.lines[0].cls.includes('red')&&/^shop\.example\.net：赎回期/.test(domain.lines[0].text)&&domain.meta==='1 项','domain band: '+JSON.stringify(domain));
   const sub=await read('subscription');
   check(sub&&sub.lines.every(l=>l.cls.includes('amber')||l.cls.includes('red'))&&sub.lines.some(l=>/天后扣款/.test(l.text)),'subscription band: '+JSON.stringify(sub));
   check(await read('google')===null,'a view with nothing to say has no band');
   await p.evaluate(()=>setView('ai'));
   check(await p.evaluate(()=>!!document.querySelector('#board .aq-band')&&!document.querySelector('#board .attention-band')),'AI 订阅 keeps its own band');
   await p.evaluate(()=>setView('domain'));
   await p.click('#board .attention-band [data-action="detail"]');
   check(await p.evaluate(()=>!document.querySelector('#detail').hidden&&activeAsset===state.assets.find(a=>a.name==='shop.example.net').id),'查看 opens the record');
   const low=await p.evaluate(()=>{const lum=c=>{const [r,g,b]=c.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};const bg=el=>{for(;el;el=el.parentElement){const c=getComputedStyle(el).backgroundColor;if(!/rgba\(.*, 0\)|transparent/.test(c))return c;}return 'rgb(255,255,255)';};
    return [...document.querySelectorAll('.attention-band *')].filter(el=>el.getClientRects().length&&[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(el=>{const a=lum(getComputedStyle(el).color),b=lum(bg(el));return {t:el.textContent.slice(0,20),r:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};}).filter(x=>x.r<4.5);});
   check(!low.length,scheme+': low contrast '+JSON.stringify(low));
  }
  const c=await page.context().browser().newContext({viewport:{width:390,height:844}});contexts.push(c);
  await c.addInitScript(()=>{try{localStorage.setItem('assetboard-lang-v1','zh');}catch{}});
  const p=await c.newPage();await p.goto('http://127.0.0.1:4317/?demo');await p.waitForSelector('#board');await p.evaluate(()=>setView('domain'));
  check(await p.evaluate(()=>!!document.querySelector('.attention-band')&&document.documentElement.scrollWidth<=391),'390px overflow');
  return 'ok';
 } finally { for(const c of contexts)await c.close(); }
}
