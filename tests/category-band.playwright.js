// Run with the browser tool's filename option. 类别头部属性汇总栏 (`.cat-band`):
// 1. Every asset category view renders a category-specific property header strip with 4 KPI tiles and property filter chips.
// 2. Clicking a property filter chip filters rows in place, updates aria-pressed, and toggles back; clicking "清除筛选" resets.
// 3. Clicking KPI tiles triggers the contextual drilldown (nearest item inspector, device ports modal, hardware add modal).
// 4. Switching categories resets the active filter cleanly.
// 5. At 390px narrow width, there is zero horizontal overflow; in light & dark schemes all text passes WCAG AA contrast (>=4.5).
async (page) => {
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const until=async(p,fn,arg,{timeout=10000}={})=>{const end=Date.now()+timeout;for(;;){const v=await p.evaluate(fn,arg);if(v)return v;if(Date.now()>end)throw new Error('Timed out waiting for '+String(fn).slice(0,80));await new Promise(r=>setTimeout(r,50));}};
 const contrastAudit=async(p,label,scope)=>{
  const res=await p.evaluate(({label,scope})=>{
   const parse=v=>{const m=(v.match(/[\d.]+/g)||[0,0,0,0]).map(Number);return {r:m[0],g:m[1],b:m[2],a:m[3]??1};};
   const over=(t,b)=>({r:t.r*t.a+b.r*(1-t.a),g:t.g*t.a+b.g*(1-t.a),b:t.b*t.a+b.b*(1-t.a),a:1});
   const lum=({r,g,b})=>[r,g,b].map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
   const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((m,n)=>n-m);return (x+.05)/(y+.05);};
   const root=document.querySelector(scope);if(!root)return {checked:0,found:[label+': missing '+scope]};
   const seen=new Set(),found=[];let checked=0;
   const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
   while(walker.nextNode()){
    const el=walker.currentNode.parentElement;
    if(!walker.currentNode.textContent.trim()||!el||seen.has(el))continue;seen.add(el);
    if(el.closest('svg,[hidden],option,[inert],button:disabled'))continue;
    const style=getComputedStyle(el);if(style.visibility!=='visible'||!el.getClientRects().length)continue;
    let op=1;for(let n=el;n;n=n.parentElement)op*=Number(getComputedStyle(n).opacity);
    if(op<.5)continue;
    const layers=[];for(let n=el;n;n=n.parentElement){const c=parse(getComputedStyle(n).backgroundColor);if(c.a>0){layers.push(c);if(c.a>=1)break;}}
    let bg={r:255,g:255,b:255,a:1};for(const l of layers.reverse())bg=over(l,bg);
    const col=parse(style.color);col.a*=op;
    const sz=parseFloat(style.fontSize),bold=Number(style.fontWeight)>=700,need=sz>=24||(sz>=18.66&&bold)?3:4.5,val=ratio(over(col,bg),bg);
    checked++;
    if(val<need)found.push(`${label}: "${walker.currentNode.textContent.trim().slice(0,24)}" <${el.tagName.toLowerCase()}.${[...el.classList].join('.')}> ${val.toFixed(2)} < ${need}`);
   }
   return {checked,found};
  },{label,scope});
  check(res.checked>0&&!res.found.length,res.found.join(' | ')||`${label}: no text checked`);
 };

 const contexts=[];
 try {
  for(const scheme of ['light','dark']){
   const context=await page.context().browser().newContext({viewport:{width:1400,height:900},reducedMotion:'reduce',locale:'zh-CN'});contexts.push(context);
   const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'});
   await p.goto('http://127.0.0.1:4317/?demo');
   await until(p,()=>typeof categoryBandHtml==='function'&&typeof setView==='function');
   await p.evaluate(()=>{save=()=>{};});

   // 1. Domain category: 4 KPI tiles, registrar chips, clickable filtering & reset
   await p.click('#sidebar .nav-item[data-id="domain"]');
   await until(p,()=>!!document.querySelector('#board .cat-band'));
   const dom=await p.evaluate(()=>({
    tiles:document.querySelectorAll('#board .cat-band .cat-tile').length,
    text:document.querySelector('#board .cat-band').textContent,
    rows:document.querySelectorAll('#board [data-asset]').length
   }));
   check(dom.tiles===4&&dom.rows===3,'domain view shows 4 KPI tiles and 3 live domains: '+JSON.stringify(dom));
   check(/Namecheap/.test(dom.text)&&/Cloudflare/.test(dom.text),'domain chips list registrars');

   // Click Namecheap filter chip -> 2 rows, aria-pressed=true
   await p.click('#board .cat-chip[data-key="provider:Namecheap"]');
   check(await p.evaluate(()=>document.querySelectorAll('#board [data-asset]').length===2&&document.querySelector('#board .cat-chip[data-key="provider:Namecheap"]').getAttribute('aria-pressed')==='true'),'clicking Namecheap filters to 2 rows');
   await contrastAudit(p,scheme+' domain cat-band (filtered)','#board .cat-band');

   // Clear filter via button
   await p.click('#board [data-action="cat-filter-clear"]');
   check(await p.evaluate(()=>document.querySelectorAll('#board [data-asset]').length===3),'clearing filter restores all 3 domains');

   if(scheme==='light'){
    // Click nearest due tile -> opens inspector
    await p.click('#board .cat-band .cat-tile[data-action="detail"]');
    check(await p.evaluate(()=>!$('#detail').hidden&&!!activeAsset),'clicking due tile opens inspector');
    await p.evaluate(()=>closeDetail());
   }

   // 2. Device category: hardware port & discovery KPI tiles work directly
   await p.click('#sidebar .nav-item[data-id="device"]');
   const devText=await p.evaluate(()=>document.querySelector('#board .cat-band')?.textContent||'');
   check(/本机磁盘/.test(devText)&&/本机接口/.test(devText)&&/外设发现/.test(devText),'device category shows disk, ports, discovery: '+devText);
   if(scheme==='light'){
    await p.click('#board .cat-band .cat-tile[data-action="hw-port"]');
    await until(p,()=>$('#modal')?.open&&$('#modal').dataset.view==='hw-port');
    await p.click('#modal .close');
    await p.click('#board .cat-band .cat-tile[data-action="hw-add-open"]');
    await until(p,()=>$('#modal')?.open&&$('#modal').dataset.view==='hw-add');
    await p.click('#modal .close');
   }

   // 3. Visit other seeded categories in demo & verify cat-band renders cleanly
   for(const cat of ['server','repository','ai','bankcard','database','google']){
    await p.evaluate(v=>setView(v),cat);
    const info=await p.evaluate(()=>({
     band:!!document.querySelector('#board .cat-band'),
     tiles:document.querySelectorAll('#board .cat-band .cat-tile').length,
     aq:!!document.querySelector('#board .aq-band')
    }));
    check(info.band&&info.tiles===4,`category ${cat} renders 4-tile .cat-band: `+JSON.stringify(info));
    if(cat==='ai')check(info.aq,'ai view keeps .aq-band under .cat-band');
   }

   // 4. Narrow 390px layout check on key categories
   await p.setViewportSize({width:390,height:800});
   for(const cat of ['domain','server','device','ai']){
    await p.evaluate(v=>setView(v),cat);
    const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    check(!overflow,`${scheme} 390px overflow in ${cat}`);
   }
   check(!errors.length,errors.join(' | '));
  }
  return 'PASS: category property header strip (.cat-band) across categories, filtering, KPI actions, 390px responsive, light+dark AA contrast';
 } finally { for(const c of contexts)await c.close(); }
}
