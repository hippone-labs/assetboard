// 本机硬件与端口拓扑 (device-hardware.js): validates live hardware telemetry from DeviceHardware.swift, derives
// display link / DSC / EDID bottleneck metrics, maps the 24-pin USB-C receptacle state, and discovers external displays,
// peripherals, volumes, and E-Marker cables that can be recorded as `device` assets linked to this Mac.
// Pure: no DOM, no tr(), so node tests run it (tests/device-hardware.test.js); device-hardware-view.js asks and draws.
// Telemetry stays strictly in memory and is never written to board.json, backups, exports, or peer sync.
(function(){
 const node=typeof module!=='undefined'&&module.exports;
 const REFRESH_MS=10000;
 const RATE_EFF_GBPS={RBR:1.296,HBR:2.16,HBR2:4.32,HBR3:6.48,UHBR10:9.67,'UHBR13.5':13.05,UHBR20:19.34};
 const text=(v,max=100)=>typeof v==='string'?v.trim().slice(0,max):'';
 const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
 const bool=v=>v===true;

 function cleanMode(m){
  if(!m||typeof m!=='object')return null;
  const width=num(m.width,1,32768),height=num(m.height,1,32768);if(!width||!height)return null;
  const refreshHz=num(m.refreshHz,1,1000);
  return {width:Math.round(width),height:Math.round(height),...(refreshHz!=null?{refreshHz:Math.round(refreshHz*10)/10}:{})};
 }
 function cleanPdOptions(list){
  return (Array.isArray(list)?list:[]).slice(0,12).map(o=>{
   if(!o||typeof o!=='object')return null;
   const voltageV=num(o.voltageV,1,100),currentA=num(o.currentA,0.1,20),watts=num(o.watts,1,500);
   if(!voltageV||!currentA)return null;
   return {voltageV,currentA,watts:watts??Math.round(voltageV*currentA)};
  }).filter(Boolean);
 }
 function cleanAdapter(ad){
  if(!ad||typeof ad!=='object')return null;
  const name=text(ad.name,100),manufacturer=text(ad.manufacturer,80),serial=text(ad.serial,60);
  const watts=num(ad.watts,0,500),voltageV=num(ad.voltageV,0,100),currentA=num(ad.currentA,0,25),pdOptions=cleanPdOptions(ad.pdOptions);
  if(!name&&watts==null&&!pdOptions.length)return null;
  return {...(name?{name}:{}),...(manufacturer?{manufacturer}:{}),...(serial?{serial}:{}),...(watts!=null?{watts:Math.round(watts)}:{}),...(voltageV!=null?{voltageV}:{}),...(currentA!=null?{currentA}:{}),...(pdOptions.length?{pdOptions}:{})};
 }
 function cleanPower(p){
  if(!p||typeof p!=='object')return {};
  const out={},fields=[['inputWatts',0,500],['systemLoadWatts',0,500],['batteryWatts',-500,500],['voltageV',0,100],['currentA',0,30],['temperatureC',0,120]];
  for(const [k,min,max] of fields){const v=num(p[k],min,max);if(v!=null)out[k]=v;}
  const adapter=cleanAdapter(p.adapter);if(adapter)out.adapter=adapter;
  return out;
 }
 function cleanLive(l){
  if(!l||typeof l!=='object')return {};
  const out={};
  const cpu=num(l.cpuPercent,0,100),gpu=num(l.gpuPercent,0,100),memUsed=num(l.memoryUsedBytes,0,1e15),memTotal=num(l.memoryTotalBytes,0,1e15),temp=num(l.temperatureC,0,120);
  if(cpu!=null)out.cpuPercent=Math.round(cpu);
  if(gpu!=null)out.gpuPercent=Math.round(gpu);
  if(memUsed!=null)out.memoryUsedBytes=memUsed;
  if(memTotal!=null)out.memoryTotalBytes=memTotal;
  if(temp!=null)out.temperatureC=Math.round(temp);
  if(['nominal','fair','serious','critical'].includes(l.thermalState))out.thermalState=l.thermalState;
  return out;
 }
 function cleanCable(c){
  if(!c||typeof c!=='object')return null;
  const maxPowerW=num(c.maxPowerW,0,500),maxCurrentA=num(c.maxCurrentA,0,20),maxVoltageV=num(c.maxVoltageV,0,100),specRev=num(c.specRev,1,10);
  return {
   hasEMarker:bool(c.hasEMarker),active:bool(c.active),optical:bool(c.optical),
   ...(maxPowerW!=null?{maxPowerW:Math.round(maxPowerW)}:{}),...(maxCurrentA!=null?{maxCurrentA}:{}),...(maxVoltageV!=null?{maxVoltageV}:{}),
   ...(text(c.maxSpeed,40)?{maxSpeed:text(c.maxSpeed,40)}:{}),...(text(c.lengthHint,20)?{lengthHint:text(c.lengthHint,20)}:{}),
   ...(text(c.vendorId,16)?{vendorId:text(c.vendorId,16)}:{}),...(text(c.productId,16)?{productId:text(c.productId,16)}:{}),
   ...(specRev!=null?{specRev:Math.round(specRev)}:{})
  };
 }
 function cleanPort(p){
  if(!p||typeof p!=='object')return null;
  const id=text(p.id,80),label=text(p.label,60),portType=text(p.portType,20);
  if(!id||!label||!['thunderbolt','usbc','hdmi','magsafe','sd'].includes(portType))return null;
  const strList=list=>(Array.isArray(list)?list:[]).map(x=>text(x,30)).filter(Boolean).slice(0,12);
  const pinConfig={};
  if(p.pinConfig&&typeof p.pinConfig==='object')for(const k of ['tx1','rx1','tx2','rx2','sbu1','sbu2']){const v=num(p.pinConfig[k],0,64);if(v!=null)pinConfig[k]=Math.round(v);}
  let device=null;
  if(p.device&&typeof p.device==='object'){
   const name=text(p.device.name,100),mfg=text(p.device.manufacturer,80),rate=text(p.device.dataRate,40),proto=text(p.device.protocol,40);
   const vid=text(p.device.vendorId,16),pid=text(p.device.productId,16),serial=text(p.device.serial,60);
   if(name||rate)device={...(name?{name}:{}),...(mfg?{manufacturer:mfg}:{}),...(rate?{dataRate:rate}:{}),...(proto?{protocol:proto}:{}),...(vid?{vendorId:vid}:{}),...(pid?{productId:pid}:{}),...(serial?{serial}:{})};
  }
  let dpLink=null;
  if(p.dpLink&&typeof p.dpLink==='object'){
   const laneCount=num(p.dpLink.laneCount,0,8),maxLaneCount=num(p.dpLink.maxLaneCount,0,8),linkRate=text(p.dpLink.linkRate,40);
   if(linkRate||laneCount!=null)dpLink={active:bool(p.dpLink.active),linkRate,laneCount:laneCount??0,maxLaneCount:maxLaneCount??0,tunneled:bool(p.dpLink.tunneled)};
  }
  let power=null;
  if(p.power&&typeof p.power==='object'&&['in','out'].includes(p.power.role)){
   power={role:p.power.role};
   for(const [k,min,max] of [['voltageV',0,100],['currentA',0,30],['watts',0,500],['pdWatts',0,500],['vconnMw',0,5000],['resistanceMohm',0,5000]]){
    const v=num(p.power[k],min,max);if(v!=null)power[k]=v;
   }
   const pdOptions=cleanPdOptions(p.power.pdOptions);if(pdOptions.length)power.pdOptions=pdOptions;
  }
  return {
   id,label,portType,portNumber:num(p.portNumber,0,32)??0,connected:bool(p.connected),
   orientation:['normal','flipped','none'].includes(p.orientation)?p.orientation:'none',
   transportsSupported:strList(p.transportsSupported),transportsActive:strList(p.transportsActive),
   dpPinAssignment:bool(p.dpPinAssignment),
   ...(Object.keys(pinConfig).length?{pinConfig}:{}),
   ...(cleanCable(p.cable)?{cable:cleanCable(p.cable)}:{}),
   ...(device?{device}:{}),...(dpLink?{dpLink}:{}),...(power?{power}:{}),
   ...(text(p.displayId,40)?{displayId:text(p.displayId,40)}:{})
  };
 }
 function cleanDisplay(d){
  if(!d||typeof d!=='object')return null;
  const id=text(d.id,40),name=text(d.name,100);if(!id||!name)return null;
  const current=cleanMode(d.current),maxOffered=cleanMode(d.maxOffered),edidMax=cleanMode(d.edidMax),pixelClockMHz=num(d.pixelClockMHz,1,20000);
  return {
   id,name,builtin:bool(d.builtin),
   ...(text(d.vendorId,16)?{vendorId:text(d.vendorId,16)}:{}),...(text(d.productId,16)?{productId:text(d.productId,16)}:{}),
   ...(text(d.manufacturer,40)?{manufacturer:text(d.manufacturer,40)}:{}),...(text(d.serial,60)?{serial:text(d.serial,60)}:{}),
   ...(current?{current}:{}),...(maxOffered?{maxOffered}:{}),...(edidMax?{edidMax}:{}),
   ...(pixelClockMHz!=null?{pixelClockMHz}:{})
  };
 }
 function cleanVolume(v){
  if(!v||typeof v!=='object')return null;
  const name=text(v.name,100),path=text(v.path,240),total=num(v.totalBytes,1,1e17),free=num(v.freeBytes,0,1e17);
  if(!name||!total)return null;
  return {name,path,totalBytes:total,freeBytes:Math.min(free??0,total),external:v.external!==false};
 }
 function cleanPeripheral(x){
  if(!x||typeof x!=='object')return null;
  const kind=['hid','usb'].includes(x.kind)?x.kind:'usb',name=text(x.name,100);if(!name)return null;
  const batteryPercent=num(x.batteryPercent,0,100);
  return {
   kind,name,transport:text(x.transport,40)||'USB',
   ...(text(x.manufacturer,80)?{manufacturer:text(x.manufacturer,80)}:{}),
   ...(text(x.vendorId,16)?{vendorId:text(x.vendorId,16)}:{}),...(text(x.productId,16)?{productId:text(x.productId,16)}:{}),
   ...(text(x.serial,80)?{serial:text(x.serial,80)}:{}),
   ...(batteryPercent!=null?{batteryPercent:Math.round(batteryPercent)}:{}),
   ...(text(x.speed,30)?{speed:text(x.speed,30)}:{})
  };
 }

 // Validates a raw bridge answer from DeviceHardware.swift → normalized snapshot or null.
 function parseDeviceHardware(r){
  if(!r||r.ok!==true)return null;
  const uptimeSeconds=num(r.uptimeSeconds,0,1e9);
  return {
   at:typeof r.at==='string'&&!isNaN(Date.parse(r.at))?r.at:new Date().toISOString(),
   uptimeSeconds:uptimeSeconds!=null?Math.round(uptimeSeconds):null,
   power:cleanPower(r.power),
   live:cleanLive(r.live),
   ports:(Array.isArray(r.ports)?r.ports:[]).slice(0,32).map(cleanPort).filter(Boolean),
   displays:(Array.isArray(r.displays)?r.displays:[]).slice(0,16).map(cleanDisplay).filter(Boolean),
   volumes:(Array.isArray(r.volumes)?r.volumes:[]).slice(0,32).map(cleanVolume).filter(Boolean),
   peripherals:(Array.isArray(r.peripherals)?r.peripherals:[]).slice(0,64).map(cleanPeripheral).filter(Boolean)
  };
 }

 const resTag=(w,h)=>w>=6000?'6K':w>=5000?'5K':w>=3800?'4K':w>=2500?'2K':w>=1900?'FHD':w&&h?`${w}×${h}`:'';
 function formatMode(m){if(!m)return '';const hz=m.refreshHz?` @ ${Math.round(m.refreshHz)} Hz`:'';return `${m.width} × ${m.height}${hz}`;}
 // Display link bandwidth, pixel clock, DSC estimation, and EDID vs macOS ceiling comparison.
 function displayMetrics(display,dpLink){
  const cur=display?.current||null,maxOffered=display?.maxOffered||cur||null,edidMax=display?.edidMax||null;
  const rateRaw=String(dpLink?.linkRate||''),rateMatch=rateRaw.toUpperCase().match(/^(UHBR13\.5|UHBR20|UHBR10|HBR3|HBR2|HBR|RBR)\b/);
  const rateKey=rateMatch?rateMatch[1]:'',lanes=dpLink?.laneCount||0;
  const linkLabel=rateKey?(lanes?`${rateKey} ×${lanes}`:rateKey):rateRaw&&rateRaw!=='No Link'?(lanes?`${rateRaw} ×${lanes}`:rateRaw):'';
  const effectiveGbps=rateKey&&lanes?(RATE_EFF_GBPS[rateKey]||0)*lanes:0;
  const cvtClock=cur?.width&&cur?.height&&cur?.refreshHz?+(((cur.width+80)*(cur.height+62)*cur.refreshHz)/1e6).toFixed(1):null;
  const rawPclk=num(display?.pixelClockMHz,1,20000);
  const pixelClockMHz=rawPclk!=null&&(!cvtClock||rawPclk<=cvtClock*1.25)?+rawPclk.toFixed(1):cvtClock;
  const requiredGbps=pixelClockMHz?+(pixelClockMHz*24/1000).toFixed(2):null;
  const dscEstimated=!!(effectiveGbps>0&&requiredGbps&&requiredGbps>effectiveGbps);
  const limited=!!(edidMax&&maxOffered&&((edidMax.width||0)>(maxOffered.width||0)||((edidMax.width||0)===(maxOffered.width||0)&&(edidMax.height||0)===(maxOffered.height||0)&&(edidMax.refreshHz||0)>(maxOffered.refreshHz||0)+1)));
  return {
   resLabel:cur?resTag(cur.width,cur.height):'',
   hzLabel:cur?.refreshHz?Math.round(cur.refreshHz):null,
   currentText:formatMode(cur),
   maxOfferedText:formatMode(maxOffered),
   edidMaxText:formatMode(edidMax),
   linkLabel,effectiveGbps:+effectiveGbps.toFixed(2),pixelClockMHz,requiredGbps,dscEstimated,limited
  };
 }

 // 24-pin USB-C receptacle layout (A1..A12 top row, B12..B1 bottom row), mapping active DP Alt Mode / USB3 / USB2 / PD roles.
 function pinoutModel(port){
  const topNames=['A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12'];
  const botNames=['B12','B11','B10','B9','B8','B7','B6','B5','B4','B3','B2','B1'];
  const connected=!!port?.connected&&port?.orientation!=='none',flipped=port?.orientation==='flipped';
  const active=new Set(port?.transportsActive||[]);
  const dpActive=connected&&(active.has('DisplayPort')||!!port?.dpLink?.active||!!port?.dpLink?.laneCount||!!port?.dpPinAssignment);
  const usb3Active=connected&&(active.has('USB3')||active.has('CIO'));
  const cioActive=connected&&active.has('CIO');
  const usb2Active=connected&&active.has('USB2');
  const hasVconn=connected&&(!!port?.cable?.hasEMarker||!!port?.cable?.active||(port?.power?.vconnMw||0)>0);
  const dpLanes=dpActive?(port?.dpLink?.laneCount||(usb3Active&&!cioActive?2:4)):0;
  const pins=port?.pinConfig||{};
  const labelMap=new Map(),roleMap=new Map();
  const pair=(names,label,role)=>{for(const n of names){labelMap.set(n,label);roleMap.set(n,role);}};
  for(const n of [...topNames,...botNames]){labelMap.set(n,'-');roleMap.set(n,'idle');}
  for(const n of ['A1','A12','B12','B1']){labelMap.set(n,'GND');roleMap.set(n,'gnd');}
  if(connected){
   for(const n of ['A4','A9','B9','B4']){labelMap.set(n,'VBUS');roleMap.set(n,'vbus');}
   const ccPin=flipped?'B5':'A5',vconnPin=flipped?'A5':'B5';
   labelMap.set(ccPin,'CC');roleMap.set(ccPin,'cc');
   if(hasVconn){labelMap.set(vconnPin,'VCONN');roleMap.set(vconnPin,'cc');}
   if(usb2Active){labelMap.set(flipped?'B6':'A6','D+');roleMap.set(flipped?'B6':'A6','usb');labelMap.set(flipped?'B7':'A7','D-');roleMap.set(flipped?'B7':'A7','usb');}
   if(dpActive){
    labelMap.set('A8','AUX');roleMap.set('A8','aux');labelMap.set('B8','AUX');roleMap.set('B8','aux');
    if(dpLanes>=4){
     pair(flipped?['A10','A11']:['B10','B11'],'DP3','dp');
     pair(flipped?['B2','B3']:['A2','A3'],'DP2','dp');
     pair(flipped?['A2','A3']:['B2','B3'],'DP1','dp');
     pair(flipped?['B10','B11']:['A10','A11'],'DP0','dp');
    }else{
     pair(flipped?['A2','A3']:['B2','B3'],'DP1','dp');
     pair(flipped?['B10','B11']:['A10','A11'],'DP0','dp');
     if(usb3Active){
      pair(flipped?['B2','B3']:['A2','A3'],flipped?'TX2':'TX1','usb');
      pair(flipped?['A10','A11']:['B10','B11'],flipped?'RX2':'RX1','usb');
     }
    }
   }else if(cioActive){
    pair(['A2','A3'],'TX1','usb');pair(['B10','B11'],'RX1','usb');
    pair(['B2','B3'],'TX2','usb');pair(['A10','A11'],'RX2','usb');
    if(pins.sbu1){labelMap.set('A8','SBU1');roleMap.set('A8','aux');}
    if(pins.sbu2){labelMap.set('B8','SBU2');roleMap.set('B8','aux');}
   }else if(usb3Active){
    const useSide2=flipped||(pins.tx2&&!pins.tx1);
    pair(useSide2?['B2','B3']:['A2','A3'],useSide2?'TX2':'TX1','usb');
    pair(useSide2?['A10','A11']:['B10','B11'],useSide2?'RX2':'RX1','usb');
   }
  }
  const make=names=>names.map(pin=>({pin,label:labelMap.get(pin),role:roleMap.get(pin)}));
  return {orientation:connected?(flipped?'flipped':'normal'):'none',top:make(topNames),bottom:make(botNames)};
 }

 // Matches a hardware discovery candidate against existing board assets (never this Mac's own local/peer record).
 function hardwareMatch(asset,candidate){
  if(!asset||!candidate||asset.source==='local'||asset.source==='peer')return false;
  if(asset.source==='hardware'&&asset.externalId&&asset.externalId===candidate.externalId)return true;
  if(candidate.serial&&asset.serial&&String(asset.serial).toUpperCase()===String(candidate.serial).toUpperCase())return true;
  if(asset.type==='device'&&asset.name&&candidate.name&&asset.name.trim().toLowerCase()===candidate.name.trim().toLowerCase())return true;
  return false;
 }
 function hardwareCandidates(hw,assets=[]){
  if(!hw)return {all:[],unmatched:[],matched:[]};
  const all=[],seen=new Set();
  const push=item=>{if(!item?.externalId||!item?.name||seen.has(item.externalId))return;seen.add(item.externalId);all.push(item);};
  for(const d of hw.displays||[]){
   if(d.builtin)continue;
   const mode=d.edidMax||d.maxOffered||d.current;
   const detail=[mode?formatMode(mode):'',d.manufacturer||''].filter(Boolean).join(' · ');
   push({
    kind:'display',purpose:'显示器',deviceKind:'other',
    externalId:'display:'+(d.serial||`${d.vendorId||'0'}:${d.productId||'0'}:${d.name}`),
    name:d.name,provider:d.manufacturer||'',serial:d.serial||'',detail,notes:detail
   });
  }
  for(const p of hw.peripherals||[]){
   const purpose=p.transport==='Bluetooth'?'蓝牙外设':p.kind==='hid'?'外设':'USB 外设';
   const detail=[p.transport,p.speed||'',p.batteryPercent!=null?`${p.batteryPercent}%`:''].filter(Boolean).join(' · ');
   push({
    kind:'peripheral',purpose,deviceKind:'other',
    externalId:`${p.kind}:`+(p.serial||`${p.vendorId||'0'}:${p.productId||'0'}:${p.name}`),
    name:p.name,provider:p.manufacturer||'',serial:p.serial||'',detail,notes:detail,
    ...(p.batteryPercent!=null?{batteryPercent:p.batteryPercent}:{})
   });
  }
  for(const v of hw.volumes||[]){
   if(!v.external)continue;
   const gb=v.totalBytes>=1e12?`${+(v.totalBytes/1e12).toFixed(v.totalBytes>=1e13?0:1)} TB`:`${Math.round(v.totalBytes/1e9)} GB`;
   push({
    kind:'volume',purpose:'外接存储',deviceKind:'other',
    externalId:'volume:'+v.name,name:v.name,provider:'',serial:'',detail:gb,notes:v.path||gb
   });
  }
  for(const port of hw.ports||[]){
   if(!port.connected||!port.cable?.hasEMarker)continue;
   const c=port.cable;
   const name=[c.maxSpeed||'USB-C',c.maxPowerW?`${c.maxPowerW}W`:'',port.device?.name?`(${port.device.name})`:''].filter(Boolean).join(' ');
   const detail=[c.maxPowerW?`${c.maxPowerW} W`:'',c.maxSpeed||'',c.lengthHint||'',c.active?'Active':''].filter(Boolean).join(' · ');
   push({
    kind:'cable',purpose:'USB-C 线缆',deviceKind:'other',
    externalId:`cable:${c.vendorId||'0'}:${c.productId||'0'}:${c.maxPowerW||''}:${c.maxSpeed||''}`,
    name:name||'USB-C E-Marker 线缆',provider:'',serial:'',detail,notes:detail
   });
  }
  const matched=[],unmatched=[];
  for(const c of all){
   const hit=(assets||[]).find(a=>hardwareMatch(a,c));
   if(hit)matched.push({candidate:c,asset:hit});else unmatched.push(c);
  }
  return {all,unmatched,matched};
 }
 function hardwareRecord(c){
  if(!c)return null;
  return {
   type:'device',name:c.name,provider:c.provider||'',purpose:c.purpose||'',deviceKind:c.deviceKind||'other',
   account:'',reason:'',date:'',dateKind:'expire',cycle:'',cost:'未知',url:'',notes:c.notes||'',
   ...(c.serial?{serial:c.serial}:{}),source:'hardware',externalId:c.externalId,art:'generic'
  };
 }

 // Made-up hardware snapshot for the demo board (`demo-m1`, studio-book), never touching real hardware.
 function deviceHardwareDemo(){
  return {
   at:new Date().toISOString(),
   uptimeSeconds:19*60+24,
   power:{
    inputWatts:11,systemLoadWatts:11,batteryWatts:0,voltageV:20.1,currentA:0.55,temperatureC:41,
    adapter:{name:'96W USB-C Power Adapter',manufacturer:'Apple Inc.',watts:96,voltageV:20,currentA:4.7,serial:'DEMO96W001',
     pdOptions:[{voltageV:5,currentA:3,watts:15},{voltageV:9,currentA:3,watts:27},{voltageV:15,currentA:3,watts:45},{voltageV:20,currentA:4.7,watts:94}]}
   },
   live:{cpuPercent:24,memoryUsedBytes:Math.round(8.6*2**30),memoryTotalBytes:18*2**30,gpuPercent:0,temperatureC:41,thermalState:'nominal'},
   displays:[{
    id:'demo-disp-1',name:'GB27V1',builtin:false,vendorId:'0x1e6d',productId:'0x7709',manufacturer:'LG',serial:'DEMO-GB27V1',
    current:{width:3840,height:2160,refreshHz:144},
    maxOffered:{width:3840,height:2160,refreshHz:144},
    edidMax:{width:3840,height:2160,refreshHz:160},
    pixelClockMHz:1296.0
   }],
   ports:[
    {
     id:'Port-USB-C@1',label:'Thunderbolt 1',portType:'thunderbolt',portNumber:1,connected:true,orientation:'normal',
     transportsSupported:['CC','USB2','USB3','CIO','DisplayPort'],transportsActive:['CC','USB3'],dpPinAssignment:false,
     pinConfig:{tx1:6,rx1:5,tx2:0,rx2:0,sbu1:0,sbu2:0},
     cable:{hasEMarker:true,active:false,optical:false,maxPowerW:100,maxCurrentA:5,maxVoltageV:20,maxSpeed:'USB4 (40 Gbps)',lengthHint:'~1m',vendorId:'0x25a4',productId:'0x7e10',specRev:3},
     device:{name:'RTL9210B-CG NVMe',manufacturer:'Realtek',dataRate:'10 Gbps',protocol:'USB 3.2 Gen 2',vendorId:'0x0bda',productId:'0x9210',serial:'DEMO-NVME-01'},
     power:{role:'out',voltageV:5.05,currentA:0.84,watts:4.2,pdWatts:15,vconnMw:110}
    },
    {
     id:'Port-USB-C@2',label:'Thunderbolt 2',portType:'thunderbolt',portNumber:2,connected:true,orientation:'normal',
     transportsSupported:['CC','USB2','USB3','CIO','DisplayPort'],transportsActive:['CC','DisplayPort'],dpPinAssignment:true,
     pinConfig:{tx1:9,rx1:10,tx2:11,rx2:12,sbu1:2,sbu2:1},
     cable:{hasEMarker:false,active:false,optical:false},
     dpLink:{active:true,linkRate:'HBR3',laneCount:4,maxLaneCount:4,tunneled:false},
     displayId:'demo-disp-1',
     power:{role:'out',voltageV:5.0,currentA:0.12,watts:0.6,pdWatts:15}
    },
    {
     id:'Port-HDMI@1',label:'HDMI',portType:'hdmi',portNumber:1,connected:false,orientation:'none',
     transportsSupported:['DisplayPort'],transportsActive:[],dpPinAssignment:false
    },
    {
     id:'Port-MagSafe 3@1',label:'MagSafe 3',portType:'magsafe',portNumber:1,connected:true,orientation:'normal',
     transportsSupported:['CC'],transportsActive:['CC'],dpPinAssignment:false,
     power:{role:'in',voltageV:20.0,currentA:0.55,watts:11,pdWatts:94,resistanceMohm:142,
      pdOptions:[{voltageV:5,currentA:3,watts:15},{voltageV:9,currentA:3,watts:27},{voltageV:15,currentA:3,watts:45},{voltageV:20,currentA:4.7,watts:94}]}
    }
   ],
   volumes:[{name:'Studio SSD',path:'/Volumes/Studio SSD',totalBytes:2e12,freeBytes:8.2e11,external:true}],
   peripherals:[
    {kind:'hid',name:'G304 Lightspeed Mouse',transport:'Bluetooth',vendorId:'0x046d',productId:'0xc53f',batteryPercent:90,serial:'AA-BB-CC-01'},
    {kind:'hid',name:'Keychron K3',transport:'Bluetooth',vendorId:'0x05ac',productId:'0x024f',batteryPercent:74,serial:'AA-BB-CC-02'}
   ]
  };
 }

 const api={HW_REFRESH_MS:REFRESH_MS,parseDeviceHardware,displayMetrics,pinoutModel,hardwareMatch,hardwareCandidates,hardwareRecord,deviceHardwareDemo};
 if(node)module.exports=api;else Object.assign(window,api);
})();
