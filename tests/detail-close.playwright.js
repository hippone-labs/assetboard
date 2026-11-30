// Run with tools/browser-tests.js. Demo mode, never saves.
// The inspector's close button (#close-detail) uses an SF-style vector glyph and stays pinned at the
// top-right corner of #detail while the inspector scrolls, clear of the 10px scrollbar gutter.
async (page) => {
 const browser=page.context().browser();
 const check=(ok,message)=>{if(!ok)throw new Error(message);};
 const contexts=[];
 const runCase=async({skin='quiet',scene='',scheme='light'}={})=>{
  const label=`${skin}${scene?'/'+scene:''} ${scheme}`;
  const context=await browser.newContext({viewport:{width:1280,height:720},colorScheme:scheme,reducedMotion:'reduce',locale:'zh-CN'});
  contexts.push(context);
  await context.addInitScript(([skin,scene])=>{localStorage.setItem('assetboard-lang-v1','zh');localStorage.setItem('assetboard-skin-v1',skin);if(scene)localStorage.setItem('assetboard-fridge-scene-v1',scene);},[skin,scene]);
  const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto('http://127.0.0.1:4317/?demo');
  await p.waitForFunction(()=>document.querySelector('#board [data-asset]'));
  await p.evaluate(()=>showDetail(state.assets.find(a=>a.type==='server').id,{focus:false,still:true}));
  await p.waitForFunction(()=>!$('#detail').hidden&&$('#detail').scrollHeight>$('#detail').clientHeight);

  const measure=()=>p.evaluate(()=>{
   const d=$('#detail'),c=$('#close-detail'),dr=d.getBoundingClientRect(),cr=c.getBoundingClientRect();
   return {scrollTop:d.scrollTop,maxScroll:d.scrollHeight-d.clientHeight,topOff:cr.top-dr.top,rightOff:dr.right-cr.right,w:cr.width,h:cr.height,hasSvg:!!c.querySelector('svg.ui-icon'),pos:getComputedStyle(c).position};
  });
  const atTop=await measure();
  check(atTop.hasSvg,`${label}: close button renders vector icon`);
  check(atTop.pos==='sticky',`${label}: close button is sticky (${atTop.pos})`);
  check(atTop.rightOff>=12,`${label}: close button stays clear of the 10px scrollbar gutter (${atTop.rightOff})`);
  check(atTop.topOff>=10&&atTop.topOff<=20,`${label}: close button starts near top corner (${atTop.topOff})`);

  for(const y of [16,Math.min(180,atTop.maxScroll),atTop.maxScroll]){
   await p.evaluate(v=>{$('#detail').scrollTop=v;},y);
   await p.waitForTimeout(40);
   const now=await measure();
   check(now.scrollTop>0,`${label}: detail scrolled to ${now.scrollTop}`);
   check(Math.abs(now.topOff-atTop.topOff)<=1,`${label}: close button stays pinned vertically at scrollTop=${now.scrollTop} (${atTop.topOff} -> ${now.topOff})`);
   check(Math.abs(now.rightOff-atTop.rightOff)<=1,`${label}: close button stays pinned horizontally at scrollTop=${now.scrollTop} (${atTop.rightOff} -> ${now.rightOff})`);
  }

  // Still clickable when scrolled to the bottom of the inspector
  await p.locator('#close-detail').click();
  await p.waitForFunction(()=>$('#detail').hidden);
  check(!errors.length,`${label}: page errors: ${errors.join(' | ')}`);
 };

 try{
  for(const c of [{skin:'quiet',scheme:'light'},{skin:'quiet',scheme:'dark'},{skin:'magnet',scene:'kitchen',scheme:'light'},{skin:'magnet',scene:'server',scheme:'dark'}]){
   await runCase(c);
  }
  return 'PASS: inspector close button stays pinned while scrolling across quiet and fridge skins';
 }finally{for(const c of contexts)await c.close();}
}
