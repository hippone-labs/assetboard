// 本机硬件与端口拓扑 (device-hardware.js): validates hardware telemetry, derives display/DSC/EDID bottleneck metrics,
// maps the 24-pin USB-C receptacle, and discovers external devices/displays/volumes/cables to add and link.
const test=require('node:test'),assert=require('node:assert/strict');
const H=require('../device-hardware.js');

test('parseDeviceHardware rejects bad input and clamps malformed telemetry',()=>{
 assert.equal(H.parseDeviceHardware(null),null);
 assert.equal(H.parseDeviceHardware({ok:false}),null);
 const clean=H.parseDeviceHardware({
  ok:true,
  uptimeSeconds:1234.6,
  power:{inputWatts:24.5,systemLoadWatts:999,batteryWatts:-18.4,adapter:{name:'96W Charger',watts:96,pdOptions:[{voltageV:20,currentA:4.7,watts:94},{voltageV:-5,currentA:1}]}},
  live:{cpuPercent:150,gpuPercent:12.4,memoryUsedBytes:8e9,memoryTotalBytes:16e9,thermalState:'nominal'},
  ports:[
   {id:'Port-USB-C@1',label:'Thunderbolt 1',portType:'thunderbolt',portNumber:1,connected:true,orientation:'normal',cable:{hasEMarker:true,maxPowerW:100,maxSpeed:'USB4 (40 Gbps)'}},
   {id:'bad-port',label:'Bad',portType:'serial'}
  ],
  displays:[{id:'1',name:'GB27V1',builtin:false,current:{width:3840,height:2160,refreshHz:144}}],
  volumes:[{name:'SSD',path:'/Volumes/SSD',totalBytes:1000,freeBytes:5000}],
  peripherals:[{kind:'hid',name:'Mouse',transport:'Bluetooth',batteryPercent:88}]
 });
 assert.equal(clean.uptimeSeconds,1235);
 assert.equal(clean.power.inputWatts,24.5);
 assert.equal(clean.power.systemLoadWatts,undefined);
 assert.equal(clean.power.batteryWatts,-18.4);
 assert.equal(clean.power.adapter.pdOptions.length,1);
 assert.equal(clean.live.cpuPercent,undefined);
 assert.equal(clean.live.gpuPercent,12);
 assert.equal(clean.ports.length,1);
 assert.equal(clean.volumes[0].freeBytes,1000);
 assert.equal(clean.peripherals[0].batteryPercent,88);
});

test('displayMetrics identifies DSC estimation and EDID refresh bottlenecks',()=>{
 const limited=H.displayMetrics(
  {current:{width:3840,height:2160,refreshHz:144},maxOffered:{width:3840,height:2160,refreshHz:144},edidMax:{width:3840,height:2160,refreshHz:160},pixelClockMHz:1296},
  {active:true,linkRate:'HBR3',laneCount:4}
 );
 assert.equal(limited.resLabel,'4K');
 assert.equal(limited.hzLabel,144);
 assert.equal(limited.linkLabel,'HBR3 ×4');
 assert.equal(limited.effectiveGbps,25.92);
 assert.equal(limited.pixelClockMHz,1296);
 assert.equal(limited.dscEstimated,true);
 assert.equal(limited.limited,true);

 const unconstrained=H.displayMetrics(
  {current:{width:3840,height:2160,refreshHz:60},maxOffered:{width:3840,height:2160,refreshHz:60},edidMax:{width:3840,height:2160,refreshHz:60}},
  {active:true,linkRate:'HBR3',laneCount:4}
 );
 assert.equal(unconstrained.dscEstimated,false);
 assert.equal(unconstrained.limited,false);
 assert.ok(unconstrained.pixelClockMHz>500&&unconstrained.pixelClockMHz<600);
});

test('pinoutModel maps disconnected, DP 4-lane, flipped VCONN, and DP 2-lane + USB3 correctly',()=>{
 const idle=H.pinoutModel({connected:false,orientation:'none'});
 assert.equal(idle.orientation,'none');
 assert.equal(idle.top.length,12);
 assert.equal(idle.bottom.length,12);
 assert.equal(idle.top.find(p=>p.pin==='A1').role,'gnd');
 assert.equal(idle.top.find(p=>p.pin==='A5').role,'idle');

 const dp4=H.pinoutModel({connected:true,orientation:'normal',transportsActive:['CC','DisplayPort'],dpLink:{active:true,laneCount:4}});
 assert.equal(dp4.top.find(p=>p.pin==='A5').label,'CC');
 assert.equal(dp4.top.find(p=>p.pin==='A10').label,'DP0');
 assert.equal(dp4.top.find(p=>p.pin==='A2').label,'DP2');
 assert.equal(dp4.top.find(p=>p.pin==='A8').label,'AUX');
 assert.equal(dp4.bottom.find(p=>p.pin==='B2').label,'DP1');
 assert.equal(dp4.bottom.find(p=>p.pin==='B11').label,'DP3');
 assert.equal(dp4.bottom.find(p=>p.pin==='B5').label,'-');

 const flipped=H.pinoutModel({connected:true,orientation:'flipped',transportsActive:['CC','DisplayPort'],dpLink:{active:true,laneCount:4},cable:{hasEMarker:true}});
 assert.equal(flipped.bottom.find(p=>p.pin==='B5').label,'CC');
 assert.equal(flipped.top.find(p=>p.pin==='A5').label,'VCONN');
 assert.equal(flipped.bottom.find(p=>p.pin==='B10').label,'DP0');

 const mixed=H.pinoutModel({connected:true,orientation:'normal',transportsActive:['CC','USB3','DisplayPort'],dpLink:{active:true,laneCount:2}});
 assert.equal(mixed.top.find(p=>p.pin==='A10').label,'DP0');
 assert.equal(mixed.top.find(p=>p.pin==='A2').label,'TX1');
 assert.equal(mixed.top.find(p=>p.pin==='A2').role,'usb');
 assert.equal(mixed.bottom.find(p=>p.pin==='B10').label,'RX1');
});

test('hardwareCandidates discovers displays/peripherals/volumes/cables and skips local Mac or existing records',()=>{
 const hw=H.deviceHardwareDemo();
 const localMac={id:'device-local-01',type:'device',name:'studio-book',source:'local',externalId:'01'};
 const existingDisplay={id:'d-ext',type:'device',name:'GB27V1',source:'hardware',externalId:'display:DEMO-GB27V1'};
 const cands=H.hardwareCandidates(hw,[localMac,existingDisplay]);
 assert.equal(cands.matched.length,1);
 assert.equal(cands.matched[0].asset.id,'d-ext');
 assert.ok(cands.unmatched.some(c=>c.kind==='peripheral'&&c.name==='G304 Lightspeed Mouse'));
 assert.ok(cands.unmatched.some(c=>c.kind==='volume'&&c.name==='Studio SSD'));
 assert.ok(cands.unmatched.some(c=>c.kind==='cable'));
 const rec=H.hardwareRecord(cands.unmatched[0]);
 assert.equal(rec.type,'device');
 assert.equal(rec.deviceKind,'other');
 assert.equal(rec.source,'hardware');
 assert.equal(H.hardwareMatch(localMac,cands.all[0]),false);
});
