// 类别头部属性汇总 (category-summary.js): unit tests across all 14 asset categories and filter keys.
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../category-summary.js');

const now=new Date('2026-11-30T12:00:00Z');
const rates={USD:1,CNY:7.1,EUR:0.92};

test('domain facts and filtering: registrars, auto-renew off, ICP, mounted, due and cost',()=>{
 const assets=[
  {id:'s1',type:'server',name:'edge-vps',ips:['203.0.113.10'],provider:'Vultr',host:'203.0.113.10',links:['d1']},
  {id:'d1',type:'domain',name:'one.dev',provider:'Namecheap',dnsHost:'Cloudflare',autoRenew:'off',icp:'京ICP备123号',date:'2026-12-10',dateKind:'expire',cycle:'yearly',cost:'$14 / 年',links:['s1']},
  {id:'d2',type:'domain',name:'two.org',provider:'Cloudflare',autoRenew:'on',date:'2026-11-25',dateKind:'expire',cycle:'yearly',cost:'$10 / 年',registryHold:'client'},
  {id:'d3',type:'domain',name:'three.net',provider:'Namecheap',autoRenew:'on',date:'2027-08-01',dateKind:'expire',cycle:'yearly',cost:'$12 / 年'}
 ];
 const domains=assets.filter(a=>a.type==='domain');
 const f=C.categoryFacts('domain',domains,assets,{now,currency:'USD',rates});
 assert.equal(f.total,3);
 assert.deepEqual(f.registrars,[{value:'Namecheap',count:2},{value:'Cloudflare',count:1}]);
 assert.equal(f.dnsCount,1);
 assert.equal(f.autoRenewOff,1);
 assert.equal(f.icpCount,1);
 assert.equal(f.mountedCount,1);
 assert.equal(f.unmountedCount,2);
 assert.equal(f.registryAlertCount,1);
 assert.equal(f.due.overdue,1);
 assert.equal(f.due.soon,1);
 assert.equal(f.due.nearest.asset.id,'d1');
 assert.equal(f.cost.yearly,36);

 assert.deepEqual(C.categoryFilterItems('domain',domains,assets,'provider:Namecheap',{now}).map(a=>a.id),['d1','d3']);
 assert.deepEqual(C.categoryFilterItems('domain',domains,assets,'flag:autoRenewOff',{now}).map(a=>a.id),['d1']);
 assert.deepEqual(C.categoryFilterItems('domain',domains,assets,'flag:icp',{now}).map(a=>a.id),['d1']);
 assert.deepEqual(C.categoryFilterItems('domain',domains,assets,'flag:alert',{now}).map(a=>a.id),['d2']);
 assert.deepEqual(C.categoryFilterItems('domain',domains,assets,'flag:unmounted',{now}).map(a=>a.id),['d2','d3']);
 assert.deepEqual(C.categoryFilterItems('domain',domains,assets,'flag:due',{now}).map(a=>a.id),['d1','d2']);
});

test('server, device, subscription, ai, repository, database, license facts & filters',()=>{
 const assets=[
  {id:'srv1',type:'server',name:'cloud-1',provider:'Vultr',host:'203.0.113.5',ips:['203.0.113.5'],links:['db1'],cost:'$6 / 月',cycle:'monthly'},
  {id:'srv2',type:'server',name:'home-nas',provider:'自建',ips:['192.168.1.20']},
  {id:'dev1',type:'device',name:'studio-book',source:'local',deviceKind:'mac',disk:{total:1e12,free:5e10}},
  {id:'dev2',type:'device',name:'iphone',deviceKind:'iphone',date:'2026-12-12',dateKind:'expire'},
  {id:'sub1',type:'subscription',name:'Figma',cycle:'monthly',cost:'$12 / 月',date:'2026-12-08',dateKind:'renew',promotion:{start:'2026-11-01',end:'2027-01-01',amount:6,regularAmount:12,currency:'USD'}},
  {id:'sub2',type:'subscription',name:'FreeTool',cost:'免费'},
  {id:'ai1',type:'ai',name:'Claude Max',provider:'Anthropic',cost:'$100 / 月',cycle:'monthly'},
  {id:'ai2',type:'ai',name:'OpenAI Credit',provider:'OpenAI',creditExpiry:true,stopped:true},
  {id:'rep1',type:'repository',name:'me/app',event:'私有仓库',pushedAt:'2026-11-28T00:00:00Z',localPath:'~/code/app',ciRun:{state:'failure'}},
  {id:'rep2',type:'repository',name:'me/old',event:'已归档',pushedAt:'2025-01-01T00:00:00Z',ciRun:{state:'success'}},
  {id:'db1',type:'database',name:'auth-db',provider:'Supabase',cost:'免费',keepAlive:{url:'https://x.test/health'},links:['srv1']},
  {id:'lic1',type:'license',name:'Raycast',provider:'Raycast',cost:'$80',billingType:'one_off'}
 ];

 const sf=C.categoryFacts('server',assets.filter(a=>a.type==='server'),assets,{now,probe:a=>a.id==='srv2'?{online:false,tone:'red'}:{online:true,tone:''}});
 assert.equal(sf.cloudCount,1);assert.equal(sf.localCount,1);assert.equal(sf.sshCount,1);assert.equal(sf.mountedAssets,1);assert.equal(sf.probeOffline,1);
 assert.deepEqual(C.categoryFilterItems('server',assets.filter(a=>a.type==='server'),assets,'flag:offline',{now,probe:a=>a.id==='srv2'?{online:false,tone:'red'}:{online:true,tone:''}}).map(a=>a.id),['srv2']);

 const df=C.categoryFacts('device',assets.filter(a=>a.type==='device'),assets,{now,hwSummary:{connected:3,total:4,warn:1,firstPortId:'Port-USB-C@1',unmatched:2}});
 assert.equal(df.diskTightCount,1);assert.equal(df.localDiskUsed,95);assert.equal(df.hwPortsConnected,3);assert.equal(df.hwPortsWarn,1);assert.equal(df.hwUnmatched,2);
 assert.deepEqual(C.categoryFilterItems('device',assets.filter(a=>a.type==='device'),assets,'flag:diskTight',{now}).map(a=>a.id),['dev1']);

 const subf=C.categoryFacts('subscription',assets.filter(a=>a.type==='subscription'),assets,{now});
 assert.equal(subf.promoCount,1);assert.equal(subf.freeCount,1);assert.equal(subf.recurringCount,1);

 const aif=C.categoryFacts('ai',assets.filter(a=>a.type==='ai'),assets,{now});
 assert.equal(aif.activeCount,1);assert.equal(aif.stoppedCount,1);assert.equal(aif.creditCount,1);

 const repf=C.categoryFacts('repository',assets.filter(a=>a.type==='repository'),assets,{now});
 assert.equal(repf.privateCount,1);assert.equal(repf.archivedCount,1);assert.equal(repf.recent30dCount,1);assert.equal(repf.ciFail,1);assert.equal(repf.ciOk,1);assert.equal(repf.localPathCount,1);
 assert.deepEqual(C.categoryFilterItems('repository',assets.filter(a=>a.type==='repository'),assets,'flag:ciFail',{now}).map(a=>a.id),['rep1']);

 const dbf=C.categoryFacts('database',assets.filter(a=>a.type==='database'),assets,{now});
 assert.equal(dbf.sleepCount,1);assert.equal(dbf.keepAliveCount,1);assert.equal(dbf.hostedCount,1);

 const licf=C.categoryFacts('license',assets.filter(a=>a.type==='license'),assets,{now});
 assert.equal(licf.oneOffCount,1);assert.equal(licf.recurringCount,0);
});

test('bankcard, phone, appleid and google facts & verification/recovery gaps',()=>{
 const assets=[
  {id:'c1',type:'bankcard',name:'Visa 1',network:'Visa',region:'HK',links:['s1']},
  {id:'c2',type:'bankcard',name:'MC 2',network:'Mastercard',region:'US',cardStatus:'frozen'},
  {id:'s1',type:'subscription',name:'Sub',date:'2026-12-05',dateKind:'renew',cycle:'monthly',cost:'$5 / 月',links:['c1']},
  {id:'p1',type:'phone',name:'giffgaff',provider:'giffgaff',region:'GB',links:['ap1']},
  {id:'ap1',type:'appleid',name:'UK ID',region:'GB',mfa:'totp',links:['p1']},
  {id:'ap2',type:'appleid',name:'JP ID',region:'JP'}
 ];
 const cf=C.categoryFacts('bankcard',assets.filter(a=>a.type==='bankcard'),assets,{now});
 assert.equal(cf.troubleCount,1);assert.equal(cf.totalPaying,1);assert.equal(cf.unlinkedCount,1);assert.equal(cf.upcoming30d,1);
 assert.deepEqual(C.categoryFilterItems('bankcard',assets.filter(a=>a.type==='bankcard'),assets,'flag:trouble',{now}).map(a=>a.id),['c2']);

 const pf=C.categoryFacts('phone',assets.filter(a=>a.type==='phone'),assets,{now});
 assert.equal(pf.soleCount,1);assert.equal(pf.totalVerifying,1);

 const af=C.categoryFacts('appleid',assets.filter(a=>a.type==='appleid'),assets,{now});
 assert.equal(af.withVerify,1);assert.equal(af.soleVerify,1);assert.equal(af.noVerify,1);assert.equal(af.recoveryGapCount,1);
 assert.deepEqual(C.categoryFilterItems('appleid',assets.filter(a=>a.type==='appleid'),assets,'flag:noVerify',{now}).map(a=>a.id),['ap2']);
 assert.deepEqual(C.categoryFilterItems('appleid',assets.filter(a=>a.type==='appleid'),assets,'flag:recoveryGap',{now}).map(a=>a.id),['ap1']);
});
