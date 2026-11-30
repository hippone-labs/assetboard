// Run with the browser tool's filename option. 硬件与端口拓扑:
// 1. Demo mode local Mac inspector shows live telemetry, port cards, peripherals and volumes without polluting .facts.
// 2. Port Detail modal shows EDID bottleneck warning, KPIs, DSC (est.), E-Marker status, and 24-pin USB-C pinout.
// 3. Peripheral discovery modal adds devices linked to this Mac and supports Cmd/undo.
// 4. Native host bridge asks `deviceHardware` only on demand and never writes live telemetry into state.assets.
// 5. All new text in inspector and modals passes WCAG AA contrast in both light and dark schemes.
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
   await until(p,()=>typeof deviceHardwareSection==='function'&&typeof showDetail==='function');
   await p.evaluate(()=>{save=()=>{};showDetail('demo-m1');});
   await until(p,()=>!!document.querySelector('#detail-content .hw-section'));

   const summary=await p.evaluate(()=>({
    text:document.querySelector('#detail-content .hw-section').textContent,
    ports:[...document.querySelectorAll('#detail-content .hw-port-row')].map(b=>b.dataset.id)
   }));
   check(summary.ports.includes('Port-USB-C@1')&&summary.ports.includes('Port-USB-C@2')&&summary.ports.includes('Port-MagSafe 3@1'),'demo ports drawn: '+summary.ports.join());
   check(/11 W/.test(summary.text)&&/24%/.test(summary.text)&&/41 °C/.test(summary.text)&&/G304/.test(summary.text),'live metrics and peripherals drawn');
   await contrastAudit(p,scheme+' hw-section','#detail-content .hw-section');

   // Click Thunderbolt 2 -> EDID limit + DSC + no E-Marker + 24-pin USB-C pinout
   await p.click('#detail-content .hw-port-row[data-id="Port-USB-C@2"]');
   await until(p,()=>$('#modal')?.open&&$('#modal').dataset.view==='hw-port');
   const tb2=await p.evaluate(()=>({
    text:document.querySelector('#modal-content').textContent,
    pins:[...document.querySelectorAll('#modal-content .hw-pin')].map(el=>el.textContent)
   }));
   check(/144 Hz/.test(tb2.text)&&/160 Hz/.test(tb2.text)&&/HBR3 ×4/.test(tb2.text)&&/DSC \(估算\)/.test(tb2.text)&&/1296 MHz/.test(tb2.text)&&/无 e-marker 芯片/i.test(tb2.text)&&/插头：正向/.test(tb2.text),'TB2 port detail has EDID, DSC, E-Marker, and orientation');
   check(tb2.pins.length===24&&tb2.pins.includes('DP0')&&tb2.pins.includes('DP3')&&tb2.pins.includes('AUX')&&tb2.pins.includes('CC'),'24-pin pinout renders DP0-DP3, AUX, CC');
   await contrastAudit(p,scheme+' hw-port','#modal');

   // Switch to Thunderbolt 1 tab -> 100W E-Marker
   await p.click('#modal-content .hw-port-tab[data-id="Port-USB-C@1"]');
   const tb1Text=await p.evaluate(()=>document.querySelector('#modal-content').textContent);
   check(/100 W/.test(tb1Text)&&/USB4 \(40 Gbps\)/.test(tb1Text)&&/RTL9210B-CG NVMe/.test(tb1Text),'TB1 tab shows 100W E-Marker and NVMe device');

   if(scheme==='light'){
    // Open Peripheral Discovery modal and add GB27V1 linked to demo-m1, then undo
    await p.click('#modal .close');
    await p.click('#detail-content [data-action="hw-add-open"]');
    await until(p,()=>$('#modal')?.open&&$('#modal').dataset.view==='hw-add');
    await contrastAudit(p,'light hw-add','#modal');
    await p.click('#modal-content [data-action="hw-add"][data-id="display:DEMO-GB27V1"]');
    const added=await p.evaluate(()=>{
     const a=state.assets.find(x=>x.externalId==='display:DEMO-GB27V1');
     const local=state.assets.find(x=>x.id==='demo-m1');
     return {a,linked:!!(a&&local.links?.includes(a.id))};
    });
    check(added.a?.source==='hardware'&&added.a?.deviceKind==='other'&&added.linked,'added display is linked to local Mac');
    await p.evaluate(()=>{undo();});
    check(await p.evaluate(()=>!state.assets.some(x=>x.externalId==='display:DEMO-GB27V1')),'undo removes added peripheral');
   }
   check(!errors.length,errors.join(' | '));
  }

  // Native bridge test: deviceHardware asked only on local device inspection, never stored in state.assets
  const context=await page.context().browser().newContext({viewport:{width:1400,height:900},reducedMotion:'reduce',locale:'zh-CN'});contexts.push(context);
  const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
   window.__sent=[];
   window.webkit={messageHandlers:{assetboard:{postMessage(m){window.__sent.push(JSON.parse(JSON.stringify(m)));}}}};
   window.__ASSETBOARD_NATIVE__={demo:false,cloudflareConnected:false,githubConnected:false,data:{
    blocks:[{id:'device'}],
    assets:[{id:'device-local-0123456789abcdef',type:'device',name:'studio-book',provider:'Apple',source:'local',externalId:'0123456789abcdef',chip:'Apple M3 Max'}]
   }};
  });
  await p.goto('http://127.0.0.1:4317/');
  await until(p,()=>typeof deviceHardwareSection==='function'&&typeof showDetail==='function');
  await p.evaluate(()=>{save=()=>{};});
  // Before opening local Mac inspector, deviceHardware should NOT have been asked.
  check(await p.evaluate(()=>!window.__sent.some(m=>m.action==='deviceHardware')),'deviceHardware not asked before inspecting Mac');
  await p.evaluate(()=>showDetail('device-local-0123456789abcdef'));
  const ask=await until(p,()=>window.__sent.find(m=>m.action==='deviceHardware'));
  check(ask.requestId>0,'opening local Mac inspector asks deviceHardware');
  await p.evaluate(id=>window.assetboardDeviceHardware({
   ok:true,requestId:id,uptimeSeconds:600,
   power:{inputWatts:18,systemLoadWatts:18},
   live:{cpuPercent:15,memoryUsedBytes:9e9,memoryTotalBytes:36e9,gpuPercent:3,thermalState:'nominal'},
   ports:[{id:'Port-USB-C@1',label:'Thunderbolt 1',portType:'thunderbolt',portNumber:1,connected:true,orientation:'normal',transportsSupported:['CC','CIO'],transportsActive:['CC','USB3'],dpPinAssignment:false,cable:{hasEMarker:true,maxPowerW:240,maxSpeed:'USB4 (80 Gbps)'},device:{name:'TB4 Dock',dataRate:'40 Gbps'}}],
   displays:[],volumes:[],peripherals:[]
  }),ask.requestId);
  const html=await p.evaluate(()=>document.querySelector('#detail-content .hw-section')?.textContent||'');
  check(/TB4 Dock/.test(html)&&/240 W/.test(html)&&/18 W/.test(html),'native hardware payload renders cleanly');
  const stored=await p.evaluate(()=>JSON.stringify(state.assets));
  check(!stored.includes('TB4 Dock')&&!stored.includes('pinConfig'),'live telemetry never persisted into state.assets');
  check(!errors.length,errors.join(' | '));
  return 'PASS: device-hardware inspector cards, port modal (EDID/DSC/E-Marker/24-pin), peripheral add+undo, native bridge & AA contrast in light+dark';
 } finally { for(const c of contexts)await c.close(); }
}
