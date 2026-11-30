// 类别头部属性汇总与快捷筛选 (category-summary.js): pure derivations for every left-sidebar asset category view.
// Summarizes each category's own domain properties (registrars, auto-renew, ICP, mounts, probe/SSH, disk/ports, billing cycles,
// promotions, repo visibility/CI, database sleep rules, card/phone impact & verification gaps) and filters rows by property key.
// Pure: no DOM, no tr(), so node tests run it (tests/category-summary.test.js); board-views.js formats and draws `.cat-band`.
(function(){
 const node=typeof module!=='undefined'&&module.exports;
 const D=node?require('./asset-data.js'):window;
 const BILLING_CYCLES=node?D.billingCycles:billingCycles;
 const CI_FAIL_STATES=node?D.CI_BAD:CI_BAD;
 const SOON_DAYS=30,DAY_MS=86400000;
 const LOCAL_HOST=/^(localhost|.+\.(local|lan|internal|home\.arpa))$/i,LOCAL_WORDS=/自建|本机|本地|家里|家用|self-?hosted|\bhome\b|homelab|\blocal\b|on-?prem/i;

 const clean=v=>typeof v==='string'?v.trim():'';
 function countBy(items,getKey){
  const map=new Map();
  for(const item of items||[]){
   const key=clean(getKey(item));if(!key)continue;
   map.set(key,(map.get(key)||0)+1);
  }
  return [...map.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([value,count])=>({value,count}));
 }

 function dueInfo(list,now=new Date(),since=''){
  let overdue=0,soon=0,nearest=null;
  for(const a of list||[]){
   if(a.stopped||a.hiddenAt)continue;
   const lvl=D.dueLevel(a,{now,since});
   if(lvl==='overdue')overdue++;
   else if(lvl==='soon')soon++;
   const s=D.assetDateStatus(a,now);
   if(s.level!=='none'){
    const better=!nearest
     ||(s.days>=0&&nearest.days<0)
     ||(s.days>=0&&nearest.days>=0&&s.days<nearest.days)
     ||(s.days<0&&nearest.days<0&&s.days>nearest.days);
    if(better)nearest={asset:a,days:s.days,level:lvl==='overdue'||lvl==='soon'?lvl:s.level,label:s.label,date:s.date};
   }
  }
  return {overdue,soon,attention:overdue+soon,nearest};
 }

 function defaultServerPlace(a){
  if(LOCAL_WORDS.test(clean(a?.provider)))return 'local';
  const ips=D.assetIps(a);if(ips.length)return ips.every(x=>x.inner)?'local':'cloud';
  return LOCAL_HOST.test(clean(a?.host))?'local':'cloud';
 }
 const defaultDiskUsed=a=>{const d=a?.disk;return d&&d.total>0?Math.round((d.total-Math.min(d.free??0,d.total))/d.total*100):null;};
 const isRepoPrivate=a=>a?.type==='repository'&&(a.event==='私有仓库'||a.syncStatus==='私有仓库');
 const isRepoArchived=a=>a?.type==='repository'&&(a.event==='已归档'||a.syncStatus==='已归档');
 const isRepoPublic=a=>a?.type==='repository'&&!isRepoPrivate(a)&&!isRepoArchived(a);
 const repoCiState=a=>a?.ciRun?.state||'';
 const isRepoRecent=(a,now)=>{const t=Date.parse(a?.pushedAt||(a?.source==='github'?a?.updatedAt:'')||'');return Number.isFinite(t)&&now.getTime()-t<=30*DAY_MS;};
 const isMounted=(a,allAssets,types)=>D.linkedAssets(allAssets,a).some(x=>!x.hiddenAt&&types.includes(x.type));
 const isCardTrouble=a=>!!D.cardTrouble(a)||!!a?.stopped;
 const isPhoneTrouble=a=>!!D.phoneTrouble(a)||!!a?.stopped;

 function categoryFacts(type,list,allAssets=list,opts={}){
  const items=Array.isArray(list)?list:[],all=Array.isArray(allAssets)?allAssets:items;
  const now=opts.now instanceof Date?opts.now:new Date(opts.now||Date.now());
  const cur=opts.currency||'CNY',rates=opts.rates||{};
  const cost=D.costTotals(items,{currency:cur,rates}),due=dueInfo(items,now,opts.paymentsSince||'');
  const base={type,total:items.length,due,cost,chips:[]};
  const addChip=(key,kind,value,count,tone='')=>base.chips.push({key,kind,value,count,...(tone?{tone}:{})});

  if(type==='domain'){
   const registrars=countBy(items,a=>a.provider);
   const dnsCount=items.filter(a=>!!clean(a.dnsHost)).length;
   const autoRenewOn=items.filter(a=>a.autoRenew==='on').length;
   const autoRenewOff=items.filter(a=>a.autoRenew==='off').length;
   const icpCount=items.filter(a=>!!clean(a.icp)).length;
   const mountedCount=items.filter(a=>isMounted(a,all,['server','deployment','storage'])).length;
   const unmountedCount=items.length-mountedCount;
   const registryAlertCount=items.filter(a=>!!D.registryHoldOf(a)||!!D.registryChangeOf(a)).length;
   for(const r of registrars.slice(0,5))addChip(`provider:${r.value}`,'provider',r.value,r.count);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   if(autoRenewOff)addChip('flag:autoRenewOff','flag','autoRenewOff',autoRenewOff,'warn');
   if(icpCount)addChip('flag:icp','flag','icp',icpCount);
   if(registryAlertCount)addChip('flag:alert','flag','alert',registryAlertCount,'warn');
   if(mountedCount&&unmountedCount)addChip('flag:unmounted','flag','unmounted',unmountedCount);
   return {...base,registrars,dnsCount,autoRenewOn,autoRenewOff,icpCount,mountedCount,unmountedCount,registryAlertCount};
  }

  if(type==='server'){
   const placeOf=typeof opts.serverPlace==='function'?opts.serverPlace:defaultServerPlace;
   const probeOf=typeof opts.probe==='function'?opts.probe:()=>null;
   const providers=countBy(items,a=>a.provider);
   const localCount=items.filter(a=>placeOf(a)==='local').length,cloudCount=items.length-localCount;
   const sshCount=items.filter(a=>!!(clean(a.host)||clean(a.sshAlias))).length;
   const mountedIds=new Set();let serversWithMounts=0;
   for(const a of items){const m=D.serverChain(all,a).mounts.filter(x=>!x.hiddenAt);if(m.length)serversWithMounts++;for(const x of m)mountedIds.add(x.id);}
   const mountedAssets=mountedIds.size;
   let probeRead=0,probeOnline=0,probeOffline=0,probeTight=0;
   for(const a of items){if(a.stopped)continue;const p=probeOf(a);if(!p)continue;probeRead++;if(!p.online)probeOffline++;else{probeOnline++;if(p.tone==='amber')probeTight++;}}
   for(const p of providers.slice(0,5))addChip(`provider:${p.value}`,'provider',p.value,p.count);
   if(probeOffline)addChip('flag:offline','flag','offline',probeOffline,'bad');
   if(sshCount)addChip('flag:ssh','flag','ssh',sshCount);
   if(localCount&&cloudCount)addChip('flag:local','flag','local',localCount);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {...base,providers,cloudCount,localCount,sshCount,mountedAssets,serversWithMounts,probeRead,probeOnline,probeOffline,probeTight};
  }

  if(type==='device'){
   const kindOf=typeof opts.deviceKind==='function'?opts.deviceKind:D.deviceKindOf;
   const diskOf=typeof opts.diskUsed==='function'?opts.diskUsed:defaultDiskUsed;
   const kinds=countBy(items,a=>kindOf(a)||'other');
   const diskTightCount=items.filter(a=>(diskOf(a)??0)>=90).length;
   const localMac=items.find(a=>a.source==='local')||null;
   const localDiskUsed=localMac?diskOf(localMac):null;
   const hw=opts.hwSummary||null;
   for(const k of kinds)addChip(`deviceKind:${k.value}`,'deviceKind',k.value,k.count);
   if(diskTightCount)addChip('flag:diskTight','flag','diskTight',diskTightCount,'warn');
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {
    ...base,kinds,diskTightCount,localMac,localDiskUsed,
    hwPortsConnected:hw?.connected??null,hwPortsTotal:hw?.total??null,hwPortsWarn:hw?.warn??0,
    hwFirstPortId:hw?.firstPortId||'',hwUnmatched:hw?.unmatched??0
   };
  }

  if(type==='subscription'){
   const cycles=countBy(items,a=>BILLING_CYCLES[a.cycle]?a.cycle:'');
   const freeCount=items.filter(a=>D.billingTypeOf(a)==='free').length;
   const oneOffCount=items.filter(a=>D.billingTypeOf(a)==='one_off').length;
   const recurringCount=items.filter(a=>D.billingTypeOf(a)==='recurring').length;
   const promoCount=items.filter(a=>!!D.validPromotion(a.promotion)).length;
   for(const c of cycles)addChip(`cycle:${c.value}`,'cycle',c.value,c.count);
   if(freeCount)addChip('flag:free','flag','free',freeCount);
   if(promoCount)addChip('flag:promo','flag','promo',promoCount);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {...base,cycles,freeCount,oneOffCount,recurringCount,promoCount};
  }

  if(type==='ai'){
   const providers=countBy(items,a=>a.provider);
   const stoppedCount=items.filter(a=>!!a.stopped).length,activeCount=items.length-stoppedCount;
   const creditCount=items.filter(a=>!!a.creditExpiry).length;
   for(const p of providers.slice(0,5))addChip(`provider:${p.value}`,'provider',p.value,p.count);
   if(creditCount)addChip('flag:credit','flag','credit',creditCount);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {...base,providers,activeCount,stoppedCount,creditCount};
  }

  if(type==='repository'){
   const privateCount=items.filter(isRepoPrivate).length;
   const archivedCount=items.filter(isRepoArchived).length;
   const publicCount=items.filter(isRepoPublic).length;
   const recent30dCount=items.filter(a=>isRepoRecent(a,now)).length;
   const localPathCount=items.filter(a=>!!clean(a.localPath)).length;
   const mountedCount=items.filter(a=>isMounted(a,all,['server','deployment'])).length;
   const accounts=countBy(items,a=>a.account);
   let ciOk=0,ciFail=0,ciRunning=0;
   for(const a of items){const st=repoCiState(a);if(st==='success')ciOk++;else if(CI_FAIL_STATES.includes(st))ciFail++;else if(st==='running')ciRunning++;}
   if(privateCount)addChip('repo:private','repo','private',privateCount);
   if(publicCount)addChip('repo:public','repo','public',publicCount);
   if(archivedCount)addChip('repo:archived','repo','archived',archivedCount);
   if(ciFail)addChip('flag:ciFail','flag','ciFail',ciFail,'bad');
   if(localPathCount)addChip('flag:localPath','flag','localPath',localPathCount);
   if(recent30dCount&&recent30dCount<items.length)addChip('flag:recent','flag','recent',recent30dCount);
   return {...base,privateCount,publicCount,archivedCount,recent30dCount,localPathCount,mountedCount,ciOk,ciFail,ciRunning,accounts};
  }

  if(type==='database'){
   const providers=countBy(items,a=>a.provider);
   const freeCount=items.filter(a=>D.billingTypeOf(a)==='free').length,paidCount=items.length-freeCount;
   const sleepCount=items.filter(a=>!!D.sleepRuleOf(a)).length;
   const keepAliveCount=items.filter(a=>!!clean(a.keepAlive?.url)).length;
   const hostedCount=items.filter(a=>isMounted(a,all,['server','deployment'])).length;
   for(const p of providers.slice(0,5))addChip(`provider:${p.value}`,'provider',p.value,p.count);
   if(sleepCount)addChip('flag:sleep','flag','sleep',sleepCount,'warn');
   if(freeCount)addChip('flag:free','flag','free',freeCount);
   if(hostedCount&&hostedCount<items.length)addChip('flag:hosted','flag','hosted',hostedCount);
   return {...base,providers,freeCount,paidCount,sleepCount,keepAliveCount,hostedCount};
  }

  if(type==='deployment'||type==='storage'){
   const providers=countBy(items,a=>a.provider);
   const linkedCount=items.filter(a=>D.linkedAssets(all,a).some(x=>!x.hiddenAt)).length;
   const stoppedCount=items.filter(a=>!!a.stopped).length;
   for(const p of providers.slice(0,5))addChip(`provider:${p.value}`,'provider',p.value,p.count);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   if(stoppedCount)addChip('flag:stopped','flag','stopped',stoppedCount);
   return {...base,providers,linkedCount,stoppedCount};
  }

  if(type==='license'){
   const providers=countBy(items,a=>a.provider);
   const oneOffCount=items.filter(a=>D.billingTypeOf(a)==='one_off').length;
   const recurringCount=items.filter(a=>D.billingTypeOf(a)==='recurring').length;
   for(const p of providers.slice(0,5))addChip(`provider:${p.value}`,'provider',p.value,p.count);
   if(oneOffCount)addChip('flag:oneOff','flag','oneOff',oneOffCount);
   if(recurringCount)addChip('flag:recurring','flag','recurring',recurringCount);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {...base,providers,oneOffCount,recurringCount};
  }

  if(type==='bankcard'){
   const networks=countBy(items,a=>a.network),regions=countBy(items,a=>a.region);
   const troubleCount=items.filter(isCardTrouble).length;
   let totalPaying=0,unlinkedCount=0,upcoming30d=0,missed60d=0;
   for(const a of items){
    const imp=D.linkImpact(all,a);totalPaying+=imp.length;if(!imp.length)unlinkedCount++;
    const out=D.cardOutlook(all,a,{now});upcoming30d+=out.upcoming.length;missed60d+=out.missed.length;
   }
   for(const n of networks)addChip(`network:${n.value}`,'network',n.value,n.count);
   for(const r of regions.slice(0,3))addChip(`region:${r.value}`,'region',r.value,r.count);
   if(troubleCount)addChip('flag:trouble','flag','trouble',troubleCount,'bad');
   if(unlinkedCount)addChip('flag:unlinked','flag','unlinked',unlinkedCount);
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {...base,networks,regions,troubleCount,totalPaying,unlinkedCount,upcoming30d,missed60d};
  }

  if(type==='phone'){
   const regions=countBy(items,a=>a.region),providers=countBy(items,a=>a.provider);
   const troubleCount=items.filter(isPhoneTrouble).length;
   let totalVerifying=0,soleCount=0;
   for(const a of items){
    totalVerifying+=D.linkImpact(all,a).length;
    if(D.phoneReach(all,a).only.length)soleCount++;
   }
   for(const r of regions.slice(0,4))addChip(`region:${r.value}`,'region',r.value,r.count);
   for(const p of providers.slice(0,3))addChip(`provider:${p.value}`,'provider',p.value,p.count);
   if(soleCount)addChip('flag:sole','flag','sole',soleCount,'warn');
   if(troubleCount)addChip('flag:trouble','flag','trouble',troubleCount,'bad');
   if(due.attention)addChip('flag:due','flag','due',due.attention,due.overdue?'bad':'warn');
   return {...base,regions,providers,troubleCount,totalVerifying,soleCount};
  }

  if(type==='appleid'||type==='google'){
   const regions=countBy(items,a=>a.region);
   let totalLogins=0,withVerify=0,soleVerify=0,noVerify=0,recoveryGapCount=0;
   for(const a of items){
    totalLogins+=D.linkImpact(all,a).length;
    const n=D.verifyNumbers(all,a).length;
    if(n===0)noVerify++;else{withVerify++;if(n===1)soleVerify++;}
    if(D.recoveryGap(a))recoveryGapCount++;
   }
   for(const r of regions.slice(0,5))addChip(`region:${r.value}`,'region',r.value,r.count);
   if(noVerify)addChip('flag:noVerify','flag','noVerify',noVerify,'warn');
   if(soleVerify)addChip('flag:soleVerify','flag','soleVerify',soleVerify);
   if(recoveryGapCount)addChip('flag:recoveryGap','flag','recoveryGap',recoveryGapCount,'warn');
   return {...base,regions,totalLogins,withVerify,soleVerify,noVerify,recoveryGapCount};
  }

  return base;
 }

 function categoryFilterItems(type,list,allAssets,filterKey,opts={}){
  const items=Array.isArray(list)?list:[],all=Array.isArray(allAssets)?allAssets:items;
  if(!filterKey||typeof filterKey!=='string')return items;
  const colon=filterKey.indexOf(':');if(colon<=0)return items;
  const kind=filterKey.slice(0,colon),val=filterKey.slice(colon+1);
  const now=opts.now instanceof Date?opts.now:new Date(opts.now||Date.now());
  const placeOf=typeof opts.serverPlace==='function'?opts.serverPlace:defaultServerPlace;
  const probeOf=typeof opts.probe==='function'?opts.probe:()=>null;
  const kindOf=typeof opts.deviceKind==='function'?opts.deviceKind:D.deviceKindOf;
  const diskOf=typeof opts.diskUsed==='function'?opts.diskUsed:defaultDiskUsed;

  if(kind==='provider')return items.filter(a=>clean(a.provider)===val);
  if(kind==='region')return items.filter(a=>clean(a.region)===val);
  if(kind==='network')return items.filter(a=>clean(a.network)===val);
  if(kind==='cycle')return items.filter(a=>a.cycle===val);
  if(kind==='deviceKind')return items.filter(a=>(kindOf(a)||'other')===val);
  if(kind==='repo'){
   if(val==='private')return items.filter(isRepoPrivate);
   if(val==='public')return items.filter(isRepoPublic);
   if(val==='archived')return items.filter(isRepoArchived);
  }
  if(kind==='flag'){
   if(val==='due')return items.filter(a=>['overdue','soon'].includes(D.dueLevel(a,{now,since:opts.paymentsSince||''})));
   if(val==='autoRenewOff')return items.filter(a=>a.autoRenew==='off');
   if(val==='icp')return items.filter(a=>!!clean(a.icp));
   if(val==='alert')return items.filter(a=>!!D.registryHoldOf(a)||!!D.registryChangeOf(a));
   if(val==='unmounted')return items.filter(a=>!isMounted(a,all,['server','deployment','storage']));
   if(val==='offline')return items.filter(a=>{if(a.stopped)return false;const p=probeOf(a);return !!p&&!p.online;});
   if(val==='ssh')return items.filter(a=>!!(clean(a.host)||clean(a.sshAlias)));
   if(val==='local')return items.filter(a=>placeOf(a)==='local');
   if(val==='diskTight')return items.filter(a=>(diskOf(a)??0)>=90);
   if(val==='free')return items.filter(a=>D.billingTypeOf(a)==='free');
   if(val==='promo')return items.filter(a=>!!D.validPromotion(a.promotion));
   if(val==='credit')return items.filter(a=>!!a.creditExpiry);
   if(val==='ciFail')return items.filter(a=>CI_FAIL_STATES.includes(repoCiState(a)));
   if(val==='localPath')return items.filter(a=>!!clean(a.localPath));
   if(val==='recent')return items.filter(a=>isRepoRecent(a,now));
   if(val==='sleep')return items.filter(a=>!!D.sleepRuleOf(a));
   if(val==='hosted')return items.filter(a=>isMounted(a,all,['server','deployment']));
   if(val==='stopped')return items.filter(a=>!!a.stopped);
   if(val==='oneOff')return items.filter(a=>D.billingTypeOf(a)==='one_off');
   if(val==='recurring')return items.filter(a=>D.billingTypeOf(a)==='recurring');
   if(val==='trouble')return items.filter(a=>type==='bankcard'?isCardTrouble(a):isPhoneTrouble(a));
   if(val==='unlinked')return items.filter(a=>!D.linkImpact(all,a).length);
   if(val==='sole')return items.filter(a=>D.phoneReach(all,a).only.length>0);
   if(val==='noVerify')return items.filter(a=>D.verifyNumbers(all,a).length===0);
   if(val==='soleVerify')return items.filter(a=>D.verifyNumbers(all,a).length===1);
   if(val==='recoveryGap')return items.filter(a=>!!D.recoveryGap(a));
  }
  return items;
 }

 const api={categoryFacts,categoryFilterItems};
 if(node)module.exports=api;else Object.assign(window,api);
})();
