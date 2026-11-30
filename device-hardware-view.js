// 本机硬件与端口拓扑界面 (device-hardware-view.js): renders live hardware telemetry, port topology cards, cable E-Marker
// & display EDID bottleneck diagnostics, 24-pin USB-C pinout, and peripheral-to-device import inside this Mac's inspector
// (`deviceHardwareSection`) and modal dialogs (`hw-port`, `hw-add`). Telemetry stays strictly in memory.
// Loaded after device-view.js and app.js.
let hwNow=null,hwBusy=0,hwAsked=0,hwSeq=0,hwOpenPortId='';

function hwOn(){return featureOn('localDevice')&&(demoMode||!!nativeStore);}
function hwData(){return demoMode?(hwNow||(hwNow=deviceHardwareDemo())):hwNow;}
function hwLocalAsset(){return state.assets.find(a=>isLocalDevice(a))||null;}

function hwViewing(){
 if(!hwOn())return false;
 const modalOpen=$('#modal')?.open&&['hw-port','hw-add'].includes($('#modal').dataset.view);
 if(modalOpen)return true;
 if(typeof currentView==='function'&&currentView()==='device'&&!query)return true;
 if(!$('#detail')?.hidden&&activeAsset){
  const a=state.assets.find(x=>x.id===activeAsset);
  return !!isLocalDevice(a);
 }
 return false;
}

function hwRefresh(manual=false){
 if(!hwOn()||demoMode||!nativeStore)return false;
 const now=Date.now();
 if(hwBusy&&now-hwBusy<20000)return false;
 if(!manual&&now-hwAsked<HW_REFRESH_MS)return false;
 hwBusy=now;hwAsked=now;
 try{window.webkit.messageHandlers.assetboard.postMessage({action:'deviceHardware',requestId:++hwSeq});}catch{hwBusy=0;return false;}
 return true;
}

window.assetboardDeviceHardware=result=>{
 hwBusy=0;
 const parsed=parseDeviceHardware(result);if(!parsed)return;
 hwNow=parsed;
 if(!hwOn())return;
 if(typeof currentView==='function'&&currentView()==='device'&&!query&&typeof render==='function')render();
 const a=activeAsset&&!$('#detail').hidden&&state.assets.find(x=>x.id===activeAsset);
 if(isLocalDevice(a)){
  const focused=document.activeElement?.closest?.('#detail .hw-section [data-action]');
  const fAct=focused?.dataset.action,fId=focused?.dataset.id;
  showDetail(a.id,{still:true,focus:false});
  if(fAct){const sel=`#detail .hw-section [data-action="${CSS.escape(fAct)}"]${fId?`[data-id="${CSS.escape(fId)}"]`:''}`;document.querySelector(sel)?.focus();}
 }
 if($('#modal')?.open&&$('#modal').dataset.view==='hw-port')hwPortDialog(hwOpenPortId);
 else if($('#modal')?.open&&$('#modal').dataset.view==='hw-add')hwAddDialog();
};

function hwDue(){if(document.visibilityState!=='hidden'&&hwViewing())hwRefresh(false);}
if(nativeStore&&!demoMode){
 setInterval(hwDue,HW_REFRESH_MS);
 window.addEventListener('focus',hwDue);
 document.addEventListener('visibilitychange',hwDue);
}

// MARK: Formatting helpers
function hwUptimeText(sec){
 if(sec==null)return '';
 const d=Math.floor(sec/86400),h=Math.floor((sec%86400)/3600),m=Math.floor((sec%3600)/60);
 if(d>0)return tr('已运行 {d} 天 {h} 小时',{d,h});
 if(h>0)return tr('已运行 {h} 小时 {m} 分钟',{h,m});
 return tr('已运行 {m} 分钟',{m:Math.max(1,m)});
}
function hwMemoryText(bytes){
 if(!bytes)return '—';
 const gb=bytes/2**30;
 return `${gb>=10?gb.toFixed(1):gb.toFixed(2)} GB`;
}
function hwWattsText(w){return w!=null?`${Number(w).toFixed(w%1?1:0)} W`:'—';}
function hwPortTone(port,displays){
 if(!port?.connected)return 'idle';
 const disp=port.displayId?displays.find(d=>d.id===port.displayId):null;
 const m=disp?displayMetrics(disp,port.dpLink):null;
 if(m?.limited)return 'amber';
 if(port.cable&&port.cable.hasEMarker===false&&(port.displayId||port.dpLink||(port.transportsActive||[]).some(t=>t==='USB3'||t==='CIO')))return 'amber';
 return 'ok';
}
const HW_KIND_LABELS={
 display:()=>tr('显示器'),
 peripheral:()=>tr('外设'),
 volume:()=>tr('外接存储'),
 cable:()=>tr('USB-C 线缆')
};
const HW_PURPOSE_LABELS={
 '显示器':()=>tr('显示器'),
 '蓝牙外设':()=>tr('蓝牙外设'),
 'USB 外设':()=>tr('USB 外设'),
 '外设':()=>tr('外设'),
 '外接存储':()=>tr('外接存储'),
 'USB-C 线缆':()=>tr('USB-C 线缆')
};
const hwPurposeLabel=p=>HW_PURPOSE_LABELS[p]?HW_PURPOSE_LABELS[p]():p;

// MARK: Inspector summary cards (inside local Mac's #detail-content)
function hwPortSubtext(port,displays){
 if(!port.connected)return tr('空闲');
 const disp=port.displayId?displays.find(d=>d.id===port.displayId):null;
 if(disp){
  const m=displayMetrics(disp,port.dpLink);
  const parts=[disp.name,m.currentText||'',m.linkLabel].filter(Boolean);
  return veil(parts[0])+parts.slice(1).map(s=>' · '+s).join('');
 }
 if(port.device?.name)return [veil(port.device.name),port.device.dataRate].filter(Boolean).join(' · ');
 if(port.power?.role==='in')return [tr('供电输入'),port.power.pdWatts?`${port.power.pdWatts} W`:''].filter(Boolean).join(' · ');
 return tr('已连接');
}
function hwPortBadges(port,displays){
 if(!port.connected)return '';
 const out=[];
 const disp=port.displayId?displays.find(d=>d.id===port.displayId):null;
 if(disp){
  const m=displayMetrics(disp,port.dpLink);
  if(m.limited)out.push(`<span class="hw-pill warn">${tr('受限')}</span>`);
  else if(m.resLabel)out.push(`<span class="hw-pill">${esc(m.resLabel)}${m.hzLabel?` ${m.hzLabel}Hz`:''}</span>`);
 }
 if(port.cable){
  if(port.cable.hasEMarker){if(port.cable.maxPowerW)out.push(`<span class="hw-pill">${port.cable.maxPowerW} W</span>`);}
  else out.push(`<span class="hw-pill warn">${tr('无 E-Marker')}</span>`);
 }
 if(!disp&&port.power?.watts!=null&&!port.cable)out.push(`<span class="hw-pill">${esc(hwWattsText(port.power.watts))}</span>`);
 return out.join('');
}

function deviceHardwareSection(a){
 if(!isLocalDevice(a)||!hwOn()||isHidden(a))return '';
 if(!demoMode&&nativeStore)hwRefresh(false);
 const hw=hwData();
 const refreshBtn=demoMode?'':`<button class="icon-button hw-refresh-btn" data-action="hw-refresh" title="${tr('刷新硬件状态')}" aria-label="${tr('刷新硬件状态')}"${hwBusy?' disabled aria-busy="true"':''}>${ui('refresh')}</button>`;
 if(!hw){
  return `<section class="pay-section hw-section" aria-label="${tr('硬件与端口')}"><div class="pay-head hw-head"><h3>${tr('硬件与端口')}</h3>${refreshBtn}</div><p class="pr-note">${tr('正在读取端口与硬件状态…')}</p></section>`;
 }
 const {power,live,ports,displays,volumes,peripherals}=hw;
 const uptime=hwUptimeText(hw.uptimeSeconds);
 const memUsed=hwMemoryText(live.memoryUsedBytes),memTotal=live.memoryTotalBytes?deviceMemory(live.memoryTotalBytes):'';
 const powerBits=[
  power.inputWatts!=null?tr('输入 {w}',{w:hwWattsText(power.inputWatts)}):'',
  power.systemLoadWatts!=null?tr('整机 {w}',{w:hwWattsText(power.systemLoadWatts)}):'',
  power.adapter?.name||''
 ].filter(Boolean);

 const thermalMap={nominal:()=>tr('正常'),fair:()=>tr('温热'),serious:()=>tr('偏高'),critical:()=>tr('过热')};
 const metrics=[
  [tr('CPU'),live.cpuPercent!=null?`${live.cpuPercent}%`:'—'],
  [tr('内存'),memUsed+(memTotal?` / ${memTotal}`:'')],
  [tr('GPU'),live.gpuPercent!=null?`${live.gpuPercent}%`:'—'],
  [tr('温度'),live.temperatureC!=null?`${live.temperatureC} °C`:(thermalMap[live.thermalState]||thermalMap.nominal)()]
 ];

 const connectedCount=ports.filter(p=>p.connected).length;
 const warnCount=ports.filter(p=>hwPortTone(p,displays)==='amber').length;
 const portSummary=[tr('{n} 已连接',{n:formatCount(connectedCount)}),warnCount?`<span class="hw-warn-text">${tr('{n} 需注意',{n:formatCount(warnCount)})}</span>`:''].filter(Boolean).join(' · ');

 const portRows=ports.map(p=>{
  const tone=hwPortTone(p,displays);
  const sub=hwPortSubtext(p,displays);
  const badges=hwPortBadges(p,displays);
  const dotCls=tone==='ok'?'ok':tone==='amber'?'amber':'idle';
  return `<button class="hw-port-row ${tone}" data-action="hw-port" data-id="${esc(p.id)}" title="${esc(p.label)}">
   <span class="hw-port-main">
    <span class="hw-port-title"><i class="hw-dot ${dotCls}" aria-hidden="true"></i><b>${esc(p.label)}</b></span>
    <span class="hw-port-sub">${esc(sub)}</span>
   </span>
   <span class="hw-port-badges">${badges}</span>
   <span class="hw-port-chevron" aria-hidden="true">${ui('chevron')}</span>
  </button>`;
 }).join('');

 const cands=hardwareCandidates(hw,state.assets);
 const extraRows=[
  ...peripherals.filter(p=>p.batteryPercent!=null||p.kind==='usb').slice(0,4).map(p=>`<li class="hw-extra-item"><span><b>${esc(veil(p.name))}</b> <span class="quiet-fact">${esc(p.transport)}</span></span><span class="hw-extra-val">${p.batteryPercent!=null?`${p.batteryPercent}%`:esc(p.speed||'')}</span></li>`),
  ...volumes.slice(0,3).map(v=>{const pct=Math.round((v.totalBytes-v.freeBytes)/v.totalBytes*100);return `<li class="hw-extra-item"><span><b>${esc(veil(v.name))}</b> <span class="quiet-fact">${esc(deviceBytes(v.totalBytes))}</span></span><span class="hw-extra-val">${tr('已用 {pct}%',{pct})}</span></li>`;})
 ].join('');

 return `<section class="pay-section hw-section" aria-label="${tr('硬件与端口')}">
  <div class="pay-head hw-head"><h3>${tr('硬件与端口')}</h3><span class="hw-uptime">${esc(uptime)}</span>${refreshBtn}</div>
  <div class="hw-card">
   ${powerBits.length?`<div class="hw-power-line"><span class="hw-power-label">${tr('供电')}</span><span class="hw-power-vals">${esc(powerBits.join(' · '))}</span></div>`:''}
   <div class="hw-metrics">${metrics.map(([k,v])=>`<div class="hw-metric"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
  </div>
  <div class="hw-card">
   <div class="hw-card-head"><strong>${tr('接口与线缆')}</strong><span class="hw-card-meta">${portSummary}</span></div>
   <div class="hw-port-list">${portRows||`<p class="hw-empty">${tr('没有检测到物理接口')}</p>`}</div>
  </div>
  <div class="hw-card">
   <div class="hw-card-head"><strong>${tr('外设与存储')}</strong><button class="text-button" data-action="hw-add-open">${cands.unmatched.length?tr('登记为设备（{n}）…',{n:formatCount(cands.unmatched.length)}):tr('登记为设备…')}</button></div>
   ${extraRows?`<ul class="hw-extra-list">${extraRows}</ul>`:`<p class="hw-empty">${tr('当前没有检测到外接外设或存储卷')}</p>`}
  </div>
 </section>`;
}

// MARK: Port Detail Modal (`hw-port`)
function hwPinoutHtml(port){
 if(!['usbc','thunderbolt'].includes(port.portType))return '';
 const pin=pinoutModel(port);
 const orientText=pin.orientation==='normal'?tr('插头：正向'):pin.orientation==='flipped'?tr('插头：反向'):tr('未插入');
 const voltBadge=port.power?.voltageV!=null?`<span class="hw-pill">${port.power.voltageV} V</span>`:'';
 const cell=(p,top)=>`<div class="hw-pin-col">
  ${top?`<span class="hw-pin-id">${p.pin}</span>`:''}
  <span class="hw-pin role-${p.role}" title="${p.pin}: ${esc(p.label)}">${esc(p.label)}</span>
  ${top?'':`<span class="hw-pin-id">${p.pin}</span>`}
 </div>`;
 const legend=[
  ['vbus','VBUS'],
  ['cc','CC / VCONN'],
  ['dp','DisplayPort'],
  ['usb',tr('USB / 数据')],
  ['aux','SBU / AUX'],
  ['gnd','GND'],
  ['idle',tr('未激活')]
 ].map(([role,text])=>`<span><i class="hw-leg-dot role-${role}" aria-hidden="true"></i>${esc(text)}</span>`).join('');

 return `<div class="hw-block">
  <div class="hw-block-head"><strong>${tr('USB-C 接口引脚图')}</strong><span class="hw-pin-badges"><span class="hw-pill">${esc(orientText)}</span>${voltBadge}</span></div>
  <div class="hw-pin-grid" role="img" aria-label="${esc(tr('USB-C 24 针实时引脚图')+' · '+orientText)}">
   <div class="hw-pin-row">${pin.top.map(p=>cell(p,true)).join('')}</div>
   <div class="hw-pin-row">${pin.bottom.map(p=>cell(p,false)).join('')}</div>
  </div>
  <div class="hw-pin-legend">${legend}</div>
 </div>`;
}

function hwPortCandidateFor(port,hw){
 const all=hardwareCandidates(hw,state.assets);
 const matchId=port.displayId?'display:':port.device?.serial||port.device?.name?'':'';
 let c=null;
 if(port.displayId){
  const disp=hw.displays.find(d=>d.id===port.displayId);
  if(disp)c=all.all.find(x=>x.kind==='display'&&x.name===disp.name);
 }else if(port.device?.name){
  c=all.all.find(x=>x.kind==='peripheral'&&x.name===port.device.name);
 }
 if(!c&&port.cable?.hasEMarker){
  c=all.all.find(x=>x.kind==='cable'&&x.externalId.includes(port.cable.vendorId||'0'));
 }
 if(!c)return '';
 const existing=state.assets.find(a=>hardwareMatch(a,c));
 const rowText=existing?tr('已在资产板：{name}',{name:veil(existing.name)}):`${veil(c.name)} · ${hwPurposeLabel(c.purpose)}`;
 const btn=existing
  ?`<button class="button" data-action="hw-open-asset" data-id="${esc(existing.id)}">${tr('查看资产')}</button>`
  :`<button class="button primary" data-action="hw-add" data-id="${esc(c.externalId)}">${tr('记为设备')}</button>`;
 return `<div class="hw-quick-link"><span>${esc(rowText)}</span>${btn}</div>`;
}

function hwPortDialog(portId){
 const hw=hwData();if(!hw){modal(tr('端口详情'),`<p class="form-note">${tr('正在读取端口与硬件状态…')}</p>`,'hw-port');return;}
 const port=hw.ports.find(p=>p.id===portId)||hw.ports[0];if(!port)return;
 hwOpenPortId=port.id;
 const disp=port.displayId?hw.displays.find(d=>d.id===port.displayId):null;
 const m=disp?displayMetrics(disp,port.dpLink):null;

 // Port switcher bar
 const tabs=`<div class="hw-port-tabs" role="tablist" aria-label="${tr('选择端口')}">
  ${hw.ports.map(p=>{
   const tone=hwPortTone(p,hw.displays),sel=p.id===port.id;
   return `<button class="hw-port-tab${sel?' active':''}" role="tab" aria-selected="${sel}" data-action="hw-port" data-id="${esc(p.id)}"><i class="hw-dot ${tone==='ok'?'ok':tone==='amber'?'amber':'idle'}" aria-hidden="true"></i>${esc(p.label)}</button>`;
  }).join('')}
  ${demoMode?'':`<button class="icon-button hw-modal-refresh" data-action="hw-refresh" title="${tr('刷新')}" aria-label="${tr('刷新')}">${ui('refresh')}</button>`}
 </div>`;

 // Diagnostic warning banner
 let warnHtml='';
 if(m?.limited){
  warnHtml=`<div class="hw-alert warn" role="status">
   <strong>${ui('warn')} ${esc(tr('限制在 {cur} · 显示器支持 {max}',{cur:m.maxOfferedText,max:m.edidMaxText}))}</strong>
   <p>${esc(tr('显示器 EDID 标明支持 {max}，但 macOS 未在此链路上提供该选项。请检查线缆、集线器或转接头。',{max:m.edidMaxText}))}</p>
  </div>`;
 }else if(port.connected&&port.cable&&port.cable.hasEMarker===false&&(disp||port.dpLink||(port.transportsActive||[]).some(t=>t==='USB3'||t==='CIO'))){
  warnHtml=`<div class="hw-alert warn" role="status">
   <strong>${ui('warn')} ${tr('线缆缺少 E-Marker 芯片')}</strong>
   <p>${tr('此线缆未检测到 E-Marker 芯片。USB-C 规范仅允许 3 A（60 W）以内的 USB 2.0 线缆省略该芯片，高带宽显示或大功率传输可能被限制。')}</p>
  </div>`;
 }

 // 3 KPI Cards
 let kpis=[];
 if(disp&&m){
  kpis=[
   [tr('分辨率'),m.resLabel||'—'],
   [tr('刷新率'),m.hzLabel!=null?`${m.hzLabel} Hz`:'—'],
   [tr('链路'),m.linkLabel||(port.portType==='hdmi'?'HDMI':'—')]
  ];
 }else if(port.connected&&port.device){
  kpis=[
   [tr('协议'),port.device.protocol||(port.transportsActive.includes('CIO')?'Thunderbolt / USB4':'USB')],
   [tr('速率'),port.device.dataRate||'—'],
   [tr('供电'),port.cable?.maxPowerW?`${port.cable.maxPowerW} W`:port.power?.watts!=null?hwWattsText(port.power.watts):'—']
  ];
 }else if(port.connected&&port.power){
  kpis=[
   [tr('协商功率'),port.power.pdWatts?`${port.power.pdWatts} W`:hwWattsText(port.power.watts)],
   [tr('电压'),port.power.voltageV!=null?`${port.power.voltageV} V`:'—'],
   [tr('电流'),port.power.currentA!=null?`${port.power.currentA} A`:'—']
  ];
 }
 const kpiHtml=kpis.length?`<div class="hw-kpis">${kpis.map(([k,v])=>`<div class="hw-kpi"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('')}</div>`:`<p class="form-note">${tr('此端口当前未连接设备或线缆。')}</p>`;

 // Display card
 let dispHtml='';
 if(disp&&m){
  const connName=port.dpLink?.tunneled?tr('Thunderbolt 隧道 DisplayPort'):port.portType==='hdmi'?'HDMI':'USB-C DisplayPort';
  const rows=[
   [tr('当前'),m.currentText],
   [tr('最高支持'),m.maxOfferedText],
   [tr('显示器 EDID 上限'),m.edidMaxText],
   [tr('像素时钟'),m.pixelClockMHz?`${m.pixelClockMHz} MHz`:''],
   [tr('所需 / 链路带宽'),m.requiredGbps&&m.effectiveGbps?`${m.requiredGbps} / ${m.effectiveGbps} Gbps`:''],
   [tr('连接方式'),connName]
  ].filter(([,v])=>v);
  dispHtml=`<div class="hw-block">
   <div class="hw-block-head"><strong>${esc(veil(disp.name))}</strong>${m.dscEstimated?`<span class="hw-pill">${tr('DSC (估算)')}</span>`:''}</div>
   <div class="hw-kv-list">${rows.map(([k,v])=>`<div class="hw-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
  </div>`;
 }

 // Cable & E-Marker card
 let cableHtml='';
 if(port.connected&&port.cable&&['usbc','thunderbolt'].includes(port.portType)){
  const c=port.cable;
  if(c.hasEMarker){
   const rows=[
    [tr('额定功率'),c.maxPowerW?`${c.maxPowerW} W (${c.maxVoltageV||20}V / ${c.maxCurrentA||5}A)`:''],
    [tr('最高速率'),c.maxSpeed||''],
    [tr('线缆类型'),c.optical?tr('光学线缆'):c.active?tr('主动线缆'):tr('被动线缆')],
    [tr('线长估算'),c.lengthHint||''],
    [tr('E-Marker 标识'),[c.vendorId,c.productId].filter(Boolean).join(' · ')]
   ].filter(([,v])=>v);
   cableHtml=`<div class="hw-block"><div class="hw-block-head"><strong>${tr('线缆 · E-Marker')}</strong><span class="hw-pill ok">${tr('已识别')}</span></div>
    ${rows.length?`<div class="hw-kv-list">${rows.map(([k,v])=>`<div class="hw-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`:''}
   </div>`;
  }else{
   cableHtml=`<div class="hw-block"><div class="hw-block-head"><strong>${tr('线缆')}</strong><span class="hw-pill warn">${tr('无 E-Marker')}</span></div>
    <p class="form-note">${tr('此线缆无 e-marker 芯片。USB-C 规范仅允许 3 A（60 W）以内的 USB 2.0 线缆省略该芯片。')}</p>
   </div>`;
  }
 }

 // USB Device card (when attached device and no display)
 let devHtml='';
 if(port.connected&&port.device&&!disp){
  const d=port.device;
  const rows=[
   [tr('厂商'),d.manufacturer||''],
   [tr('协议'),d.protocol||''],
   [tr('链路速率'),d.dataRate||''],
   [tr('VID / PID'),[d.vendorId,d.productId].filter(Boolean).join(' · ')],
   [tr('序列号'),d.serial?veil(d.serial):'']
  ].filter(([,v])=>v);
  devHtml=`<div class="hw-block"><div class="hw-block-head"><strong>${esc(veil(d.name||tr('已连接设备')))}</strong></div>
   <div class="hw-kv-list">${rows.map(([k,v])=>`<div class="hw-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
  </div>`;
 }

 // Power & Resistance card
 let pwrHtml='';
 if(port.connected&&port.power){
  const p=port.power;
  const rows=[
   [tr('方向'),p.role==='in'?tr('供电输入'):tr('向外供电')],
   [tr('实时功率'),p.watts!=null?`${hwWattsText(p.watts)}${p.voltageV!=null&&p.currentA!=null?` (${p.voltageV}V · ${p.currentA}A)`:''}`:''],
   [tr('协商上限'),p.pdWatts?`${p.pdWatts} W`:''],
   [tr('VCONN 供电'),p.vconnMw?`${p.vconnMw} mW`:''],
   [tr('链路电阻估算'),p.resistanceMohm?`${p.resistanceMohm} mΩ`:'']
  ].filter(([,v])=>v);
  const pdPills=(p.pdOptions||[]).map(o=>`<span class="hw-pill">${o.voltageV}V / ${o.currentA}A · ${o.watts}W</span>`).join('');
  pwrHtml=`<div class="hw-block"><div class="hw-block-head"><strong>${tr('功率与电阻')}</strong></div>
   <div class="hw-kv-list">${rows.map(([k,v])=>`<div class="hw-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
   ${pdPills?`<div class="hw-pd-list">${pdPills}</div>`:''}
  </div>`;
 }

 const techHtml=(['usbc','thunderbolt'].includes(port.portType)||pwrHtml)
  ?`<details class="hw-tech" open><summary>${tr('技术详情')}</summary>${hwPinoutHtml(port)}${pwrHtml}</details>`:'';

 const quickHtml=port.connected?hwPortCandidateFor(port,hw):'';
 const title=disp?`${port.label} · ${veil(disp.name)}`:port.device?.name?`${port.label} · ${veil(port.device.name)}`:port.label;
 modal(title,`<div class="hw-modal">${tabs}${warnHtml}${kpiHtml}${dispHtml}${cableHtml}${devHtml}${quickHtml}${techHtml}</div>`,'hw-port');
}

// MARK: Peripheral / Display Discovery Modal (`hw-add`)
function hwAddDialog(){
 if(!hwOn()){modal(tr('从本机外设添加'),`<p class="form-note">${tr('打开「设置 › 功能 › 本机设备」后可用。')}</p>`,'hw-add');return;}
 if(!demoMode&&nativeStore)hwRefresh(false);
 const hw=hwData();
 if(!hw){modal(tr('从本机外设添加'),`<p class="form-note">${tr('正在读取本机连接的显示器与外设…')}</p>`,'hw-add');return;}
 const {unmatched,matched}=hardwareCandidates(hw,state.assets);
 const rows=unmatched.map(c=>`<li>
  <span><b>${esc(veil(c.name))}</b> <span class="chip">${esc(hwPurposeLabel(c.purpose))}</span><br><span class="quiet-fact">${esc([c.provider,c.detail].filter(Boolean).join(' · '))}</span></span>
  <button class="button" data-action="hw-add" data-id="${esc(c.externalId)}">${tr('添加')}</button>
 </li>`).join('');
 const matchedHtml=matched.length?`<details class="hw-matched"><summary>${tr('已在资产板上的外设')} · ${formatCount(matched.length)}</summary><ul class="peer-list">${matched.map(({candidate,asset})=>`<li><span><b>${esc(veil(asset.name))}</b> <span class="quiet-fact">${esc(hwPurposeLabel(candidate.purpose))}</span></span><button class="text-button" data-action="hw-open-asset" data-id="${esc(asset.id)}">${tr('查看')}</button></li>`).join('')}</ul></details>`:'';

 modal(tr('从本机外设添加'),`${unmatched.length?`<ul class="peer-list hw-add-list">${rows}</ul>${unmatched.length>1?`<div class="modal-actions"><button class="button primary" data-action="hw-add-all">${tr('全部添加（{n} 项）',{n:unmatched.length})}</button></div>`:''}`:`<p class="quiet-fact">${tr('检测到的外设和显示器都已经记在资产板上')}</p>`}
  ${matchedHtml}
  <p class="form-note">${tr('把本机检测到的外接显示器、蓝牙/USB 外设、外接存储和带 E-Marker 线缆记成「设备」资产，并自动关联到这台 Mac。仅读取本机硬件，不联网。')}</p>`,'hw-add');
}

function hwAdd(externalIds){
 const hw=hwData();if(!hw)return;
 const {unmatched}=hardwareCandidates(hw,state.assets);
 const picked=externalIds.map(id=>unmatched.find(c=>c.externalId===id)).filter(Boolean);
 if(!picked.length)return;
 const local=hwLocalAsset();
 checkpoint();
 for(const c of picked){
  const rec={id:'asset-'+crypto.randomUUID(),...hardwareRecord(c)};
  state.assets.push(rec);
  if(local)linkAssets(state.assets,rec.id,local.id);
 }
 ensureBlock(state,'device');
 save();render();
 if(activeAsset&&!$('#detail').hidden)showDetail(activeAsset,{still:true,focus:false});
 if($('#modal')?.open){
  if($('#modal').dataset.view==='hw-add')hwAddDialog();
  else if($('#modal').dataset.view==='hw-port')hwPortDialog(hwOpenPortId);
 }
 toast(picked.length>1?tr('已添加 {n} 项外设',{n:picked.length}):tr('已添加 {name}',{name:picked[0].name}),true);
}

document.addEventListener('click',e=>{
 const el=e.target.closest('[data-action]');if(!el)return;
 const {action,id}=el.dataset;
 if(action==='hw-refresh'){hwAsked=0;hwBusy=0;if(hwRefresh(true))toast(tr('正在读取'));}
 else if(action==='hw-port')hwPortDialog(id);
 else if(action==='hw-add-open')hwAddDialog();
 else if(action==='hw-add')hwAdd([id]);
 else if(action==='hw-add-all'){const hw=hwData();if(hw)hwAdd(hardwareCandidates(hw,state.assets).unmatched.map(c=>c.externalId));}
 else if(action==='hw-open-asset'){$('#modal')?.close();showDetail(id,{focus:true});}
});
