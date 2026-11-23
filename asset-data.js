// Node (the tests) has no i18n.js loaded before this file: take its tr(), which answers in Chinese.
if(typeof module!=='undefined'&&typeof tr==='undefined'){const i18n=require('./i18n.js');globalThis.tr=i18n.tr;globalThis.trLocale=i18n.trLocale;}
// v0.1.0 sample records are recognized by their exact contents. Edited records stay intact.
const legacyDemoFingerprints={a1:'a25c4927',a2:'4ae9484c',a3:'6a950cfa',a4:'f4736ff',a5:'4967c541',a6:'11aae485',a7:'3df0a90b',a8:'de0706d5',a9:'79622532'};
const legacyDefaultBlocks=[['domain',60],['server',40],['subscription',40],['database',60]];

function assetFingerprint(asset){
 const canonical=JSON.stringify(Object.keys(asset).sort().map(key=>[key,asset[key]]));
 let hash=2166136261;
 for(let i=0;i<canonical.length;i++){hash^=canonical.charCodeAt(i);hash=Math.imul(hash,16777619);}
 return (hash>>>0).toString(16);
}

function removeUntouchedDemo(board){
 const assets=board.assets.filter(asset=>legacyDemoFingerprints[asset.id]!==assetFingerprint(asset));
 const isDefaultPrefix=legacyDefaultBlocks.every(([id,width],index)=>{
  const block=board.blocks[index];
  return block&&Object.keys(block).length===4&&block.id===id&&block.width===width&&block.collapsed===false&&block.height===null;
 });
 const removeBlocks=isDefaultPrefix&&!assets.some(asset=>legacyDefaultBlocks.some(([id])=>asset.type===id));
 const blocks=removeBlocks?board.blocks.slice(legacyDefaultBlocks.length):board.blocks;
 return {board:{...board,assets,blocks},removed:board.assets.length-assets.length,removedBlocks:removeBlocks?legacyDefaultBlocks.length:0};
}

// Display order (2026-10-09): what shows first is the person's own order (cardOrder), then the most recently updated.
// The board never guesses importance; urgency only colours dates, the agenda and block summaries.
// Recency: updatedAt (platform or last local edit), else createdAt (added or first imported); records with neither keep their stored order after dated ones.
// Every local write stamps the record through touchAsset: updatedAt, or editedAt for a GitHub repository, whose updatedAt is GitHub's own.
// editedTime is the record's last change either way; restoring a backup compares it to keep the newer copy.
function touchAsset(asset,now=new Date()){if(!asset)return asset;const at=typeof now==='string'?now:now.toISOString();if(asset.source==='github')asset.editedAt=at;else asset.updatedAt=at;return asset;}
function editedTime(asset){return Math.max(0,...[asset?.editedAt,asset?.updatedAt,asset?.createdAt].map(value=>Date.parse(value||'')).filter(Number.isFinite));}
function recencyTime(asset){return Date.parse(asset?.updatedAt)||Date.parse(asset?.createdAt)||0;}
function recentFirst(assets){return assets.map((asset,index)=>({asset,index,time:recencyTime(asset)})).sort((left,right)=>(right.time-left.time)||(left.index-right.index)).map(item=>item.asset);}
function arrangeAssets(assets,ids){
 const rank=new Map((Array.isArray(ids)?ids:[]).map((id,index)=>[id,index]));
 const ranked=assets.filter(asset=>rank.has(asset.id)).sort((left,right)=>rank.get(left.id)-rank.get(right.id));
 return [...ranked,...recentFirst(assets.filter(asset=>!rank.has(asset.id)))];
}
// Manual orders only keep the part a person actually changed, so everything after it stays in recency order.
function touchedPrefix(before,after){let last=-1;for(let i=0;i<after.length;i++)if(before[i]!==after[i])last=i;return after.slice(0,last+1);}
function bringToFront(ids,id){return [id,...(Array.isArray(ids)?ids:[]).filter(other=>other!==id)];}

// Category quick actions (DESIGN-PRINCIPLES §5): read-only, local actions only — open a link, copy a value, open an existing local folder.
// A domain's DNS host (research Q1: registrar, DNS and hosting are often three places) and its ICP filing number ride along (research D7, D12): it is no action, but the form and the agent take it the same way.
const ACTION_FIELDS={server:[['host',tr('SSH 主机'),tr('例如 203.0.113.10')],['ips','IP','203.0.113.10, 2001:db8::10'],['sshUser',tr('SSH 用户'),tr('例如 deploy')],['sshPort',tr('SSH 端口'),'22']],repository:[['localPath',tr('本机目录'),tr('例如 ~/code/my-project')]],domain:[['dnsHost',tr('DNS 托管'),tr('例如 Cloudflare、DNSPod')],['icp',tr('备案号'),tr('例如 京ICP备00000000号')]]};
const QUICK_LIMIT=2;
// IP addresses of a server (v13 A). `ips` holds up to IP_LIMIT literals (public v4/v6, or inner addresses); `host` stays the SSH target.
// Parsing is literal only: nothing here resolves a name or touches the network.
const IP_LIMIT=4;
function parseIPv4(text){
 const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);if(!m)return null;
 const parts=m.slice(1);if(parts.some(part=>part.length>1&&part[0]==='0'))return null;
 const octets=parts.map(Number);return octets.every(n=>n<=255)?octets:null;
}
function parseIPv6(text){
 if(!/^[0-9a-fA-F:]+$/.test(text)||text.length<2||text.length>39)return null;
 const halves=text.split('::');if(halves.length>2)return null;
 const side=part=>part===''?[]:part.split(':');
 const head=side(halves[0]),tail=halves.length===2?side(halves[1]):[];
 if([...head,...tail].some(group=>!/^[0-9a-fA-F]{1,4}$/.test(group)))return null;
 const missing=8-head.length-tail.length;
 if(halves.length===1?missing!==0:missing<1)return null;
 return [...head,...Array(halves.length===2?missing:0).fill('0'),...tail].map(group=>parseInt(group,16));
}
function compressIPv6(groups){
 let best=-1,bestLength=0;
 for(let i=0;i<8;){if(groups[i]!==0){i++;continue;}let j=i;while(j<8&&groups[j]===0)j++;if(j-i>bestLength){best=i;bestLength=j-i;}i=j;}
 const hex=groups.map(group=>group.toString(16));
 if(bestLength<2)return hex.join(':');
 return `${hex.slice(0,best).join(':')}::${hex.slice(best+bestLength).join(':')}`;
}
// → {ip, version, inner} for a usable address, or null. Loopback, unspecified, link-local, multicast and reserved ranges are refused.
function normalizeIp(text){
 const raw=String(text??'').trim().replace(/^\[|\]$/g,'');if(!raw)return null;
 const v4=parseIPv4(raw);
 if(v4){
  const [a,b]=v4;
  if(a===0||a===127||a>=224||(a===169&&b===254))return null;
  const inner=a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127);
  return {ip:v4.join('.'),version:4,inner};
 }
 const v6=parseIPv6(raw);
 if(v6){
  if(v6.every((group,i)=>group===0||(i===7&&group===1)))return null;
  if((v6[0]&0xffc0)===0xfe80||(v6[0]&0xff00)===0xff00)return null;
  return {ip:compressIPv6(v6),version:6,inner:(v6[0]&0xfe00)===0xfc00};
 }
 return null;
}
// Free text → {ips, invalid, tooMany}; commas, semicolons and whitespace separate; duplicates collapse.
function parseIps(text){
 const ips=[],invalid=[];let tooMany=false;
 for(const part of String(text??'').split(/[\s,;]+/).filter(Boolean)){
  const found=normalizeIp(part);
  if(!found){invalid.push(part);continue;}
  if(ips.some(item=>item.ip===found.ip))continue;
  if(ips.length>=IP_LIMIT){tooMany=true;continue;}
  ips.push(found);
 }
 return {ips,invalid,tooMany};
}
// Stored addresses, or the host when it is an address literal and none are stored (no migration needed).
function assetIps(asset){
 const stored=Array.isArray(asset?.ips)?asset.ips:[],list=[];
 for(const item of stored){const found=normalizeIp(item);if(found&&!list.some(x=>x.ip===found.ip)&&list.length<IP_LIMIT)list.push(found);}
 if(!list.length&&asset?.host){const found=normalizeIp(asset.host);if(found)list.push(found);}
 return list;
}
// What a card shows: first public v4, else first public v6, else the first inner address; `more` marks a second public family.
function primaryIp(asset){
 const list=assetIps(asset);if(!list.length)return null;
 const publicV4=list.find(x=>x.version===4&&!x.inner),publicV6=list.find(x=>x.version===6&&!x.inner);
 const main=publicV4||publicV6||list[0];
 return {ip:main.ip,inner:main.inner,version:main.version,more:publicV4&&publicV6?'v6':'',count:list.length};
}
// Presentation mode hides the middle of an address (203.0.•••.•••, 2001:db8:••••).
function maskIp(ip){
 const found=normalizeIp(ip);if(!found)return '';
 if(found.version===4){const [a,b]=found.ip.split('.');return `${a}.${b}.•••.•••`;}
 const groups=parseIPv6(found.ip);return `${groups.slice(0,2).map(group=>group.toString(16)).join(':')}:••••`;
}
function validIpList(text){const parsed=parseIps(text);return !parsed.invalid.length&&!parsed.tooMany;}

function validActionField(key,value){
 const v=String(value??'').trim();if(!v)return true;
 if(key==='host')return /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$|^\[?[0-9A-Fa-f:]{2,39}\]?$/.test(v);
 if(key==='ips')return validIpList(v);
 if(key==='sshUser')return /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/.test(v);
 if(key==='sshPort')return /^\d{1,5}$/.test(v)&&+v>=1&&+v<=65535;
 if(key==='localPath')return v.length<=1000&&/^(\/|~\/)/.test(v)&&!v.includes('\0')&&!v.split('/').includes('..');
 if(key==='dnsHost')return v.length<=60&&!/[<>]/.test(v)&&!looksLikeSecret(v);
 if(key==='icp')return v.length<=60&&/ICP/i.test(v)&&!/[<>]/.test(v);
 return false;
}
function sshCommand(asset){const host=String(asset.host||'').trim();if(!host||!validActionField('host',host))return '';const user=validActionField('sshUser',asset.sshUser)?String(asset.sshUser||'').trim():'',port=validActionField('sshPort',asset.sshPort)?String(asset.sshPort||'').trim():'';return `ssh ${port&&port!=='22'?`-p ${port} `:''}${user?user+'@':''}${host.replace(/^\[|\]$/g,'')}`;}
function cloneUrl(link){try{const url=new URL(link);const parts=url.pathname.split('/').filter(Boolean);if(url.protocol!=='https:'||!['github.com','gitlab.com','codeberg.org'].includes(url.hostname)||parts.length!==2)return '';return `https://${url.hostname}/${parts[0]}/${parts[1].replace(/\.git$/,'')}.git`;}catch{return '';}}
// link is the asset's safe, real management URL (or ''); native tells whether local folders can be opened.
function quickActions(asset,{link='',native=false}={}){
 if(!asset||asset.hiddenAt)return [];
 const open=label=>link?{id:'open',kind:'open',label,value:link}:null,copy=(id,label,value,done)=>value?{id,kind:'copy',label,value,done}:null;
 const local=native&&asset.localPath&&validActionField('localPath',asset.localPath)?{id:'editor',kind:'local',label:tr('用本机编辑器打开'),value:String(asset.localPath).trim()}:null;
 const list=asset.type==='domain'?[open(tr('打开管理页')),copy('copy-name',tr('复制域名'),String(asset.name||'').trim(),tr('域名'))]
  :asset.type==='server'?[copy('copy-ssh',tr('复制 SSH 命令'),sshCommand(asset),tr('SSH 命令')),open(tr('打开控制台')),(()=>{const ip=primaryIp(asset);return ip?copy('copy-ip',tr('复制 IP'),ip.ip,tr(' IP')):copy('copy-host',tr('复制主机'),validActionField('host',asset.host)?String(asset.host||'').trim():'',tr('主机地址'));})()]
  :asset.type==='repository'?[open(tr('在浏览器打开')),copy('copy-clone',tr('复制克隆地址'),cloneUrl(link),tr('克隆地址')),local]
  :[open(tr('打开管理页'))];
 return list.filter(Boolean);
}

function orderAssets(assets,ids){
 if(!Array.isArray(ids)||!ids.length)return assets;
 const rank=new Map(ids.map((id,index)=>[id,index]));
 return [...assets].sort((left,right)=>(rank.get(left.id)??Infinity)-(rank.get(right.id)??Infinity));
}

function moveAsset(ids,movingId,targetId,after=false){
 if(movingId===targetId||!ids.includes(movingId)||!ids.includes(targetId))return ids;
 const next=ids.filter(id=>id!==movingId);
 next.splice(next.indexOf(targetId)+(after?1:0),0,movingId);
 return next;
}

// Dates are local calendar days (YYYY-MM-DD). Day numbers avoid DST drift.
const DAY_MS=86400000;
const SOON_DAYS=30;
// label is shown (the form, review); future and past are the words of the stored `event` text and the Chinese status, which
// dateStatusWords spells out per kind for the interface language.
const dateKinds={
 expire:{label:tr('到期'),future:'到期',past:'已过期'},
 renew:{label:tr('自动续费扣款'),future:'扣款',past:'扣款日已过'},
 trial:{label:tr('试用结束'),future:'试用结束',past:'试用已结束'},
 cancel:{label:tr('取消截止'),future:'取消截止',past:'已过取消截止'},
 keep:{label:tr('保号期限'),future:'保号到期',past:'保号已过期'}
};
// [n days past, today, tomorrow, in n days, on a date] for each kind, as people read them.
const dateStatusWords={
 expire:[n=>tr('已过期 {n} 天',{n}),()=>tr('今天到期'),()=>tr('明天到期'),n=>tr('{n} 天后到期',{n}),on=>tr('{on} 到期',{on})],
 renew:[n=>tr('扣款日已过 {n} 天',{n}),()=>tr('今天扣款'),()=>tr('明天扣款'),n=>tr('{n} 天后扣款',{n}),on=>tr('{on} 扣款',{on})],
 trial:[n=>tr('试用已结束 {n} 天',{n}),()=>tr('今天试用结束'),()=>tr('明天试用结束'),n=>tr('{n} 天后试用结束',{n}),on=>tr('{on} 试用结束',{on})],
 cancel:[n=>tr('已过取消截止 {n} 天',{n}),()=>tr('今天取消截止'),()=>tr('明天取消截止'),n=>tr('{n} 天后取消截止',{n}),on=>tr('{on} 取消截止',{on})],
 keep:[n=>tr('保号已过期 {n} 天',{n}),()=>tr('今天保号到期'),()=>tr('明天保号到期'),n=>tr('{n} 天后保号到期',{n}),on=>tr('{on} 保号到期',{on})]
};
// The text for a date `days` away (negative = past) of a kind.
function dateWhen(kind,days,date){const [past,today,tomorrow,soon,on]=dateStatusWords[kind]||dateStatusWords.expire;return days<0?past(-days):days===0?today():days===1?tomorrow():days<=60?soon(days):on(date);}
// suffix is part of the stored cost text ("$10.98 / 年") and is read back, so it stays as it is; label is shown.
const billingCycles={monthly:{label:tr('每月'),months:1,suffix:'月'},quarterly:{label:tr('每 3 个月'),months:3,suffix:'3 个月'},halfyearly:{label:tr('每 6 个月'),months:6,suffix:'6 个月'},yearly:{label:tr('每年'),months:12,suffix:'年'}};

function dayNumber(value){
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));
 if(!match)return null;
 const year=+match[1],month=+match[2],day=+match[3],time=Date.UTC(year,month-1,day),check=new Date(time);
 return check.getUTCFullYear()===year&&check.getUTCMonth()===month-1&&check.getUTCDate()===day?time/DAY_MS:null;
}

function localDay(now=new Date()){return Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/DAY_MS;}
function isoDay(number){return new Date(number*DAY_MS).toISOString().slice(0,10);}

function addMonths(value,months){
 const [year,month,day]=value.split('-').map(Number),total=year*12+month-1+months,targetYear=Math.floor(total/12),targetMonth=total-targetYear*12;
 const last=new Date(Date.UTC(targetYear,targetMonth+1,0)).getUTCDate();
 return isoDay(Date.UTC(targetYear,targetMonth,Math.min(day,last))/DAY_MS);
}

// A recurring date rolls forward from its original anchor, so a month-end date stays month-end.
function nextOccurrence(value,cycle,today){
 const start=dayNumber(value),months=billingCycles[cycle]?.months;
 if(start===null)return null;
 if(!months||start>=today)return value;
 for(let step=1;step<=1200;step++){
  const next=addMonths(value,months*step);
  if(dayNumber(next)>=today)return next;
 }
 return null;
}

function assetDateStatus(asset,now=new Date()){
 const kind=dateKinds[asset?.dateKind]?asset.dateKind:'expire',today=localDay(now),date=nextOccurrence(asset?.date,asset?.cycle,today);
 if(!date)return {level:'none',label:'',kind,date:'',days:null,rolled:false};
 const days=dayNumber(date)-today,label=dateWhen(kind,days,date);
 return {level:days<0?'overdue':days<=SOON_DAYS?'soon':'upcoming',label,kind,date,days,rolled:date!==asset.date};
}

function upcomingEvents(assets,now=new Date(),horizon=60){
 return assets.filter(asset=>!asset.hiddenAt&&!asset.stopped)
  .map(asset=>({asset,status:assetDateStatus(asset,now)}))
  .filter(({status})=>status.level!=='none'&&status.days<=horizon)
  .sort((left,right)=>left.status.days-right.status.days||left.asset.name.localeCompare(right.asset.name));
}

// Local notifications in the Mac app. Lead days: trials, cancel deadlines and monthly dates 3 and 1 day ahead, everything else 30, 7 and 1.
// One notification per day at 09:00 (several dates on one day are merged), nearest first; Swift schedules them and keeps at most 64.
// Something that simply runs out (a one-off expiry or a keep-alive deadline) is also named on the day and after it, because the days
// just after expiry are when it can still be saved: before each stage of a known lifecycle ends (lifecycleOf), else on days 3 and 14.
// A repeating expiry or keep-alive gets one question the day after instead (pendingRenewals): an auto-renewal can fail silently, and a
// keep-alive only counts if the person actually did it, so neither date rolls on unasked.
const REMINDER_HOUR=9,REMINDER_LIMIT=60,REMINDER_SPAN=400,AFTER_DUE_DAYS=[3,14];
function reminderLeads(asset){return ['trial','cancel'].includes(asset?.dateKind)||asset?.cycle==='monthly'?[3,1]:[30,7,1];}
function runsOut(asset){return ['expire','keep'].includes(asset?.dateKind||'expire')&&!billingCycles[asset?.cycle];}
function needsConfirm(asset){return ['expire','keep'].includes(asset?.dateKind||'expire')&&!!billingCycles[asset?.cycle];}
const confirmWords={expire:{ask:tr('续上了吗'),due:tr('应自动续费'),yes:tr('已续上'),no:tr('没续上'),remind:tr('昨天该自动续费，确认续上了吗')},
 keep:{ask:tr('保号做了吗'),due:tr('保号期限'),yes:tr('做了'),no:tr('没做'),remind:tr('昨天是保号期限，这次保号做了吗')}};

// What happens after an expiry, for providers whose rules are published. Days count from the expiry date; `to` is the last day of a
// stage, rounded to the safe side where the provider's wording leaves a day open. Unmatched records just show days since expiry.
const LIFECYCLE_RULES=[
 {id:'cloudflare-domain',type:'domain',provider:/cloudflare/i,gtld:true,brief:tr('过期即进入 30 天赎回期（可能加价）'),end:tr('已删除，任何人都能注册'),
  stages:[{to:30,label:tr('赎回期'),can:tr('还能恢复，可能要加价，期间不能转移')},{to:35,label:tr('待删除'),can:tr('已经不能恢复')}]},
 {id:'namecheap-domain',type:'domain',provider:/namecheap/i,gtld:true,brief:tr('过期后约 30 天内可原价续，之后赎回要加价'),end:tr('已删除，任何人都能注册'),
  stages:[{to:29,label:tr('宽限期'),can:tr('还能按原价续费')},{to:59,label:tr('赎回期'),can:tr('还能赎回，要另付赎回费')},{to:64,label:tr('待删除'),can:tr('已经不能恢复')}]},
 // 阿里云 and 腾讯云 registrars stop resolving the day after expiry, inside the full-price window (research D8); .cn and .hk run shorter
 // than a gTLD (D9). Official pages checked 2026-10-23.
 {id:'aliyun-domain-cn',type:'domain',provider:/阿里云|万网|aliyun|alibaba/i,tld:/^(cn|中国|公司|xn--fiqs8s|xn--55qx5d)$/,brief:tr('过期次日停止解析，30 天内可原价续'),end:tr('已删除，任何人都能注册'),
  stages:[{to:30,label:tr('续费期'),can:tr('已停止解析，还能按原价续费')},{to:44,label:tr('赎回期'),can:tr('还能赎回，要另付赎回费')},{to:49,label:tr('待删除'),can:tr('已经不能恢复')}]},
 {id:'aliyun-domain-hk',type:'domain',provider:/阿里云|万网|aliyun|alibaba/i,tld:/^hk$/,brief:tr('过期次日停止解析，28 天内可原价续，没有赎回期'),end:tr('已删除，任何人都能注册'),
  stages:[{to:28,label:tr('续费期'),can:tr('已停止解析，还能按原价续费')}]},
 {id:'aliyun-domain',type:'domain',provider:/阿里云|万网|aliyun|alibaba/i,gtld:true,brief:tr('过期次日停止解析，30 天内可原价续'),end:tr('已删除，任何人都能注册'),
  stages:[{to:30,label:tr('续费期'),can:tr('已停止解析，还能按原价续费')},{to:60,label:tr('赎回期'),can:tr('还能赎回，要另付赎回费')},{to:65,label:tr('待删除'),can:tr('已经不能恢复')}]},
 {id:'tencent-domain-cn',type:'domain',provider:/腾讯云|dnspod|tencent/i,tld:/^(cn|中国|公司|xn--fiqs8s|xn--55qx5d)$/,brief:tr('过期后停止解析，约 30 天内可原价续'),end:tr('已开放注册，任何人都能注册'),
  stages:[{to:30,label:tr('宽限期'),can:tr('已停止解析，还能按原价续费')},{to:45,label:tr('赎回期'),can:tr('还能赎回，要另付赎回费，恢复解析要 24–48 小时')}]},
 {id:'tencent-domain',type:'domain',provider:/腾讯云|dnspod|tencent/i,gtld:true,brief:tr('过期后停止解析，约 30 天内可原价续'),end:tr('已删除，任何人都能注册'),
  stages:[{to:30,label:tr('宽限期'),can:tr('已停止解析，还能按原价续费')},{to:60,label:tr('赎回期'),can:tr('还能赎回，要另付赎回费，恢复解析要 24–48 小时')},{to:65,label:tr('待删除'),can:tr('已经不能恢复')}]},
 {id:'aliyun-server',type:'server',provider:/阿里云|aliyun|alibaba/i,brief:tr('过期即停机，约 15 天后释放，数据不可恢复'),end:tr('实例和数据已释放，不可恢复；没随实例释放的云盘、EIP、快照可能还在扣费'),
  stages:[{to:14,label:tr('已停机'),can:tr('续费后恢复，数据还在')}]},
 // 腾讯云 CVM: about 48 hours after expiry it is isolated into the recycle bin, kept 15 days from there (official, 2026-09-22).
 {id:'tencent-server',type:'server',provider:/腾讯云|tencent|qcloud/i,brief:tr('过期约 48 小时后停服进回收站，再过 15 天释放，数据不可恢复'),end:tr('实例和数据已释放，不可恢复；弹性 IP 等可能还在扣费'),
  stages:[{to:2,label:tr('即将停服'),can:tr('还在运行，续费即可')},{to:17,label:tr('在回收站'),can:tr('续费后恢复，数据还在')}]},
 // Databases go faster than servers: 阿里云 RDS locks at once and releases after 7 days, keeping only backups; 腾讯云 MySQL keeps running
 // a week, which reads as renewed when it is not (research B7, B8).
 {id:'aliyun-rds',type:'database',provider:/阿里云|aliyun|alibaba/i,brief:tr('过期即锁定，7 天后释放，只剩备份'),end:tr('备份也已删除，不可恢复'),
  stages:[{to:7,label:tr('已锁定'),can:tr('续费后解锁，数据还在')},{to:15,label:tr('已释放'),can:tr('只能从备份重建到新实例，连接地址会变')}]},
 {id:'tencent-mysql',type:'database',provider:/腾讯云|tencent|qcloud/i,brief:tr('过期后还能用 7 天，之后进回收站，再过 7 天清除'),end:tr('实例和数据已清除，不可恢复'),
  stages:[{to:7,label:tr('过期仍在运行'),can:tr('还在运行不等于已续费，续费即可')},{to:14,label:tr('在回收站'),can:tr('续费后恢复，数据还在')}]},
 {id:'render-free-db',type:'database',provider:/render/i,free:true,brief:tr('免费库到期后 14 天删除'),end:tr('库和数据已删除'),
  stages:[{to:14,label:tr('已到期'),can:tr('升级付费可以保住数据')}]},
 {id:'giffgaff-keep',type:'phone',provider:/giffgaff/i,brief:tr('过期即停用，30 天内还能申请 PAC 转网保号'),end:tr('号码已回收'),
  stages:[{to:30,label:tr('号码已停用'),can:tr('不能恢复，但还能申请 PAC 转网保号')}]}
];
function lifecycleRule(asset){
 if(!asset||!['expire','keep'].includes(asset.dateKind||'expire'))return null;
 const tld=String(asset.name||'').trim().toLowerCase().split('.').pop();
 return LIFECYCLE_RULES.find(rule=>rule.type===asset.type&&rule.provider.test(String(asset.provider||''))&&(!rule.gtld||/^[a-z]{3,}$/.test(tld))&&(!rule.tld||rule.tld.test(tld))&&(!rule.free||billingTypeOf(asset)==='free'))||null;
}
// Where a record stands on its rule: the stage it is in after expiry (with days left), or `gone` past the last stage; null before
// expiry, for a repeating date, or without a rule.
function lifecycleOf(asset,now=new Date()){
 const rule=lifecycleRule(asset),due=dayNumber(asset?.date);
 if(!rule||due===null||!runsOut(asset))return null;
 const since=localDay(now)-due;if(since<1)return null;
 const index=rule.stages.findIndex(stage=>since<=stage.to);
 if(index<0)return {rule,since,gone:true,label:rule.end};
 const stage=rule.stages[index];
 return {rule,since,gone:false,stage,last:index===rule.stages.length-1,daysLeft:stage.to-since,label:tr('{stage} · 还剩 {n} 天',{stage:stage.label,n:stage.to-since+1})};
}
function dueDays(asset,today,span){
 const start=dayNumber(asset?.date),months=billingCycles[asset?.cycle]?.months;
 if(start===null)return [];
 if(!months)return start>=today&&start-today<=span?[start]:[];
 const days=[];
 for(let step=0;step<=1200;step++){const day=step?dayNumber(addMonths(asset.date,months*step)):start;if(day-today>span)break;if(day>=today)days.push(day);}
 return days;
}
// The reminders from `now` on, per day: [[day, items]], nearest first. reminderPlan merges each day into one notification.
function reminderDays(assets,now=new Date()){
 const today=localDay(now),passed=now.getHours()>=REMINDER_HOUR,byDay=new Map();
 for(const asset of assets||[]){
  // 可丢 records stay on the board but send nothing (research Z19).
  if(asset.hiddenAt||asset.stopped||!asset.name||asset.importance==='disposable')continue;
  const kind=dateKinds[asset.dateKind]?asset.dateKind:'expire',price=asset.cost&&asset.cost!=='未知'?asset.cost:'';
  // A trial or a cancel-by date is about what gets charged after it, so that price joins the words even in a merged day (research T4).
  const after=['trial','cancel'].includes(asset.dateKind)&&price&&!isFreeCost(price)?tr('，之后 {price}',{price}):'',cost=after?'':price;
  const name=String(asset.name).slice(0,100),stake=phoneStake(assets,asset)||mailStake(assets,asset),add=(day,lead,when)=>{
   if(day<today||day===today&&passed)return;
   if(!byDay.has(day))byDay.set(day,[]);
   byDay.get(day).push({id:asset.id,name,lead,when:lead>=0?when+after:when,cost,stake});
  };
  const brief=lifecycleRule(asset)?.brief;
  const withBrief=(text,brief)=>brief?tr('{when}，{brief}',{when:text,brief}):text;
  for(const due of dueDays(asset,today,REMINDER_SPAN))for(const lead of reminderLeads(asset))add(due-lead,lead,withBrief(dateWhen(kind,lead,isoDay(due)),lead<=7&&brief));
  const start=dayNumber(asset.date);
  if(start===null)continue;
  const rule=lifecycleRule(asset);
  if(runsOut(asset)){
   add(start,0,withBrief(dateWhen(kind,0),rule?.brief));
   if(rule){
    const first=rule.stages[0];
    add(start+1,-1,kind==='keep'?tr('保号已过期，{stage}：{can}，还剩 {n} 天',{stage:first.label,can:first.can,n:first.to}):tr('已过期，{stage}：{can}，还剩 {n} 天',{stage:first.label,can:first.can,n:first.to}));
    for(const stage of rule.stages)if(stage.to>3)add(start+stage.to-2,-(stage.to-2),tr('{stage}只剩 3 天：{can}',{stage:stage.label,can:stage.can}));
   }else for(const after of AFTER_DUE_DAYS)add(start+after,-after,tr('{when}，看看还能不能补救',{when:dateWhen(kind,-after)}));
  }else if(needsConfirm(asset)){
   const due=dueDays(asset,today-1,REMINDER_SPAN)[0];
   if(due!==undefined)add(due+1,-1,confirmWords[asset.dateKind==='keep'?'keep':'expire'].remind);
  }
 }
 return [...byDay.entries()].sort((a,b)=>a[0]-b[0]);
}
function reminderPlan(assets,now=new Date()){
 return reminderDays(assets,now).slice(0,REMINDER_LIMIT).map(([day,items])=>{
  items.sort((a,b)=>a.lead-b.lead||a.name.localeCompare(b.name));
  const one=items.length===1?items[0]:null,list=items.slice(0,3).map(item=>`${item.name} ${item.when}`).join(tr('；'));
  return {id:`reminder-${isoDay(day)}`,when:`${isoDay(day)}T${String(REMINDER_HOUR).padStart(2,'0')}:00`,
   title:one?one.name:tr('{n} 项需要留意',{n:items.length}),body:one?[one.when,one.stake,one.cost].filter(Boolean).join(' · '):items.length>3?tr('{list} 等 {n} 项',{list,n:items.length}):list,assetId:one?one.id:null};
 });
}
// What came due while nobody was looking (research U3): the reminders that went off between `since` (the last time the board was in
// front of someone) and `now`. Notifications only reach this Mac, and not when it is shut or its person is away; one record per entry,
// latest first.
function missedReminders(assets,since,now=new Date()){
 const today=localDay(now),passed=now.getHours()>=REMINDER_HOUR,seen=new Map();
 for(const [day,items] of reminderDays(assets,since)){
  if(day>today||day===today&&!passed)break;
  for(const item of items)seen.set(item.id,{id:item.id,name:item.name,day:isoDay(day)});
 }
 return [...seen.values()].sort((a,b)=>b.day.localeCompare(a.day)||a.name.localeCompare(b.name));
}

// Platform sync merge. Pure: returns a new board plus name collisions that need a person's decision.
function syncKey(source,externalId,kind){
 if(!externalId&&externalId!==0)return null;
 const id=String(externalId);
 if(source==='cloudflare')return `cloudflare:${kind||'zone'}:${id}`;
 if(source==='github')return `github:${id}`;
 if(source==='ssh')return `ssh:${id}`;
 if(source==='csv')return `csv:${id}`;
 if(Object.hasOwn(CLOUD_IMPORTS,source||''))return `${source}:${kind}:${id}`;
 return `${source}:${id}`;
}

// Registrars whose domain list the Mac app reads (从注册商导入, read-only): where the person makes the API credentials, and the domain
// list a record links to. Credentials stay in the Keychain on the Swift side; the page only names the fields.
const REGISTRARS={
 namecheap:{name:'Namecheap',keyUrl:'https://ap.www.namecheap.com/settings/tools/apiaccess/',manage:'https://ap.www.namecheap.com/domains/list/',
  fields:[{key:'apiUser',label:'API 用户名',secret:false},{key:'apiKey',label:'API Key',secret:true},{key:'clientIp',label:'白名单 IPv4',secret:false}]},
 porkbun:{name:'Porkbun',keyUrl:'https://porkbun.com/account/api',manage:'https://porkbun.com/account/domainsSpeedy',
  fields:[{key:'apiKey',label:'API Key',secret:true},{key:'secretKey',label:'Secret Key',secret:true}]}
};
// Cloud platforms whose servers, deployments, databases and domains the Mac app reads (从云平台导入, read-only), per kind: the record
// type and what `purpose` says on a new record. `wide`: the platform has no read-only token, so the dialog asks for a confirmation
// before one is kept. Credentials stay in the Keychain on the Swift side; the page only names the fields.
const CLOUD_IMPORTS={
 hetzner:{name:'Hetzner',keyUrl:'https://console.hetzner.com/projects',manage:'https://console.hetzner.com/projects',host:'hetzner.com',
  kinds:{server:{type:'server',purpose:'Cloud Server'}},
  fields:[{key:'token',label:'API 令牌',secret:true},{key:'project',label:'项目名（可选）',secret:false,optional:true}]},
 digitalocean:{name:'DigitalOcean',keyUrl:'https://cloud.digitalocean.com/account/api/tokens',manage:'https://cloud.digitalocean.com/',host:'digitalocean.com',
  kinds:{droplet:{type:'server',purpose:'Droplet'},app:{type:'deployment',purpose:'App Platform'},database:{type:'database',purpose:'Managed Database'}},
  fields:[{key:'token',label:'API 令牌',secret:true}]},
 vercel:{name:'Vercel',keyUrl:'https://vercel.com/account/tokens',manage:'https://vercel.com/dashboard',host:'vercel.com',wide:true,
  kinds:{project:{type:'deployment',purpose:'Vercel 项目'},domain:{type:'domain',purpose:''}},
  fields:[{key:'token',label:'API 令牌',secret:true},{key:'team',label:'团队 ID 或 slug（可选）',secret:false,optional:true}]}
};
// Sources whose records belong to a platform: the form keeps their source, and they cannot be dragged into another category.
const PLATFORM_SOURCES=['cloudflare','github',...Object.keys(REGISTRARS),...Object.keys(CLOUD_IMPORTS)];
function assetSyncKey(asset){
 if(!asset)return null;
 return syncKey(asset.source,asset.externalId,asset.resourceKind)||([...PLATFORM_SOURCES,'ssh'].includes(asset.source)?asset.id:null);
}

function isBlacklisted(board,key){return !!key&&Array.isArray(board.deletedExternalIds)&&board.deletedExternalIds.includes(key);}

function findByExternal(board,source,externalId,kind){
 const id=String(externalId);
 return board.assets.find(asset=>asset.source===source&&asset.externalId!=null&&String(asset.externalId)===id&&(source==='cloudflare'?(asset.resourceKind||'zone')===(kind||'zone'):!Object.hasOwn(CLOUD_IMPORTS,source)||asset.resourceKind===kind));
}

function findNameCollision(board,source,name,type,externalId){
 return board.assets.find(asset=>asset.type===type&&asset.name===name&&asset.source!=='demo'&&!(asset.source===source&&asset.externalId!=null&&String(asset.externalId)===String(externalId)));
}

function ensureBlock(board,type){if(!board.blocks.some(block=>block.id===type))board.blocks.push({id:type,folded:false});}
// Blocks saved before 2026-09-29 used collapsed:true for what is now the compact card style.

// Rows written by a one-off file import carry syncedAt too; only live sources (Cloudflare, GitHub, ~/.ssh/config) are "synced".
function syncedLabel(a){return a?.source==='csv'?'导入于':'同步于';}
// A source that syncs by itself and has stopped answering looks as if it still syncs: an expired or revoked token just leaves the
// records as they were (research U4). For the given automatic sources, the newest sync per source and account, when it is older than
// STALE_SYNC_DAYS; the oldest first. Manual sources (GitHub, ~/.ssh/config) are as fresh as the person last made them, so not here.
const STALE_SYNC_DAYS=3,SYNC_SOURCE_NAMES={cloudflare:'Cloudflare',github:'GitHub',ssh:'~/.ssh/config',...Object.fromEntries([...Object.entries(REGISTRARS),...Object.entries(CLOUD_IMPORTS)].map(([key,r])=>[key,r.name]))};
function staleSyncs(assets,{now=new Date(),auto=[]}={}){
 const groups=new Map(),today=localDay(now);
 for(const a of assets||[]){
  const at=Date.parse(a.syncedAt);if(a.hiddenAt||a.syncMissing||!auto.includes(a.source)||!at)continue;
  const key=`${a.source}\n${a.account||''}`,group=groups.get(key)||{source:a.source,name:SYNC_SOURCE_NAMES[a.source]||a.source,account:a.account||'',last:0,count:0};
  group.last=Math.max(group.last,at);group.count++;groups.set(key,group);
 }
 return [...groups.values()].map(g=>({...g,days:today-localDay(new Date(g.last))})).filter(g=>g.days>STALE_SYNC_DAYS).sort((x,y)=>y.days-x.days);
}
function applySyncedFields(asset,fields){Object.assign(asset,fields);asset.syncMissing=false;}

// The platform's name is kept as syncName: a record whose name differs from it was renamed by the person, and a sync keeps that name.
// A domain arrives as a Zone row (id = zone id) and, with Registrar access, as a Registrar row (id = account:domain); both describe
// one domain, so they meet on the platform name. A domain bought after connecting may show up first as a Registrar row (the zone
// comes later) or under a new zone id (zone removed and added again): its Zone row then takes over that record, not a duplicate.
function mergeCloudflare(board,result,syncedAt=new Date().toISOString()){
 const next=structuredClone(board),resources=result.resources||[],queried=new Set(result.queriedKinds||[]),seen=new Set(),collisions=[];
 let added=0;
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 const kindOf=item=>item.kind==='registrar'?'zone':item.kind||'zone',rowId=item=>`cloudflare-${kindOf(item)}-${item.id}`;
 const isDomain=item=>kindOf(item)==='zone',blocked=item=>isBlacklisted(next,syncKey('cloudflare',item.id,kindOf(item)))||isBlacklisted(next,rowId(item));
 // A domain deleted here stays deleted whichever of its two rows names it.
 const deletedDomains=new Set(resources.filter(item=>isDomain(item)&&blocked(item)).map(item=>item.name));
 const zoneIds=new Set(resources.filter(item=>(item.kind||'zone')==='zone').map(item=>String(item.id)));
 const platformName=asset=>asset.syncName??asset.name;
 const sameDomain=item=>next.assets.find(asset=>asset.source==='cloudflare'&&asset.type==='domain'&&platformName(asset)===item.name
  &&(item.kind==='registrar'||!zoneIds.has(String(asset.externalId))));
 for(const item of resources){
  const kind=item.kind||'zone',resourceKind=kindOf(item),type=resourceKind==='zone'?'domain':kind==='r2'?'storage':'deployment',id=rowId(item);
  seen.add(id);
  if(blocked(item)||isDomain(item)&&deletedDomains.has(item.name))continue;
  const expiry=item.expiresAt?String(item.expiresAt).slice(0,10):'';
  const renewOn=item.autoRenew===true||item.autoRenew==='1'||item.autoRenew===1,renewOff=item.autoRenew===false||item.autoRenew==='0'||item.autoRenew===0;
  const fields={name:item.name,syncName:item.name,account:item.account,syncStatus:item.status,syncedAt,resourceKind,externalId:item.id,source:'cloudflare',provider:'Cloudflare',...(renewOn||renewOff?{autoRenew:renewOn?'on':'off'}:{}),...(resourceKind==='zone'&&item.status==='active'?{dnsHost:'Cloudflare'}:{})};
  // The registrar's own auto-renew switch decides whether the date repeats: off means it will simply expire.
  if(expiry){fields.date=expiry;fields.dateKind='expire';if(renewOn)fields.cycle='yearly';else if(renewOff)fields.cycle='';}
  const byPlatform=next.assets.find(asset=>asset.id===id)||findByExternal(next,'cloudflare',item.id,resourceKind);
  const existing=byPlatform||(isDomain(item)?sameDomain(item):null);
  if(existing){
   // A Zone row taking over a record found by name moves it onto the zone id; a Registrar row never changes the id.
   const externalId=!byPlatform&&kind==='zone'?item.id:existing.externalId||fields.externalId,own=platformName(existing)!==existing.name?existing.name:null;
   applySyncedFields(existing,{...fields,externalId,resourceKind:existing.resourceKind||fields.resourceKind});
   if(own!=null)existing.name=own;
   if(expiry){existing.date=expiry;existing.dateKind='expire';if(renewOn)existing.cycle='yearly';else if(renewOff)existing.cycle='';existing.event=`${expiry} ${dateKinds.expire.future}`;}
   else existing.event=item.status||existing.event||'状态未知';
   if(item.account)existing.account=item.account;
   seen.add(existing.id);
  }else{
   const collision=findNameCollision(next,'cloudflare',item.name,type,item.id);
   if(collision){
    // The Zone and Registrar rows of one domain ask once; the expiry joins the question.
    const asked=collisions.find(entry=>entry.assetId===collision.id&&entry.name===item.name);
    if(asked){if(expiry)Object.assign(asked.fields,{date:expiry,dateKind:'expire',...('cycle' in fields?{cycle:fields.cycle}:{})});continue;}
    collisions.push({assetId:collision.id,name:item.name,source:'Cloudflare',fields:{...fields,type,url:item.url||collision.url,date:expiry||collision.date,dateKind:expiry?'expire':collision.dateKind}});continue;
   }
   const purpose=resourceKind==='zone'?'DNS Zone':kind==='r2'?'R2 Bucket':kind==='pages'?'Pages 项目':'Worker 脚本';
   next.assets.push({id,createdAt:syncedAt,type,name:item.name,syncName:item.name,provider:'Cloudflare',account:item.account,purpose,event:expiry?`${expiry} ${dateKinds.expire.future}`:(item.status||'状态未知'),date:expiry,dateKind:expiry?'expire':'expire',cycle:renewOn?'yearly':'',cost:'未知',notes:expiry?'Cloudflare Registrar 同步（含到期日）。':'Cloudflare 资源列表同步；到期日和账单未知。',url:item.url,art:'generic',source:'cloudflare',resourceKind,externalId:item.id,syncStatus:item.status,syncedAt,...('autoRenew' in fields?{autoRenew:fields.autoRenew}:{}),...('dnsHost' in fields?{dnsHost:fields.dnsHost}:{})});
   added++;
  }
  ensureBlock(next,type);
 }
 for(const asset of next.assets)if(asset.source==='cloudflare'&&queried.has(asset.resourceKind||'zone')&&!seen.has(asset.id))asset.syncMissing=true;
 return {board:next,added,read:resources.length,collisions};
}

// The registrar's own auto-renew switch, as last synced (research D2).
const AUTO_RENEW_WORDS={on:tr('开'),off:tr('关')};
// Branches and the latest Actions run of each repository, read with the GitHub sync when 设置 › 功能 › 仓库分支和 Actions is on (Mac).
// The first read is the baseline; a branch that appears after it is new for NEW_BRANCH_DAYS. Details off drops all of it again;
// a repository the sync skipped (archived, past the limit) or could not read keeps what it had.
const NEW_BRANCH_DAYS=14,BRANCH_LIMIT=100,REPO_DETAIL_FIELDS=['branches','branchesMore','branchSeen','branchesFrom','ciRun','repoDenied'];
const CI_STATES={success:tr('成功',null,'ci'),failure:tr('失败',null,'ci'),timed_out:tr('超时',null,'ci'),startup_failure:tr('启动失败',null,'ci'),action_required:tr('待批准',null,'ci'),cancelled:tr('已取消',null,'ci'),skipped:tr('已跳过',null,'ci'),neutral:tr('已完成',null,'ci'),running:tr('运行中',null,'ci')};
const CI_BAD=['failure','timed_out','startup_failure'];
function cleanCiRun(run){
 if(!run||typeof run!=='object')return null;
 const at=String(run.at||''),url=String(run.url||''),text=(v,n)=>String(v||'').slice(0,n);
 if(!/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(at)||!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/.test(url))return null;
 const state=run.status!=='completed'?'running':CI_STATES[run.conclusion]?run.conclusion:'neutral';
 return {state,name:text(run.name,100),branch:text(run.branch,255),event:text(run.event,40),at,url};
}
function repoDetailFields(prev,details,syncedAt){
 if(!details||typeof details!=='object')return null;
 if(details.skipped)return {};
 const out={repoDenied:(Array.isArray(details.denied)?details.denied:[]).filter(x=>x==='branches'||x==='actions')};
 if(Array.isArray(details.branches)){
  const names=[...new Set(details.branches.filter(n=>typeof n==='string'&&n&&n.length<=255))].sort().slice(0,BRANCH_LIMIT),seen={};
  for(const name of names)seen[name]=prev?.branchSeen?.[name]||syncedAt;
  Object.assign(out,{branches:names,branchesMore:!!details.more,branchSeen:seen,branchesFrom:prev?.branchesFrom||syncedAt});
 }
 if(details.run===null)out.ciRun=null;else if(details.run){const run=cleanCiRun(details.run);if(run)out.ciRun=run;}
 return out;
}
function newBranches(a,now=Date.now()){
 const from=Date.parse(a?.branchesFrom||''),seen=a?.branchSeen&&typeof a.branchSeen==='object'?a.branchSeen:{};
 if(!Number.isFinite(from))return [];
 return (a.branches||[]).filter(name=>{const at=Date.parse(seen[name]||'');return at>from&&now-at<=NEW_BRANCH_DAYS*86400000;}).sort((x,y)=>Date.parse(seen[y])-Date.parse(seen[x]));
}
function applyRepoDetails(asset,repo,syncedAt){const detail=repoDetailFields(asset,repo.details,syncedAt);if(detail)Object.assign(asset,detail);else for(const key of REPO_DETAIL_FIELDS)delete asset[key];}
function mergeGitHub(board,result,syncedAt=new Date().toISOString()){
 const next=structuredClone(board),repositories=result.repositories||[],seen=new Set(),collisions=[];
 let added=0;
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 for(const repo of repositories){
  const id='github-repo-'+repo.id,status=repo.archived?'已归档':repo.private?'私有仓库':'公开仓库';
  seen.add(id);
  if(isBlacklisted(next,syncKey('github',repo.id))||isBlacklisted(next,id))continue;
  const fields={name:repo.name,account:repo.owner,updatedAt:repo.updatedAt||'',...(repo.pushedAt?{pushedAt:repo.pushedAt}:{}),...(typeof repo.defaultBranch==='string'&&repo.defaultBranch&&repo.defaultBranch.length<=255?{defaultBranch:repo.defaultBranch}:{}),syncStatus:status,syncedAt,externalId:repo.id,source:'github',provider:'GitHub',event:status};
  const existing=next.assets.find(asset=>asset.id===id)||findByExternal(next,'github',repo.id);
  if(existing){
   applySyncedFields(existing,fields);applyRepoDetails(existing,repo,syncedAt);
   if(repo.url)existing.url=repo.url;
   seen.add(existing.id);
  }else{
   const collision=findNameCollision(next,'github',repo.name,'repository',repo.id);
   if(collision){collisions.push({assetId:collision.id,name:repo.name,source:'GitHub',fields:{...fields,...repoDetailFields(null,repo.details,syncedAt),type:'repository',url:repo.url||collision.url,purpose:repo.description?.slice(0,100)||collision.purpose||'代码仓库'}});continue;}
   next.assets.push({id,createdAt:syncedAt,type:'repository',name:repo.name,provider:'GitHub',account:repo.owner,purpose:repo.description?.slice(0,100)||'代码仓库',event:status,date:'',cost:'未知',notes:'GitHub 仓库元数据同步。',url:repo.url,art:'generic',source:'github',externalId:repo.id,updatedAt:repo.updatedAt||'',...(repo.pushedAt?{pushedAt:repo.pushedAt}:{}),...(fields.defaultBranch?{defaultBranch:fields.defaultBranch}:{}),...repoDetailFields(null,repo.details,syncedAt),syncStatus:status,syncedAt});
   added++;
  }
 }
 for(const asset of next.assets)if(asset.source==='github'&&!seen.has(asset.id))asset.syncMissing=true;
 ensureBlock(next,'repository');
 return {board:next,added,read:repositories.length,collisions};
}

// A registrar's date as its API writes it: Namecheap MM/DD/YYYY, Porkbun "YYYY-MM-DD HH:MM:SS" (UTC), or ISO; '' unless it is a real day.
function registrarDate(value){
 const text=String(value??'').trim();let match,y,m,d;
 if((match=/^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text)))[,y,m,d]=match;
 else if((match=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)))[,m,d,y]=match;
 else return '';
 const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`,day=dayNumber(iso);
 return day!==null&&isoDay(day)===iso&&+y>=1985&&+y<=2200?iso:'';
}
// true / false for the ways the APIs say yes and no ("true", 1, "1", "yes"); null when it is not said.
function registrarFlag(value){const text=String(value??'').trim().toLowerCase();return ['true','1','yes','on'].includes(text)?true:['false','0','no','off'].includes(text)?false:null;}
// What Swift passed on, checked again here: a domain name each (no addresses, no duplicates), an id made of plain characters (the
// domain itself when the registrar has no id), the expiry date, auto-renew and the status as a short lowercase word. At most 5000.
const REGISTRAR_LIMIT=5000;
function cleanRegistrarDomains(list){
 const domains=[],ids=new Set();let skipped=0;
 for(const raw of Array.isArray(list)?list.slice(0,REGISTRAR_LIMIT):[]){
  const name=String(raw?.name??'').trim().toLowerCase().replace(/\.$/,''),id=String(raw?.id??'').trim()||name;
  if(!DOMAIN_NAME.test(name)||!/^[\w.-]{1,100}$/.test(id)||ids.has(id)){skipped++;continue;}
  ids.add(id);
  const status=String(raw?.status??'').trim().toLowerCase().replace(/[^a-z_ -]/g,'').slice(0,30);
  domains.push({id,name,expires:registrarDate(raw?.expires),autoRenew:registrarFlag(raw?.autoRenew),status});
 }
 if(Array.isArray(list)&&list.length>REGISTRAR_LIMIT)skipped+=list.length-REGISTRAR_LIMIT;
 return {domains,skipped};
}
// The credentials typed for a registrar, checked before anything is sent (Swift checks them again): '' when they look right, else what
// is wrong. Namecheap: API user (≤ 20), API key (letters and digits, ≤ 50) and the whitelisted public IPv4 the requests come from;
// Porkbun: the API key (pk1_…) and the secret key (sk1_…), the order its page shows them in.
function registrarCredentialProblem(source,values){
 const v=Object.fromEntries((REGISTRARS[source]?.fields||[]).map(f=>[f.key,String(values?.[f.key]??'').trim()]));
 if(!Object.hasOwn(REGISTRARS,source))return tr('不认识这个注册商');
 if(Object.values(v).some(x=>!x))return tr('请把每一栏都填上');
 if(source==='namecheap'){
  if(!/^[A-Za-z0-9_.-]{1,20}$/.test(v.apiUser))return tr('API 用户名是 Namecheap 的登录名，最多 20 个字母、数字或 _ . -');
  if(!/^[A-Za-z0-9]{16,50}$/.test(v.apiKey))return tr('API Key 是 Namecheap API Access 页面上的一串字母和数字');
  const parts=v.clientIp.split('.');
  if(parts.length!==4||parts.some(p=>!/^(?:0|[1-9]\d{0,2})$/.test(p)||+p>255))return tr('白名单 IP 要填一个 IPv4 地址，例如 203.0.113.10');
  const [a,b]=parts.map(Number);
  if(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127)return tr('要填这台 Mac 上网时的公网 IPv4（Namecheap 白名单里的那个），不是局域网地址');
 }
 if(source==='porkbun'){
  if(!/^pk1_[A-Za-z0-9]{8,128}$/.test(v.apiKey))return tr('API Key 以 pk1_ 开头');
  if(!/^sk1_[A-Za-z0-9]{8,128}$/.test(v.secretKey))return tr('Secret Key 以 sk1_ 开头');
 }
 return '';
}
// Registrar imports merge like Cloudflare: ids look like namecheap-domain-<id>, a deleted one stays deleted (deletedExternalIds), the
// name the person gave a record is kept (syncName holds the registrar's), a same-name record of another source is asked about
// (collisions), and the account's records this list no longer returns are marked syncMissing, never removed. A list the registrar
// returned only in part (complete: false) marks nothing missing. The registrar's auto-renew switch decides whether the date repeats.
function mergeRegistrar(board,result,syncedAt=new Date().toISOString()){
 const source=result?.source,vendor=REGISTRARS[source];
 if(!vendor||!Object.hasOwn(REGISTRARS,source))return {board,added:0,read:0,collisions:[],skipped:0};
 const next=structuredClone(board),{domains,skipped}=cleanRegistrarDomains(result.domains),account=String(result.account||'').trim().slice(0,100),seen=new Set(),collisions=[];
 let added=0;
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 for(const item of domains){
  const id=`${source}-domain-${item.id}`;seen.add(id);
  if(isBlacklisted(next,syncKey(source,item.id))||isBlacklisted(next,id))continue;
  const renew=item.autoRenew,fields={syncName:item.name,account,syncStatus:item.status,syncedAt,externalId:item.id,source,provider:vendor.name,...(renew===null?{}:{autoRenew:renew?'on':'off'})};
  if(item.expires)Object.assign(fields,{date:item.expires,dateKind:'expire',event:`${item.expires} ${dateKinds.expire.future}`,...(renew===null?{}:{cycle:renew?'yearly':''})});
  const existing=next.assets.find(asset=>asset.id===id)||findByExternal(next,source,item.id);
  if(existing){
   const own=(existing.syncName??existing.name)!==existing.name?existing.name:null;
   applySyncedFields(existing,{...fields,name:own??item.name});
   seen.add(existing.id);
  }else{
   const collision=findNameCollision(next,source,item.name,'domain',item.id);
   if(collision){collisions.push({assetId:collision.id,name:item.name,source:vendor.name,fields:{...fields,name:item.name,type:'domain',url:collision.url||vendor.manage}});continue;}
   next.assets.push({id,createdAt:syncedAt,type:'domain',name:item.name,purpose:'',date:'',dateKind:'expire',cycle:'',cost:'未知',event:item.status||'状态未知',
    notes:item.expires?`${vendor.name} 域名列表同步（含到期日）。`:`${vendor.name} 域名列表同步；到期日未知。`,url:vendor.manage,art:'generic',...fields});
   added++;
  }
 }
 if(result.complete!==false)for(const asset of next.assets)if(asset.source===source&&(asset.account||'')===account&&!seen.has(asset.id))asset.syncMissing=true;
 ensureBlock(next,'domain');
 return {board:next,added,read:domains.length,collisions,skipped};
}

const CLOUD_LIMIT=2000;
// What Swift passed on, checked again here: a known kind each, a plain id, a name (a real domain name for domains), at most IP_LIMIT
// addresses, a country code the board knows, a monthly price in a currency it knows, a link on the platform's own https host, an
// expiry day and auto-renew for domains, and the status as a short lowercase word. Each kind and id once; at most CLOUD_LIMIT.
function cleanCloudResources(source,list){
 const vendor=Object.hasOwn(CLOUD_IMPORTS,source||'')?CLOUD_IMPORTS[source]:null,resources=[],ids=new Set();let skipped=0;
 for(const raw of vendor&&Array.isArray(list)?list.slice(0,CLOUD_LIMIT):[]){
  const kind=String(raw?.kind??''),id=String(raw?.id??'').trim(),domain=kind==='domain';
  const name=domain?String(raw?.name??'').trim().toLowerCase().replace(/\.$/,''):String(raw?.name??'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,100);
  if(!Object.hasOwn(vendor.kinds,kind)||!/^[\w.-]{1,100}$/.test(id)||!name||domain&&!DOMAIN_NAME.test(name)||ids.has(`${kind}:${id}`)){skipped++;continue;}
  ids.add(`${kind}:${id}`);
  const item={kind,id,name,status:String(raw?.status??'').trim().toLowerCase().replace(/[^a-z_ -]/g,'').slice(0,30)};
  const ips=parseIps((Array.isArray(raw?.ips)?raw.ips:[]).filter(ip=>typeof ip==='string').join(' ')).ips.map(x=>x.ip);
  if(ips.length)item.ips=ips;
  const region=String(raw?.region??'').toUpperCase();
  if(regionName(region))item.region=region;
  const value=Number(raw?.price?.value),currency=String(raw?.price?.currency??'');
  if(currencyDisplay[currency]&&Number.isFinite(value)&&value>0&&value<100000)item.price={currency,value:String(Math.round(value*100)/100)};
  const detail=String(raw?.detail??'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,60);
  if(detail)item.detail=detail;
  try{const url=new URL(String(raw?.url??''));if(url.protocol==='https:'&&!url.username&&!url.password&&(url.hostname===vendor.host||url.hostname.endsWith('.'+vendor.host)))item.url=url.href;}catch{}
  if(domain){const expires=registrarDate(raw?.expires),renew=registrarFlag(raw?.autoRenew);if(expires)item.expires=expires;if(renew!==null)item.autoRenew=renew;}
  resources.push(item);
 }
 if(Array.isArray(list)&&list.length>CLOUD_LIMIT)skipped+=list.length-CLOUD_LIMIT;
 return {resources,skipped};
}
// The credentials typed for a cloud platform, checked before anything is sent (Swift checks them again): '' when they look right, else
// what is wrong. Optional fields may stay empty.
function cloudCredentialProblem(source,values){
 if(!Object.hasOwn(CLOUD_IMPORTS,source||''))return tr('不认识这个平台');
 const fields=CLOUD_IMPORTS[source].fields,v=Object.fromEntries(fields.map(f=>[f.key,String(values?.[f.key]??'').trim()]));
 if(fields.some(f=>!f.optional&&!v[f.key]))return tr('请填写 API 令牌');
 if(source==='hetzner'){
  if(!/^[A-Za-z0-9]{64}$/.test(v.token))return tr('Hetzner 的 API 令牌是 64 个字母和数字');
  if(v.project.length>60||/[\u0000-\u001f\u007f]/.test(v.project))return tr('项目名最多 60 字');
 }
 if(source==='digitalocean'&&!/^do[opr]_v1_[a-f0-9]{64}$/.test(v.token))return tr('DigitalOcean 的令牌以 dop_v1_ 开头');
 if(source==='vercel'){
  if(!/^[A-Za-z0-9_-]{20,128}$/.test(v.token))return tr('Vercel 的令牌是一串字母和数字');
  if(v.team&&!/^(?:team_[A-Za-z0-9]{1,60}|[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?)$/.test(v.team))return tr('团队要填 team_ 开头的 ID 或团队 slug');
 }
 return '';
}
// Cloud imports merge like Cloudflare: ids look like hetzner-server-<id>, a deleted one stays deleted (deletedExternalIds), the name the
// person gave a record is kept (syncName holds the platform's), a same-name record of another source is asked about (collisions),
// and the account's records of the kinds this answer read (queriedKinds; a kind the token may not read is left alone) that it no
// longer returns are marked syncMissing, never removed. Addresses, the region and the status follow the platform; the monthly price
// fills an empty cost, and after that the cost is the person's. A Vercel domain takes its expiry and auto-renew like a registrar's.
function mergeCloudImport(board,result,syncedAt=new Date().toISOString()){
 const source=result?.source,vendor=Object.hasOwn(CLOUD_IMPORTS,source||'')?CLOUD_IMPORTS[source]:null;
 if(!vendor)return {board,added:0,read:0,collisions:[],skipped:0};
 const next=structuredClone(board),{resources,skipped}=cleanCloudResources(source,result.resources),account=String(result.account||'').trim().slice(0,100),seen=new Set(),collisions=[];
 const queried=new Set((Array.isArray(result.queriedKinds)?result.queriedKinds:Object.keys(vendor.kinds)).filter(kind=>Object.hasOwn(vendor.kinds,kind)));
 let added=0;
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 for(const item of resources){
  const {type,purpose}=vendor.kinds[item.kind],id=`${source}-${item.kind}-${item.id}`;seen.add(id);
  if(isBlacklisted(next,syncKey(source,item.id,item.kind))||isBlacklisted(next,id))continue;
  const fields={syncName:item.name,account,syncStatus:item.status,syncedAt,externalId:item.id,resourceKind:item.kind,source,provider:vendor.name,
   ...(item.ips?{ips:item.ips}:{}),...(item.region?{region:item.region}:{})};
  if(type==='domain'){
   const renew=item.autoRenew??null;
   if(renew!==null)fields.autoRenew=renew?'on':'off';
   if(item.expires)Object.assign(fields,{date:item.expires,dateKind:'expire',event:`${item.expires} ${dateKinds.expire.future}`,...(renew===null?{}:{cycle:renew?'yearly':''})});
  }
  if(!fields.event)fields.event=item.status||'状态未知';
  const price=item.price?{cost:formatCost(item.price,'monthly'),cycle:'monthly'}:{};
  const existing=next.assets.find(asset=>asset.id===id)||findByExternal(next,source,item.id,item.kind);
  if(existing){
   const own=(existing.syncName??existing.name)!==existing.name?existing.name:null;
   applySyncedFields(existing,{...fields,name:own??item.name,...(!existing.cost||existing.cost==='未知'?price:{})});
   seen.add(existing.id);
  }else{
   const collision=findNameCollision(next,source,item.name,type,item.id);
   if(collision){collisions.push({assetId:collision.id,name:item.name,source:vendor.name,fields:{...fields,name:item.name,type,url:collision.url||item.url||vendor.manage,...(!collision.cost||collision.cost==='未知'?price:{})}});continue;}
   next.assets.push({id,createdAt:syncedAt,type,name:item.name,purpose:[purpose,item.detail].filter(Boolean).join(' · '),date:'',dateKind:type==='domain'?'expire':'renew',cycle:'',cost:'未知',
    notes:`${vendor.name} 资源列表同步${type==='domain'?(item.expires?'（含到期日）':'；到期日未知'):item.price?'；费用是列表月价，不含流量、备份和另计的附加项':'；账单未知'}。`,url:item.url||vendor.manage,art:'generic',...fields,...price});
   added++;
  }
  ensureBlock(next,type);
 }
 if(result.complete!==false)for(const asset of next.assets)if(asset.source===source&&(asset.account||'')===account&&queried.has(asset.resourceKind)&&!seen.has(asset.id))asset.syncMissing=true;
 return {board:next,added,read:resources.length,collisions,skipped};
}

function applyCollision(board,collision){
 const asset=board.assets.find(item=>item.id===collision.assetId);
 if(!asset)return false;
 applySyncedFields(asset,collision.fields);
 ensureBlock(board,asset.type);
 return true;
}

// Imported evidence (mail, OCR, pasted text) → reviewable candidates. Rules only; nothing leaves the device.
const monthNumbers={january:1,february:2,march:3,april:4,may:5,june:6,july:7,august:8,september:9,october:10,november:11,december:12,jan:1,feb:2,mar:3,apr:4,jun:6,jul:7,aug:8,sept:9,sep:9,oct:10,nov:11,dec:12};
const monthWords='january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';
const currencySymbols={'US$':'USD','HK$':'HKD','S$':'SGD','A$':'AUD','C$':'CAD','JP¥':'JPY','$':'USD','¥':'CNY','￥':'CNY','€':'EUR','£':'GBP'};
const currencyDisplay={USD:'$',CNY:'¥',EUR:'€',GBP:'£',HKD:'HK$',SGD:'S$',AUD:'A$',CAD:'C$',JPY:'JP¥'};
const amountNumber='(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
const amountPatterns=[
 [new RegExp('(US\\$|HK\\$|S\\$|A\\$|C\\$|JP¥|\\$|¥|￥|€|£)\\s?'+amountNumber,'g'),match=>[currencySymbols[match[1]],match[2]]],
 [new RegExp('\\b(USD|CNY|RMB|EUR|GBP|HKD|SGD|AUD|CAD|JPY)\\s?'+amountNumber,'gi'),match=>[match[1].toUpperCase(),match[2]]],
 [new RegExp(amountNumber+'\\s?(USD|CNY|RMB|EUR|GBP|HKD|SGD|AUD|CAD|JPY)\\b','gi'),match=>[match[2].toUpperCase(),match[1]]],
 [new RegExp(amountNumber+'\\s?元','g'),match=>['CNY',match[1]]]
];
const datePatterns=[
 [/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g,match=>[+match[1],+match[2],+match[3]]],
 [/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g,match=>[+match[1],+match[2],+match[3]]],
 [new RegExp(`\\b(${monthWords})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`,'gi'),match=>[+match[3],monthNumbers[match[1].toLowerCase()],+match[2]]],
 [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthWords})\\.?,?\\s+(20\\d{2})\\b`,'gi'),match=>[+match[3],monthNumbers[match[2].toLowerCase()],+match[1]]],
 [/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g,match=>+match[1]>12?[+match[3],+match[2],+match[1]]:[+match[3],+match[1],+match[2]]]
];
const dateKeywords={
 trial:/free trial|trial (?:ends|period|expires)|试用/gi,
 cancel:/cancel (?:by|before)|取消.{0,4}(?:截止|之前|前)/gi,
 renew:/auto-?renew\w*|renews?|renewal|next (?:billing|payment|charge|invoice)|will be (?:charged|billed)|billing date|续费|续订|自动扣款|扣款|下次|下一次/gi,
 expire:/expir\w*|valid (?:until|through)|到期|过期|有效期/gi,
 paid:/\bpaid\b|payment date|invoice date|date paid|order date|支付时间|付款时间|订单日期|交易时间/gi
};
const paymentProcessors=['stripe.com','paddle.com','paypal.com','fastspring.com','lemonsqueezy.com','gumroad.com','chargebee.com','recurly.com','alipay.com','apple.com','google.com'];
const domainSuffixes='com|net|org|io|dev|app|ai|co|me|xyz|cn|site|tech|studio|so|sh|cc|info|biz|top|link|page|cloud|design|blog|online|store|shop|space|fun|life|us|uk|de|jp|tw|hk|gg|tv|fm';
const ignoredDomains=new Set(['gmail.com','google.com','apple.com','icloud.com','outlook.com','hotmail.com','github.com','stripe.com','paypal.com','example.com']);

function scanAll(pattern,text){pattern.lastIndex=0;const matches=[];let match;while((match=pattern.exec(text))){matches.push(match);if(!match[0])pattern.lastIndex++;}return matches;}

function lineAt(text,index){
 const start=text.lastIndexOf('\n',index-1)+1,end=text.indexOf('\n',index);
 return text.slice(start,end<0?text.length:end);
}

function cycleNear(text){
 if(/^\s*(?:\/|per|a|每|按)\s*(?:mo\b|month|月)/i.test(text))return 'monthly';
 if(/^\s*(?:\/|per|a|每|按)\s*(?:yr\b|year|年)/i.test(text))return 'yearly';
 return null;
}

function textCycle(text){
 const monthly=/\bmonthly\b|per month|\/\s?mo\b|每月|月付|包月|按月|月度/i.test(text),yearly=/\bannual(?:ly)?\b|\byearly\b|per year|\/\s?(?:yr|year)\b|每年|年付|包年|按年|年度/i.test(text);
 return monthly===yearly?null:monthly?'monthly':'yearly';
}

function findAmounts(text){
 const found=[];
 for(const [pattern,read] of amountPatterns)for(const match of scanAll(pattern,text)){
  const [code,raw]=read(match),value=Number(raw.replace(/,/g,''));
  if(!(value>0))continue;
  if(found.some(item=>match.index<item.end&&item.index<match.index+match[0].length))continue;
  const line=lineAt(text,match.index);
  let score=0;
  if(/total|amount due|amount charged|grand total|合计|总计|实付|应付|支付金额|付款金额/i.test(line))score+=3;
  if(/charged|renew|billed|price|amount|金额|费用|续费|扣款/i.test(line))score+=2;
  if(/tax|vat|gst|discount|coupon|credit|refund|税|优惠|折扣|退款|余额/i.test(line))score-=3;
  found.push({currency:code==='RMB'?'CNY':code,value:raw,index:match.index,end:match.index+match[0].length,score,cycle:cycleNear(text.slice(match.index+match[0].length,match.index+match[0].length+16))});
 }
 return found.sort((left,right)=>right.score-left.score||left.index-right.index);
}

function nearestKind(text,start,end){
 const before=text.slice(Math.max(0,start-100),start),after=text.slice(end,end+14);
 let best=null,distance=Infinity;
 for(const [kind,pattern] of Object.entries(dateKeywords)){
  for(const match of scanAll(pattern,before)){const gap=before.length-(match.index+match[0].length);if(gap<distance){best=kind;distance=gap;}}
  for(const match of scanAll(pattern,after)){if(match.index<distance){best=kind;distance=match.index;}}
 }
 return best||'unknown';
}

function findDates(text){
 const found=[];
 for(const [pattern,read] of datePatterns)for(const match of scanAll(pattern,text)){
  const [year,month,day]=read(match),value=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  if(dayNumber(value)===null||found.some(item=>match.index<item.end&&item.index<match.index+match[0].length))continue;
  found.push({value,index:match.index,end:match.index+match[0].length,kind:nearestKind(text,match.index,match.index+match[0].length)});
 }
 return found.sort((left,right)=>left.index-right.index);
}

function findDomains(text,exclude){
 const counts=new Map(),pattern=new RegExp(`((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${domainSuffixes}))(?![\\w-]|\\.[a-z])`,'gi');
 for(const match of scanAll(pattern,text)){
  const before=text[match.index-1]||' ';
  if(/[@/\w.-]/.test(before))continue;
  const domain=match[1].toLowerCase().replace(/^www\./,'');
  if(ignoredDomains.has(domain)||exclude.has(registrableDomain(domain)))continue;
  counts.set(domain,(counts.get(domain)||0)+1);
 }
 return [...counts].sort((left,right)=>right[1]-left[1]).map(([domain])=>domain);
}

function parseSender(value){
 const text=String(value||'').trim(),match=/^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(text);
 const address=(match?match[2]:text.includes('@')?text:'').trim().toLowerCase();
 return {name:(match?match[1]:text.includes('@')?'':text).trim(),address,host:address.split('@')[1]||''};
}

function registrableDomain(host){
 const labels=String(host||'').toLowerCase().split('.').filter(Boolean);
 if(labels.length<=2)return labels.join('.');
 return (labels.at(-1).length===2&&['co','com','net','org','gov','edu','ac'].includes(labels.at(-2))?labels.slice(-3):labels.slice(-2)).join('.');
}

function cleanMerchant(name){
 let value=String(name||'').replace(/\s+/g,' ').trim(),previous;
 do{previous=value;value=value.replace(/[\s.。!！]+$/,'').replace(/[\s,|·:-]*\b(?:billing|receipts?|invoices?|team|support|notifications?|no-?reply|payments?|accounts?|sales|customer (?:care|service)|via .+)$/i,'').replace(/[\s,|·:-]*(?:账单|通知|客服|团队)$/,'').trim();}while(value!==previous);
 return /^(?:no-?reply|billing|support|notifications?|info|hello)$/i.test(value)?'':value;
}

function capitalize(value){return value?value[0].toUpperCase()+value.slice(1):'';}

function dayFromDateString(value){
 if(!value)return null;
 const exact=dayNumber(String(value).slice(0,10));
 if(exact!==null&&/^\d{4}-\d{2}-\d{2}$/.test(String(value)))return exact;
 const time=Date.parse(value);
 return Number.isFinite(time)?localDay(new Date(time)):null;
}

function guessAssetType(text,domains){
 if(domains.length&&/domain|域名|registrar|whois|注册商/i.test(text))return 'domain';
 if(/\b(?:vps|server|droplet|instance|linode|vultr|hetzner|ec2|lightsail)\b|服务器|云主机|轻量应用/i.test(text))return 'server';
 if(/\b(?:database|postgres(?:ql)?|mysql|redis|mongodb|supabase|planetscale|neon|turso|upstash|appwrite)\b|数据库/i.test(text))return 'database';
 if(/\b(?:vercel|netlify|render\.com|railway|fly\.io|koyeb|heroku|zeabur)\b/i.test(text))return 'deployment';
 if(/\b(?:licen[cs]e|lifetime)\b|授权|许可证|激活码/i.test(text))return 'license';
 if(/\b(?:openai|chatgpt|anthropic|claude|midjourney|perplexity|cursor|copilot|gemini|runway|elevenlabs|suno|deepseek)\b/i.test(text))return 'ai';
 return 'subscription';
}

function evidencePayload(row){
 let payload=row.payload||{};
 if(typeof payload==='string'){try{payload=JSON.parse(payload)||{};}catch{payload={};}}
 return payload&&typeof payload==='object'?payload:{};
}

function evidenceFacts(row,types=[]){
 const payload=evidencePayload(row);
 const sender=parseSender(row.kind==='gmail'?row.source:''),senderDomain=registrableDomain(sender.host),processor=paymentProcessors.includes(senderDomain);
 const title=String(row.title||''),body=String(row.body||''),text=`${title}\n${body}`;
 let merchant=cleanMerchant(sender.name);
 if(processor||!merchant){const subject=/(?:receipt|invoice|payment|subscription|order)\s+(?:from|for|to|with)\s+([^#[\]()（）,:：|\n-]{2,40})/i.exec(title);if(subject)merchant=cleanMerchant(subject[1]);}
 if(!merchant&&senderDomain&&!processor)merchant=capitalize(senderDomain.split('.')[0]);
 const amounts=findAmounts(text),amount=amounts[0]||null,dates=findDates(text),domains=findDomains(text,new Set(senderDomain?[senderDomain]:[]));
 const head=`${title}\n${body.slice(0,2000)}`;
 return {
  id:row.id,kind:row.kind||'',title,merchant,senderDomain,
  merchantKey:senderDomain?(processor?`${senderDomain}:${merchant.toLowerCase()}`:senderDomain):null,
  day:dayFromDateString(payload.date)??dayFromDateString(row.importedAt),
  amount,cycle:amount?.cycle||textCycle(head),dates,domains,type:guessAssetType(head,domains),
  ai:payload.ai&&typeof payload.ai.text==='string'?{provider:String(payload.ai.provider||''),model:String(payload.ai.model||''),at:String(payload.ai.at||''),items:parseAiItems(payload.ai.text,types)}:null
 };
}

function inferCycle(days){
 const unique=[...new Set(days.filter(day=>day!=null))].sort((left,right)=>left-right),charges=[];
 for(const day of unique)if(!charges.length||day-charges.at(-1)>5)charges.push(day);
 if(charges.length<2)return null;
 const gaps=charges.slice(1).map((day,index)=>day-charges[index]).sort((left,right)=>left-right),median=gaps[Math.floor(gaps.length/2)];
 return median>=26&&median<=35?'monthly':median>=350&&median<=380?'yearly':null;
}

function formatCost(amount,cycle){
 if(!amount)return '';
 return `${currencyDisplay[amount.currency]??(amount.currency?amount.currency+' ':'')}${amount.value}${billingCycles[cycle]?` / ${billingCycles[cycle].suffix}`:''}`;
}

// The asset's own name counts most; a merchant alone (e.g. "Apple") must not pull in a sibling product.
function matchAsset(assets,facts){
 const normalize=value=>String(value||'').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g,'');
 const merchant=normalize(facts.merchant),name=normalize(facts.name),byMerchant=!name||name===merchant;
 const similar=(left,right)=>left.length>=3&&right.length>=3&&(left.includes(right)||right.includes(left));
 let best=null,bestScore=0;
 for(const asset of assets){
  const assetName=normalize(asset.name),provider=normalize(asset.provider);
  let score=0;
  if(facts.domains.includes(String(asset.name).toLowerCase()))score+=5;
  if(similar(assetName,name))score+=4;
  else if(byMerchant&&similar(assetName,merchant))score+=3;
  if(similar(provider,merchant))score+=2;
  try{if(facts.senderDomain&&registrableDomain(new URL(asset.url).hostname)===facts.senderDomain)score+=2;}catch{}
  if(score>bestScore){best=asset;bestScore=score;}
 }
 return bestScore>=3?best.id:null;
}

function buildCandidates(rows,{assets=[],decisions={},now=new Date(),types=[]}={}){
 const today=localDay(now),groups=new Map();
 for(const row of rows){
  const facts=evidenceFacts(row,types),key=facts.merchantKey||'row:'+row.id;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(facts);
 }
 const candidates=[...groups].map(([key,items])=>{
  items.sort((left,right)=>(right.day??0)-(left.day??0));
  const latest=items[0],amount=items.find(item=>item.amount)?.amount||null;
  const inferredCycle=inferCycle(items.map(item=>item.day)),cycle=items.find(item=>item.cycle)?.cycle||inferredCycle;
  const stated=items.flatMap(item=>item.dates).filter(date=>dateKinds[date.kind]);
  const future=stated.filter(date=>dayNumber(date.value)>=today).sort((left,right)=>dayNumber(left.value)-dayNumber(right.value))[0];
  const past=stated.sort((left,right)=>dayNumber(right.value)-dayNumber(left.value))[0];
  const paidDay=items.flatMap(item=>item.dates).filter(date=>date.kind==='paid').map(date=>dayNumber(date.value)).sort((left,right)=>right-left)[0];
  const chargeDay=latest.kind==='gmail'?latest.day:paidDay??null;
  let date=null;
  if(future)date={value:future.value,kind:future.kind,source:'stated',basis:tr('通知中写明')};
  else if(past&&cycle)date={value:nextOccurrence(past.value,cycle,today),kind:past.kind,source:'inferred',basis:tr('按{cycle}周期从 {date} 推算',{cycle:billingCycles[cycle].label,date:past.value})};
  else if(cycle&&chargeDay!=null)date={value:nextOccurrence(isoDay(chargeDay),cycle,today),kind:'renew',source:'inferred',basis:inferredCycle&&!items.some(item=>item.cycle)?tr('根据 {n} 封收据的间隔推算',{n:items.length}):tr('按{cycle}周期从最近一次付款（{date}）推算',{cycle:billingCycles[cycle].label,date:isoDay(chargeDay)})};
  const domains=[...new Set(items.flatMap(item=>item.domains))],type=items.find(item=>item.type!=='subscription')?.type||'subscription';
  const merchant=items.find(item=>item.merchant)?.merchant||'';
  const facts={merchant,name:type==='domain'&&domains[0]?domains[0]:merchant,domains,senderDomain:latest.senderDomain};
  const pendingIds=items.filter(item=>!decisions[item.id]).map(item=>item.id);
  const base={
   key,ids:items.map(item=>item.id),pendingIds,count:items.length,latest:{id:latest.id,title:latest.title,day:latest.day,kind:latest.kind},
   merchant,name:type==='domain'&&domains[0]?domains[0]:merchant,type,amount,cycle,cost:formatCost(amount,cycle),date,domains,senderDomain:latest.senderDomain,account:'',quote:'',
   match:matchAsset(assets,facts),weak:!amount&&!date&&!(type==='domain'&&domains.length),pending:pendingIds.length>0,ai:null
  };
  const analyzed=items.find(item=>item.ai);
  if(!analyzed)return base;
  const ai={rowId:analyzed.id,provider:analyzed.ai.provider,model:analyzed.ai.model,at:analyzed.ai.at,items:analyzed.ai.items||[],unreadable:!analyzed.ai.items};
  const candidate=ai.unreadable?base:ai.items.length?applyAiItem(base,ai.items[0],{assets,now,fallback:ai.items.length===1}):{...base,weak:true};
  return {...candidate,ai,base};
 });
 const days=candidate=>candidate.date?dayNumber(candidate.date.value)-today:Infinity;
 return candidates.sort((left,right)=>right.pending-left.pending||left.weak-right.weak||days(left)-days(right)||(right.latest.day??0)-(left.latest.day??0));
}

// Replies from a person's own model are untrusted text: parse, then keep only known fields with bounded length.
function parseAiItems(text,types=[]){
 const raw=String(text||'').replace(/```(?:json)?/gi,''),start=raw.indexOf('{'),end=raw.lastIndexOf('}');
 const read=part=>{try{return JSON.parse(part);}catch{return null;}},open=raw.indexOf('['),close=raw.lastIndexOf(']');
 let value=start>=0&&end>start?read(raw.slice(start,end+1)):null;
 if(!Array.isArray(value?.items)){const list=open>=0&&close>open?read(raw.slice(open,close+1)):null;value=Array.isArray(list)?{items:list}:null;}
 if(!value)return null;
 const clean=(input,max)=>{const field=typeof input==='string'||typeof input==='number'?String(input).replace(/\s+/g,' ').trim():'';return /^(?:null|none|n\/a|unknown|未知|无)$/i.test(field)?'':field.slice(0,max);};
 return value.items.slice(0,10).filter(item=>item&&typeof item==='object').map(item=>{
  const amount=clean(item.amount,24).replace(/,/g,'').replace(/^[^\d]+/,''),code=clean(item.currency,8).toUpperCase(),date=clean(item.date,10),paidDate=clean(item.paidDate,10);
  return {
   name:clean(item.name,100),merchant:clean(item.merchant,80),type:types.includes(item.type)?item.type:null,
   amount:/^\d+(?:\.\d{1,2})?$/.test(amount)&&Number(amount)>0?amount:'',currency:code==='RMB'?'CNY':/^[A-Z]{3}$/.test(code)?code:'',
   cycle:billingCycles[item.cycle]?item.cycle:null,date:dayNumber(date)!==null?date:null,dateKind:dateKinds[item.dateKind]?item.dateKind:null,
   paidDate:dayNumber(paidDate)!==null?paidDate:null,account:clean(item.account,100),quote:clean(item.quote,120)
  };
 }).filter(item=>item.name||item.merchant);
}

// Overlay one AI item on the rule-based candidate. With several items, fields are not borrowed from the rules.
function applyAiItem(base,item,{assets=[],now=new Date(),fallback=true}={}){
 const today=localDay(now),cycle=item.cycle||(fallback?base.cycle:null);
 const amount=item.amount?{currency:item.currency||(fallback?base.amount?.currency||'':''),value:item.amount}:fallback?base.amount:null;
 let date=fallback?base.date:null;
 if(item.date){const value=cycle&&dayNumber(item.date)<today?nextOccurrence(item.date,cycle,today):item.date;date={value,kind:item.dateKind||'expire',source:'ai',basis:value===item.date?tr('AI 从原文识别'):tr('AI 识别为 {date}，按{cycle}顺延',{date:item.date,cycle:billingCycles[cycle].label})};}
 else if(item.paidDate&&cycle)date={value:nextOccurrence(item.paidDate,cycle,today),kind:'renew',source:'ai',basis:tr('AI 识别付款日 {date}，按{cycle}推算',{date:item.paidDate,cycle:billingCycles[cycle].label})};
 const merchant=item.merchant||base.merchant,name=item.name||(fallback?base.name:merchant),type=item.type||base.type;
 const domains=type==='domain'&&name?[name.toLowerCase(),...base.domains]:base.domains;
 return {...base,merchant,name,type,amount,cycle,cost:formatCost(amount,cycle),date,account:item.account,quote:item.quote,
  match:matchAsset(assets,{merchant,name,domains,senderDomain:base.senderDomain})||(fallback&&!item.name?base.match:null),weak:false};
}

// Cross-border accounts: region code, Chinese name and calling code.
const regionList=[['CN','中国大陆','86'],['HK','中国香港','852'],['MO','中国澳门','853'],['TW','中国台湾','886'],['US','美国','1'],['GB','英国','44'],['JP','日本','81'],['KR','韩国','82'],['SG','新加坡','65'],['MY','马来西亚','60'],['TH','泰国','66'],['VN','越南','84'],['PH','菲律宾','63'],['ID','印度尼西亚','62'],['IN','印度','91'],['AU','澳大利亚','61'],['NZ','新西兰','64'],['CA','加拿大','1'],['MX','墨西哥','52'],['BR','巴西','55'],['AR','阿根廷','54'],['DE','德国','49'],['FR','法国','33'],['FI','芬兰','358'],['NL','荷兰','31'],['IE','爱尔兰','353'],['ES','西班牙','34'],['IT','意大利','39'],['CH','瑞士','41'],['SE','瑞典','46'],['PL','波兰','48'],['UA','乌克兰','380'],['RU','俄罗斯','7'],['KZ','哈萨克斯坦','7'],['TR','土耳其','90'],['AE','阿联酋','971'],['SA','沙特阿拉伯','966'],['IL','以色列','972'],['PK','巴基斯坦','92'],['NG','尼日利亚','234'],['ZA','南非','27'],['EG','埃及','20']];
// regionList keeps the Chinese names the form matches; regionName is the name people read.
function regionName(code){const name=regionList.find(([id])=>id===code)?.[1];return name?tr(name):'';}
function regionFlag(code){return /^[A-Z]{2}$/.test(code||'')?String.fromCodePoint(...[...code].map(letter=>0x1F1A5+letter.charCodeAt(0))):'';}

// Phone numbers are stored in full and shown masked. A leading + or 00 marks an international number; the longest known calling code wins.
function phoneParts(value){
 const text=String(value||'').trim(),digits=text.replace(/\D/g,'');
 if(!digits)return null;
 const intl=/^(?:\+|00)/.test(text),body=text.startsWith('00')?digits.slice(2):digits;
 const code=intl?[...new Set(regionList.map(region=>region[2]))].sort((left,right)=>right.length-left.length).find(prefix=>body.startsWith(prefix))||'':'';
 return {code,local:code?body.slice(code.length):body,intl};
}
function regionFromPhone(value){const code=phoneParts(value)?.code;return code?regionList.find(region=>region[2]===code)[0]:'';}
function maskPhone(value){const parts=phoneParts(value);if(!parts)return '';if(parts.local.length<4)return String(value).trim();return `${parts.code?`+${parts.code} `:parts.intl?'+':''}••• ${parts.local.slice(-4)}`;}
// Privacy mode: a name keeps its first character (and a domain its suffix) so rows stay tellable apart without showing what they are.
function maskName(value){
 const text=String(value||'').trim();if(!text)return '';
 const chars=[...text],dot=text.lastIndexOf('.'),suffix=dot>0&&/^\.[a-z]{2,12}$/i.test(text.slice(dot))?text.slice(dot):'';
 const body=[...(suffix?text.slice(0,dot):text)];
 return body.length<=1?`•${suffix}`:`${body[0]}${'•'.repeat(Math.min(6,body.length-1))}${suffix}`;
}
// An address keeps the start of its user part; with domain, its domain is masked as a name too (the handover list).
function maskEmail(value,{domain=false}={}){const text=String(value||'').trim(),at=text.lastIndexOf('@');if(at<1)return text;const user=text.slice(0,at);return `${user.slice(0,user.length>2?2:1)}•••@${domain?maskName(text.slice(at+1)):text.slice(at+1)}`;}
// One mask for every way a record leaves the board: privacy mode (screen), presentation mode (present), the handover list, the
// calendar file and what external tools read (agent). A set names the fields it masks, and `mail` masks every e-mail address in
// any text of the record; the calendar set drops what it names, so only the category and the days are written. maskValue is
// the rule for one field; a masked value always holds MASK_MARK, which is how a write of a masked value is told apart (hasMask).
const MASK_MARK='•';
const MASK_SETS={
 screen:{mask:['name','account','host','ips','serial']},
 present:{mask:['ips']},
 handover:{mask:['name','account','host','sshUser','ips','phone','notes','url','mail','serial'],domain:true},
 agent:{mask:['ips','host','sshUser','phone','mail','serial']},
 calendar:{drop:['name','provider','account','project','cost','notes','url','purpose','reason']}
};
const MAIL_PATTERN=/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
function maskMail(text,{domain=false}={}){return String(text).replace(MAIL_PATTERN,found=>maskEmail(found,{domain}));}
function maskValue(key,value,{domain=false}={}){
 if(Array.isArray(value))return value.map(item=>maskValue(key,item,{domain}));
 const text=String(value??'').trim();if(!text)return value;
 if(key==='ips')return maskIp(text)||`${MASK_MARK.repeat(3)}`;
 if(key==='host')return normalizeIp(text)?maskIp(text):maskName(text);
 if(key==='account')return text.includes('@')?maskEmail(text,{domain}):maskName(text);
 if(key==='phone')return maskPhone(text)||MASK_MARK.repeat(3);
 if(key==='notes')return MASK_MARK.repeat(6);
 if(key==='url'){try{const url=new URL(text);return `${url.protocol}//${maskName(url.hostname)}${url.pathname.length>1||url.search?'/…':''}`;}catch{return maskName(text);}}
 return maskName(text);
}
// A masked copy of one record under a set (a MASK_SETS name or {mask, drop, domain}); the record itself is left as it is.
function maskAsset(asset,set){
 const rule=typeof set==='string'?MASK_SETS[set]:set;if(!asset||!rule)return asset;
 const out={...asset},opts={domain:!!rule.domain},mask=rule.mask||[];
 for(const key of rule.drop||[])if(key in out)out[key]='';
 for(const key of mask)if(key!=='mail'&&out[key]!=null&&out[key]!=='')out[key]=maskValue(key,out[key],opts);
 // The keep-alive address names the app's host: masked wherever hosts are, dropped where links are.
 if(out.keepAlive?.url&&(mask.includes('host')||mask.includes('url')))out.keepAlive={...out.keepAlive,url:maskValue('url',out.keepAlive.url)};
 if(out.keepAlive&&(rule.drop||[]).includes('url'))delete out.keepAlive;
 if(mask.includes('mail'))for(const [key,value] of Object.entries(out))if(key!=='id'&&typeof value==='string'&&value.includes('@')&&!/^data:/.test(value))out[key]=maskMail(value,opts);
 return out;
}
// Whether a value (text, or a list or object of them) holds the mask mark.
function hasMask(value){return typeof value==='string'?value.includes(MASK_MARK):Array.isArray(value)?value.some(hasMask):!!value&&typeof value==='object'&&Object.values(value).some(hasMask);}

// Card expiry is written MM/YY or MM/YYYY and stored as the last day of that month.
function cardExpiry(value){const match=/^\s*(0?[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})\s*$/.exec(String(value||''));if(!match)return null;const year=match[2].length===2?2000+Number(match[2]):Number(match[2]);return isoDay(Date.UTC(year,Number(match[1]),0)/DAY_MS);}
function expiryText(date){const match=/^(\d{4})-(\d{2})-\d{2}$/.exec(date||'');return match?`${match[2]}/${match[1].slice(2)}`:'';}

// Full card numbers are never stored: a 13–19 digit run starting 2–6 that passes the Luhn check is treated as one.
function looksLikeCardNumber(text){
 for(const match of String(text||'').matchAll(/(?:\d[ -]?){12,18}\d/g)){
  const digits=match[0].replace(/\D/g,'');
  if(digits.length<13||digits.length>19||!/^[2-6]/.test(digits))continue;
  let sum=0;
  for(let i=0;i<digits.length;i++){let digit=Number(digits[digits.length-1-i]);if(i%2){digit*=2;if(digit>9)digit-=9;}sum+=digit;}
  if(sum%10===0)return true;
 }
 return false;
}

// Links between records (an account, the card that pays for it, the number that verifies it) are symmetric.
function linkAssets(assets,leftId,rightId){
 const left=assets.find(asset=>asset.id===leftId),right=assets.find(asset=>asset.id===rightId);
 if(!left||!right||left===right)return false;
 let changed=false;
 for(const [from,to] of [[left,right],[right,left]]){const links=Array.isArray(from.links)?from.links:[];if(!links.includes(to.id)){from.links=[...links,to.id];changed=true;}}
 if(changed){touchAsset(left);touchAsset(right);}
 return changed;
}
function dropLinkMeta(asset,id){if(asset?.linkMeta&&id in asset.linkMeta){delete asset.linkMeta[id];if(!Object.keys(asset.linkMeta).length)delete asset.linkMeta;}}
function unlinkAssets(assets,leftId,rightId){
 let changed=false;
 for(const [from,to] of [[leftId,rightId],[rightId,leftId]]){const asset=assets.find(item=>item.id===from);if(Array.isArray(asset?.links)&&asset.links.includes(to)){asset.links=asset.links.filter(id=>id!==to);changed=true;}dropLinkMeta(asset,to);}
 if(changed)for(const id of [leftId,rightId])touchAsset(assets.find(item=>item.id===id));
 return changed;
}
function linkedAssets(assets,asset){const ids=new Set(Array.isArray(asset?.links)?asset.links:[]);return assets.filter(item=>item.id!==asset?.id&&(ids.has(item.id)||Array.isArray(item.links)&&item.links.includes(asset?.id)));}
function removeLinksTo(assets,id){for(const asset of assets){if(Array.isArray(asset.links)&&asset.links.includes(id)){asset.links=asset.links.filter(item=>item!==id);touchAsset(asset);}dropLinkMeta(asset,id);}}

// Server-centred relations (v13 B). The server is the hub: things are mounted on it (domain, repository, database, licence) and it belongs to
// an account (a subscription). Direction is never stored; it follows from the pair of types, so `links` stays one symmetric array.
const MOUNT_TYPES=['domain','repository','database','license'];
// 'mount' = child on a server, 'own' = server under an account, null = not a server relation.
function relationKind(left,right){
 if(!left||!right)return null;
 const pair=left.type==='server'?right:right.type==='server'?left:null;
 if(!pair)return null;
 return MOUNT_TYPES.includes(pair.type)?'mount':pair.type==='subscription'?'own':null;
}
// Pairs that may be linked. Anything touching a server must be a legal server relation or the card that pays for it; same-type pairs of
// server, domain and repository make no sense.
function linkAllowed(left,right){
 if(!left||!right||left.id===right.id)return false;
 if(left.type==='server'||right.type==='server')return !!relationKind(left,right)||left.type==='bankcard'||right.type==='bankcard';
 return !(left.type===right.type&&['domain','repository'].includes(left.type));
}
// The server chain around an asset: servers it sits on, things mounted on it, accounts above or below it.
function serverChain(assets,asset){
 const linked=linkedAssets(assets,asset),servers=[],mounts=[],accounts=[],owned=[];
 for(const item of linked){
  const kind=relationKind(asset,item);if(!kind)continue;
  if(asset.type==='server')(kind==='mount'?mounts:accounts).push(item);
  else if(item.type==='server')(asset.type==='subscription'?owned:servers).push(item);
 }
 return {servers,mounts,accounts,owned};
}
function serverChainCount(assets,asset){const chain=serverChain(assets,asset);return chain.servers.length+chain.mounts.length+chain.accounts.length+chain.owned.length;}
// Link with the rules applied: illegal pairs are refused, a server keeps at most one account (the newer one replaces the older).
function linkRelation(assets,leftId,rightId){
 const left=assets.find(a=>a.id===leftId),right=assets.find(a=>a.id===rightId);
 if(!linkAllowed(left,right))return {ok:false,replaced:[]};
 const replaced=[];
 if(relationKind(left,right)==='own'){
  const server=left.type==='server'?left:right,account=server===left?right:left;
  for(const other of linkedAssets(assets,server))if(other.type==='subscription'&&other.id!==account.id&&relationKind(server,other)==='own'){unlinkAssets(assets,server.id,other.id);replaced.push(other.id);}
 }
 const changed=linkAssets(assets,leftId,rightId);
 return {ok:changed,replaced};
}
// Per-link marks live on the child, keyed by server id: role 'b' = standby, proxied = origin reached through a proxy.
function linkMetaOf(child,serverId){const meta=child?.linkMeta?.[serverId];return {standby:meta?.role==='b',proxied:!!meta?.proxied};}
function setLinkMeta(assets,childId,serverId,{standby,proxied}={}){
 const child=assets.find(a=>a.id===childId),server=assets.find(a=>a.id===serverId);
 if(!child||!server||server.type!=='server'||!MOUNT_TYPES.includes(child.type)||!Array.isArray(child.links)||!child.links.includes(serverId))return false;
 const meta={...(child.linkMeta?.[serverId]||{})};
 if(standby!==undefined){if(standby)meta.role='b';else delete meta.role;}
 if(proxied!==undefined&&child.type==='domain'){if(proxied)meta.proxied=true;else delete meta.proxied;}
 child.linkMeta={...(child.linkMeta||{})};
 if(Object.keys(meta).length)child.linkMeta[serverId]=meta;else delete child.linkMeta[serverId];
 if(!Object.keys(child.linkMeta).length)delete child.linkMeta;
 touchAsset(child);return true;
}
// Colour a mounted card's marker takes from its servers: the worst visible primary server, standbys only when nothing else is left. Colour only, never order.
function serverTone(assets,child,now=new Date()){
 const servers=serverChain(assets,child).servers.filter(server=>!server.hiddenAt);
 if(!servers.length)return '';
 const primary=servers.filter(server=>!linkMetaOf(child,server.id).standby),pool=primary.length?primary:servers;
 const levels=pool.map(server=>assetDateStatus(server,now).level);
 return levels.includes('overdue')?'red':levels.includes('soon')?'amber':'';
}
// Cards that stay at full strength while one card is hovered or focused: its chain, one step further for a child (its servers' accounts) and an account (its servers' mounts).
function peekSet(assets,asset){
 const ids=new Set(),chain=serverChain(assets,asset);
 if(!(chain.servers.length+chain.mounts.length+chain.accounts.length+chain.owned.length))return ids;
 for(const item of [...chain.servers,...chain.mounts,...chain.accounts,...chain.owned])ids.add(item.id);
 for(const server of [...chain.servers,...chain.owned]){const inner=serverChain(assets,server);for(const item of asset.type==='subscription'?inner.mounts:inner.accounts)ids.add(item.id);}
 ids.delete(asset.id);return ids;
}

// What a link means (v19). Like the server relations it follows from the pair of types, so nothing new is stored and older links
// gain their meaning too. Each kind has a word for each side: the card 支付 the subscription, the subscription has a 付款卡.
// [kind, hub types, other types, word on the hub, word on the other side]; pairs not listed are plain 相关.
const LINK_KINDS=[
 ['pay',['bankcard'],['subscription','ai','domain','server','database','storage','deployment','license','appleid','google'],tr('支付'),tr('付款卡')],
 ['login',['appleid','google'],['subscription','ai','domain','database','storage','deployment','license','repository'],tr('用于登录'),tr('登录账号')],
 ['verify',['phone'],['appleid','google','bankcard','subscription','ai'],tr('接收验证码'),tr('验证手机号')],
 ['deploy',['repository'],['deployment'],tr('部署到'),tr('代码来自')],
 ['point',['domain'],['deployment','storage'],tr('指向'),tr('绑定域名')],
 ['use',['deployment'],['database','storage'],tr('使用'),tr('被使用')]
];
const LINK_KIND_ORDER=['own','mount','pay','login','verify','deploy','point','use','related'];
// The link from `asset` to `other` as seen from `asset`: {kind, label}.
function linkKind(asset,other){
 const server=relationKind(asset,other);
 if(cardPaysPhone(asset,other))return {kind:'pay',label:asset.type==='bankcard'?tr('支付'):tr('付款卡')};
 if(server==='mount')return {kind:'mount',label:asset.type==='server'?tr('托管'):tr('所在服务器')};
 if(server==='own')return {kind:'own',label:asset.type==='server'?tr('所属账号'):tr('名下服务器')};
 for(const [kind,hubs,others,hubLabel,otherLabel] of LINK_KINDS){
  if(hubs.includes(asset?.type)&&others.includes(other?.type))return {kind,label:hubLabel};
  if(hubs.includes(other?.type)&&others.includes(asset?.type))return {kind,label:otherLabel};
 }
 return {kind:'related',label:tr('相关')};
}
// A card can fail before its expiry date: stopped or reported lost, refused by merchants, or a virtual card whose issuer has shut down
// (research #1, C3). Any of these counts as overdue for what the card pays for.
const CARD_STATUSES={frozen:tr('已停用或挂失'),declined:tr('扣款被拒'),closed:tr('发卡方停业')};
function cardTrouble(card){const label=card?.type==='bankcard'&&CARD_STATUSES[card.cardStatus];return label?{level:'overdue',label}:null;}
// A number can go before its keep date as well: cut off by the carrier (giffgaff disconnects numbers used abroad for long, research
// M6) or ported out to another carrier. Either counts as overdue for what it verifies, like a card's status.
// 组合视图 (state.views): named sets of categories shown together in the sidebar, e.g. 机器 = 服务器 + 设备. Only how the board is
// shown: no record changes, nothing for AI tools. Kept in the board, so backups carry them; cleaned on every read.
const MIX_LIMIT=20,MIX_PRESETS=[{key:'machines',name:tr('机器'),types:['server','device']},{key:'accounts',name:tr('账号'),types:['appleid','google','phone','bankcard']},{key:'online',name:tr('线上服务'),types:['domain','deployment','database','storage']}];
function cleanMixes(list,known){
 const seen=new Set(),out=[];
 for(const v of Array.isArray(list)?list:[]){
  if(!v||typeof v!=='object'||typeof v.id!=='string'||!/^[a-z0-9-]{1,40}$/.test(v.id)||seen.has(v.id))continue;
  const name=String(v.name||'').trim().slice(0,40),types=[...new Set((Array.isArray(v.types)?v.types:[]).filter(t=>known.includes(t)))];
  if(!name||!types.length)continue;seen.add(v.id);out.push({id:v.id,name,types});
  if(out.length>=MIX_LIMIT)break;
 }
 return out;
}
const PHONE_STATUSES={suspended:tr('被运营商停用'),ported:tr('已转出')};
// What a device is (deviceKind). This Mac and paired Macs are Macs without saying so; the rest is what the person or 从 Tailscale 添加 chose.
const DEVICE_KINDS={mac:'Mac',iphone:'iPhone',ipad:'iPad',watch:'Apple Watch',phone:tr('手机'),computer:tr('电脑'),router:tr('路由器'),other:tr('其他')};
function deviceKindOf(a){if(a?.type!=='device')return '';if(DEVICE_KINDS[a.deviceKind])return a.deviceKind;return a.source==='local'||a.source==='peer'?'mac':'';}
function phoneTrouble(phone){const label=phone?.type==='phone'&&PHONE_STATUSES[phone.phoneStatus];return label?{level:'overdue',label}:null;}
// Carriers known to cut numbers off by their own rules; the note goes on a number that is some account's only one.
const CARRIER_NOTES=[{match:/giffgaff/i,text:tr('giffgaff 会停掉长期在境外使用的号码，建议给这些账号加第二个号码')}];
function carrierNote(phone){return phone?.type==='phone'?CARRIER_NOTES.find(n=>n.match.test(`${phone.provider||''} ${phone.name||''}`))?.text||'':'';}
// A card can pay a number's monthly fee as well as get codes on it (research C10). The pair stays one link; the phone keeps
// linkMeta[cardId].pays, and while it is set the link means 支付 / 付款卡, so the card's trouble reaches the number and, when it is
// an account's only number, that account.
function cardPaysPhone(asset,other){const [card,phone]=asset?.type==='bankcard'?[asset,other]:[other,asset];return card?.type==='bankcard'&&phone?.type==='phone'&&!!phone.linkMeta?.[card.id]?.pays;}
function setCardPays(assets,phoneId,cardId,on){
 const phone=assets.find(a=>a.id===phoneId),card=assets.find(a=>a.id===cardId);
 if(phone?.type!=='phone'||card?.type!=='bankcard'||!Array.isArray(phone.links)||!phone.links.includes(cardId))return false;
 const meta={...(phone.linkMeta?.[cardId]||{})};if(on)meta.pays=true;else delete meta.pays;
 phone.linkMeta={...(phone.linkMeta||{})};
 if(Object.keys(meta).length)phone.linkMeta[cardId]=meta;else delete phone.linkMeta[cardId];
 if(!Object.keys(phone.linkMeta).length)delete phone.linkMeta;
 touchAsset(phone);return true;
}
// A number marked stopped while accounts still take their codes on it: carriers recycle numbers to new owners, so it is as bad as a
// lapsed one until those accounts move to another number (research M4). A source's trouble beyond its date: the card's or this.
function sourceTrouble(source){return cardTrouble(source)||phoneTrouble(source)||(source?.type==='phone'&&source.stopped?{level:'overdue',label:tr('已停用')}:null);}
// Where payment or verification is at risk: a card with trouble (`cardTrouble`) or that has expired or soon will, a number whose keep
// date is near or past. A server also hears about the card of the account it belongs to. Hidden sources are left out; the worst comes first.
function linkRisks(assets,asset,now=new Date()){
 const risks=[],seen=new Set();
 const add=(source,kind,via=null)=>{
  if(!source||source.hiddenAt||seen.has(source.id))return;
  const status=sourceTrouble(source)||assetDateStatus(source,now);if(!['soon','overdue'].includes(status.level))return;
  seen.add(source.id);risks.push({source,kind,via,level:status.level,label:status.label});
 };
 for(const other of linkedAssets(assets,asset)){
  const {kind}=linkKind(asset,other);
  if(kind==='pay'&&other.type==='bankcard')add(other,'pay');
  if(kind==='verify'&&other.type==='phone'){
   add(other,'verify');
   // The card that pays the only number of an account: when the fee fails the number goes, and the account with it (C10).
   if(IMPACT_WORDS[asset.type]?.kind==='login'&&verifyNumbers(assets,asset).length===1)for(const card of linkedAssets(assets,other))if(cardPaysPhone(card,other))add(card,'pay',other);
  }
  if(kind==='own'&&asset.type==='server')for(const card of linkedAssets(assets,other))if(card.type==='bankcard')add(card,'pay',other);
  // What signs in with an Apple ID or Google account hears about that account's card, and about its number when it is the only one
  // (research gap 8, I4): a locked account takes everything that logs in with it.
  if(kind==='login'&&IMPACT_WORDS[other.type]?.kind==='login'&&!other.hiddenAt){
   const numbers=verifyNumbers(assets,other);
   for(const x of linkedAssets(assets,other)){if(x.type==='bankcard'&&linkKind(other,x).kind==='pay')add(x,'pay',other);if(x.type==='phone'&&numbers.length===1&&numbers[0].id===x.id)add(x,'verify',other);}
  }
 }
 return risks.sort((left,right)=>(left.level==='overdue'?0:1)-(right.level==='overdue'?0:1));
}
// What a card pays for (servers through the accounts it pays included), what a number verifies or what signs in with an Apple ID or
// Google account: visible records only. IMPACT_WORDS names that hold for the row (支付 N 项) and the risk lines.
const IMPACT_WORDS={bankcard:{kind:'pay',verb:tr('支付'),role:tr('付款卡')},phone:{kind:'verify',verb:tr('验证'),role:tr('验证手机号')},appleid:{kind:'login',verb:tr('登录'),role:tr('登录账号')},google:{kind:'login',verb:tr('登录'),role:tr('登录账号')}};
function linkImpact(assets,source){
 if(!source||!IMPACT_WORDS[source.type])return [];
 const want=IMPACT_WORDS[source.type].kind,out=new Map();
 for(const other of linkedAssets(assets,source)){
  if(other.hiddenAt||linkKind(source,other).kind!==want)continue;
  out.set(other.id,other);
  if(want==='pay'&&other.type==='subscription')for(const server of linkedAssets(assets,other))if(server.type==='server'&&!server.hiddenAt&&relationKind(other,server)==='own')out.set(server.id,server);
 }
 return [...out.values()];
}
// The numbers that verify a record (visible ones only, so a hidden backup does not count). For a number: the records it is the only
// number for, those that have another one, and what signs in through the former. A lost number locks those accounts and everything
// that logs in with them (research M2, G3).
function verifyNumbers(assets,asset){return linkedAssets(assets,asset).filter(x=>!x.hiddenAt&&x.type==='phone'&&linkKind(asset,x).kind==='verify');}
// What a lost number takes with it, for its reminders: "Google 主号、美区主号只靠它收验证码，连同经它们登录的 3 项" (M2).
function phoneStake(assets,asset){
 if(asset?.type!=='phone')return '';
 const reach=phoneReach(assets,asset);if(!reach.only.length)return '';
 const list=reach.only.slice(0,2).map(x=>String(x.name).slice(0,40)).join(tr('、')),names=reach.only.length>2?tr('{names} 等 {n} 个账号',{names:list,n:reach.only.length}):list;
 return reach.via.length?tr('{names}只靠它收验证码，连同经它们登录的 {n} 项',{names,n:reach.via.length}):tr('{names}只靠它收验证码',{names});
}
function phoneReach(assets,phone){
 const only=[],backed=[],via=new Map();
 for(const account of linkImpact(assets,phone))(verifyNumbers(assets,account).length>1?backed:only).push(account);
 for(const account of only)for(const x of linkedAssets(assets,account))if(!x.hiddenAt&&linkKind(account,x).kind==='login'&&!only.includes(x))via.set(x.id,x);
 return {only,backed,via:[...via.values()]};
}

// What a person needs on the day something goes wrong, beyond dates and money (research round 4, individual developers first):
// how an account is got back into, where a server's data is backed up, and how much losing a record would matter. Only kinds and
// places are kept, never the secrets: a field that looks like a code, a recovery code or a key is refused (`looksLikeSecret`).
const MFA_KINDS={totp:tr('验证器 App'),passkey:tr('通行密钥'),key:tr('硬件密钥'),sms:tr('短信'),email:tr('邮件'),none:tr('没开')};
const RECOVERY_TYPES=['appleid','google','subscription','ai','domain'];
// Apple's 遗产联系人 and Google's 闲置账号管理器 (research Y6, Z15): whether someone can get at the account if its owner cannot.
const LEGACY_WORDS={appleid:tr('遗产联系人'),google:tr('闲置账号管理器')},LEGACY_STATES={set:tr('已设置'),none:tr('没设置')};
const RECOVERY_FIELDS=[['mfaWhere',tr('验证器在哪'),tr('例如 iPhone 上的 1Password')],['recoveryCodes',tr('恢复码放在哪'),tr('例如 打印件 · 书桌抽屉')],['vault',tr('密码存在哪'),tr('例如 Bitwarden · 个人')]];
const BACKUP_KINDS={elsewhere:tr('另一家或本地'),platform:tr('同平台另一服务'),snapshot:tr('只有同平台快照'),none:tr('没有备份')};
const BACKUP_TYPES=['server','database','storage','repository'];
const IMPORTANCE={critical:tr('关键'),normal:tr('一般'),disposable:tr('可丢')};
// The handover lists the key records of a kind first and the disposable ones last; the rest keep their order (sort is stable).
const IMPORTANCE_RANK=asset=>({critical:0,disposable:2}[asset?.importance]??1);
function looksLikeSecret(text){
 const v=String(text||'');
 return /(^|[^\d])\d{6,8}([^\d]|$)/.test(v)||/\b[a-z0-9]{4,5}-[a-z0-9]{4,5}\b/i.test(v)&&/\d/.test(v)||/\b[A-Z2-7]{16,}\b/.test(v)||/[A-Za-z0-9+\/_=-]{20,}/.test(v)&&/\d/.test(v)&&/[A-Za-z]/.test(v)||/-----BEGIN|\b(ghp|gho|github_pat|sk|AKIA)[_-]?[A-Za-z0-9]{8,}/.test(v);
}
// One line for the detail and the handover: 验证器 App · iPhone 上的 1Password；恢复码：打印件；密码：Bitwarden.
function recoveryText(asset){
 if(!RECOVERY_TYPES.includes(asset?.type))return '';
 const mfa=MFA_KINDS[asset.mfa]?tr('两步验证：{kind}',{kind:MFA_KINDS[asset.mfa]})+(asset.mfaWhere?` · ${asset.mfaWhere}`:''):asset.mfaWhere?tr('验证器：{where}',{where:asset.mfaWhere}):'';
 const legacy=LEGACY_WORDS[asset.type]&&LEGACY_STATES[asset.legacy]?tr('{what}：{state}',{what:LEGACY_WORDS[asset.type],state:LEGACY_STATES[asset.legacy]}):'';
 return [mfa,asset.recoveryCodes?tr('恢复码：{where}',{where:asset.recoveryCodes}):'',asset.vault?tr('密码：{where}',{where:asset.vault}):'',legacy].filter(Boolean).join(tr('；'));
}
// What is missing for getting back in (research Y1, Y3, Y14): an app or a key with nowhere written for the recovery codes, or codes by
// text message only. A hint for the detail, never a reminder.
function recoveryGap(asset){
 if(!RECOVERY_TYPES.includes(asset?.type))return '';
 if(['totp','passkey','key'].includes(asset.mfa)&&!asset.recoveryCodes)return tr('恢复码没记放在哪：验证器所在的设备丢了，多数平台只认恢复码');
 if(asset.mfa==='sms')return tr('只用短信验证：换号或被人补办 SIM 卡后就进不去，能换成验证器 App 就换');
 return '';
}
// Backups (research Z1–Z6): where they are and when a restore was last tried. A snapshot on the same platform goes with the instance.
function backupText(asset){
 if(!BACKUP_TYPES.includes(asset?.type)||!BACKUP_KINDS[asset.backup]&&!asset.backupNote&&!asset.restoreTestedOn)return '';
 const tried=dayNumber(asset.restoreTestedOn)!==null?tr('{date} 试过恢复',{date:asset.restoreTestedOn}):asset.backup&&asset.backup!=='none'?tr('没试过恢复'):'';
 return [BACKUP_KINDS[asset.backup],asset.backupNote,tried].filter(Boolean).join(' · ');
}
// The host part of an e-mail address in an account field, lower case; '' when there is none.
function mailHost(text){const m=/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/.exec(String(text||''));return m?m[1].toLowerCase():'';}
function onDomain(host,domain){const name=String(domain?.name||'').trim().toLowerCase().replace(/\.$/,'');return !!host&&!!name&&(host===name||host.endsWith('.'+name));}
// Accounts whose login address is on a domain in the list (research Y8, Y9): when the domain lapses its mail stops, and so do the
// password resets of everything signed up with it. Read from the account field only, nothing is fetched. The domain's own record
// counts separately: its registrar account on its own mail can no longer be got back into once it lapses (`selfRecovery`).
function mailDependents(assets,domain){
 if(domain?.type!=='domain')return [];
 return (assets||[]).filter(x=>x.id!==domain.id&&!x.hiddenAt&&onDomain(mailHost(x.account),domain));
}
function selfRecovery(domain){return domain?.type==='domain'&&onDomain(mailHost(domain.account),domain);}
// For a domain's reminders: "3 个账号的登录邮箱在这个域名上".
function mailStake(assets,asset){
 const n=mailDependents(assets,asset).length+(selfRecovery(asset)?1:0);
 return n?tr('{n} 个账号的登录邮箱在这个域名上',{n}):'';
}

// Icon sources (DESIGN-PRINCIPLES §9 rule 16). Every host here is a vendor's public homepage, checked by hand on 2026-10-09;
// `tried` notes hosts that did not give a usable icon. A person's own names (domains, repositories, servers) never become a host.
const iconVendors=[
 // Registrars and DNS
 {host:'cloudflare.com',label:'Cloudflare',match:/cloudflare|\bR2\b/i},
 {host:'namecheap.com',label:'Namecheap',match:/namecheap/i},
 {host:'godaddy.com',label:'GoDaddy',match:/godaddy/i},
 {host:'porkbun.com',label:'Porkbun',match:/porkbun/i},
 {host:'gandi.net',label:'Gandi',match:/gandi/i},
 {host:'dynadot.com',label:'Dynadot',match:/dynadot/i},
 {host:'squarespace.com',label:'Squarespace',match:/squarespace|google\s*domains/i},
 {host:'dnspod.cn',label:'DNSPod',match:/dnspod/i},
 {host:'west.cn',label:tr('西部数码'),match:/西部数码|west\.cn/i},
 {host:'xinnet.com',label:tr('新网'),match:/新网|xinnet/i},
 {host:'namesilo.com',label:'NameSilo',match:/namesilo/i},
 {host:'spaceship.com',label:'Spaceship',match:/spaceship/i},
 // Clouds and hosting
 {host:'aliyun.com',label:tr('阿里云'),match:/阿里云|万网|aliyun|alibaba\s*cloud|alibabacloud/i,tried:['alibabacloud.com: 只有 32px favicon，且部分网络下握手失败']},
 {host:'cloud.tencent.com',label:tr('腾讯云'),match:/腾讯云|tencent\s*cloud|tencentcloud|qcloud/i,tried:['tencentcloud.com: 每个路径都返回脚本渲染的页面，没有图标']},
 {host:'huaweicloud.com',label:tr('华为云'),match:/华为云|huawei\s*cloud|huaweicloud/i},
 {host:'cloud.baidu.com',label:tr('百度智能云'),match:/百度智能云|百度云|baidu\s*cloud/i},
 {host:'aws.amazon.com',label:'AWS',match:/\baws\b|amazon\s*web\s*services|lightsail|\bec2\b|亚马逊云/i},
 {host:'cloud.google.com',label:'Google Cloud',match:/google\s*cloud|\bgcp\b|firebase/i},
 {host:'azure.microsoft.com',label:'Azure',match:/azure/i},
 {host:'digitalocean.com',label:'DigitalOcean',match:/digital\s*ocean|droplet/i},
 {host:'vultr.com',label:'Vultr',match:/vultr/i},
 {host:'linode.com',label:'Linode',match:/linode|akamai/i,tried:['akamai.com: 首页对自动请求返回 403']},
 {host:'hetzner.com',label:'Hetzner',match:/hetzner/i},
 {host:'ovhcloud.com',label:'OVHcloud',match:/\bovh/i},
 {host:'scaleway.com',label:'Scaleway',match:/scaleway/i},
 {host:'fly.io',label:'Fly.io',match:/fly\.io/i},
 {host:'render.com',label:'Render',match:/^render\b|render\.com/i},
 {host:'railway.com',label:'Railway',match:/railway/i},
 {host:'vercel.com',label:'Vercel',match:/vercel/i},
 {host:'netlify.com',label:'Netlify',match:/netlify/i},
 {host:'racknerd.com',label:'RackNerd',match:/racknerd/i},
 {host:'oracle.com',label:'Oracle Cloud',match:/oracle/i},
 {host:'contabo.com',label:'Contabo',match:/contabo/i},
 {host:'heroku.com',label:'Heroku',match:/heroku/i},
 {host:'deno.com',label:'Deno Deploy',match:/\bdeno\b/i},
 {host:'zeabur.com',label:'Zeabur',match:/zeabur/i},
 {host:'koyeb.com',label:'Koyeb',match:/koyeb/i},
 {host:'huggingface.co',label:'Hugging Face',match:/hugging\s*face|\bhf\.space\b/i},
 {host:'streamlit.io',label:'Streamlit',match:/streamlit/i},
 {host:'replit.com',label:'Replit',match:/replit/i},
 {host:'sealos.io',label:'Sealos',match:/sealos/i},
 {host:'leapcell.io',label:'Leapcell',match:/leapcell/i},
 {host:'northflank.com',label:'Northflank',match:/northflank/i},
 {host:'bandwagonhost.com',label:tr('搬瓦工'),match:/搬瓦工|bandwagon|\bbwh\b/i,tried:['bandwagonhost.com: 页面没有声明图标，/favicon.ico 返回 404']},
 // Code, deployment and storage
 {host:'github.com',label:'GitHub',match:/github|copilot/i},
 {host:'gitlab.com',label:'GitLab',match:/gitlab/i},
 {host:'gitee.com',label:'Gitee',match:/gitee|码云/i},
 {host:'bitbucket.org',label:'Bitbucket',match:/bitbucket/i},
 {host:'supabase.com',label:'Supabase',match:/supabase/i},
 {host:'backblaze.com',label:'Backblaze',match:/backblaze/i},
 {host:'wasabi.com',label:'Wasabi',match:/wasabi/i},
 {host:'qiniu.com',label:tr('七牛云'),match:/七牛|qiniu/i},
 {host:'upyun.com',label:tr('又拍云'),match:/又拍云|upyun/i},
 {host:'neon.tech',label:'Neon',match:/\bneon\b/i},
 {host:'planetscale.com',label:'PlanetScale',match:/planetscale/i},
 {host:'mongodb.com',label:'MongoDB Atlas',match:/mongodb|mongo\s*atlas/i},
 {host:'redis.io',label:'Redis Cloud',match:/\bredis\b/i},
 {host:'upstash.com',label:'Upstash',match:/upstash/i},
 {host:'turso.tech',label:'Turso',match:/turso/i},
 {host:'appwrite.io',label:'Appwrite',match:/appwrite/i},
 {host:'convex.dev',label:'Convex',match:/\bconvex\b/i},
 // Subscriptions and AI
 {host:'apple.com',label:'Apple',match:/\bapple\b|icloud|app\s*store/i},
 {host:'google.com',label:'Google',match:/\bgoogle\b(?!\s*(cloud|domains))|google\s*one/i},
 {host:'microsoft.com',label:'Microsoft',match:/microsoft|office\s*365|microsoft\s*365|onedrive/i},
 {host:'adobe.com',label:'Adobe',match:/adobe|photoshop|creative\s*cloud/i},
 {host:'jetbrains.com',label:'JetBrains',match:/jetbrains|intellij|webstorm|pycharm/i},
 {host:'figma.com',label:'Figma',match:/figma/i},
 {host:'notion.so',label:'Notion',match:/notion/i},
 {host:'chatgpt.com',label:'ChatGPT',match:/chatgpt|openai/i},
 {host:'claude.ai',label:'Claude',match:/claude|anthropic/i},
 {host:'gemini.google.com',label:'Gemini',match:/gemini/i},
 {host:'midjourney.com',label:'Midjourney',match:/midjourney/i},
 {host:'perplexity.ai',label:'Perplexity',match:/perplexity/i},
 {host:'cursor.com',label:'Cursor',match:/cursor/i},
 {host:'devin.ai',label:'Devin',match:/\bdevin\b|windsurf/i},
 {host:'deepseek.com',label:'DeepSeek',match:/deepseek/i},
 {host:'x.ai',label:'Grok',match:/\bgrok\b|\bxai\b|x\.ai/i},
 {host:'kimi.com',label:'Kimi',match:/kimi|moonshot|月之暗面/i},
 {host:'doubao.com',label:tr('豆包'),match:/豆包|doubao/i},
 {host:'poe.com',label:'Poe',match:/\bpoe\b/i},
 {host:'openrouter.ai',label:'OpenRouter',match:/openrouter/i},
 {host:'elevenlabs.io',label:'ElevenLabs',match:/elevenlabs|eleven\s*labs/i},
 {host:'youtube.com',label:'YouTube',match:/youtube/i},
 {host:'netflix.com',label:'Netflix',match:/netflix/i},
 {host:'spotify.com',label:'Spotify',match:/spotify/i},
 {host:'1password.com',label:'1Password',match:/1password/i},
 {host:'bitwarden.com',label:'Bitwarden',match:/bitwarden/i},
 {host:'dropbox.com',label:'Dropbox',match:/dropbox/i},
 {host:'setapp.com',label:'Setapp',match:/setapp/i},
 {host:'raycast.com',label:'Raycast',match:/raycast/i},
 {host:'sentry.io',label:'Sentry',match:/sentry/i},
 {host:'resend.com',label:'Resend',match:/\bresend\b/i},
 {host:'plausible.io',label:'Plausible',match:/plausible/i},
 {host:'linear.app',label:'Linear',match:/linear\.app|^linear$/i},
 {host:'slack.com',label:'Slack',match:/\bslack\b/i},
 {host:'zoom.us',label:'Zoom',match:/\bzoom\b/i},
 {host:'canva.com',label:'Canva',match:/\bcanva\b/i},
 {host:'sketch.com',label:'Sketch',match:/\bsketch\b/i},
 {host:'parallels.com',label:'Parallels',match:/parallels/i},
 {host:'typora.io',label:'Typora',match:/typora/i},
 {host:'nssurge.com',label:'Surge',match:/\bsurge\b|nssurge/i},
 {host:'cleanshot.com',label:'CleanShot',match:/cleanshot/i},
 // Banks and carriers
 {host:'wise.com',label:'Wise',match:/\bwise\b/i},
 {host:'revolut.com',label:'Revolut',match:/revolut/i},
 {host:'hsbc.com.hk',label:tr('汇丰'),match:/汇丰|hsbc/i},
 {host:'bochk.com',label:tr('中银香港'),match:/中银香港|bochk/i},
 {host:'cmbchina.com',label:tr('招商银行'),match:/招商银行|招行/i},
 {host:'boc.cn',label:tr('中国银行'),match:/中国银行|bank\s*of\s*china/i},
 {host:'icbc.com.cn',label:tr('工商银行'),match:/工商银行|工行|\bicbc\b/i},
 {host:'ccb.com',label:tr('建设银行'),match:/建设银行|建行|\bccb\b/i},
 {host:'abchina.com',label:tr('农业银行'),match:/农业银行|农行|abchina/i},
 {host:'bankcomm.com',label:tr('交通银行'),match:/交通银行|交行|bankcomm/i},
 {host:'bank.za.group',label:tr('众安银行'),match:/众安银行|za\s*bank/i},
 {host:'sc.com',label:tr('渣打'),match:/渣打|standard\s*chartered/i},
 {host:'chase.com',label:'Chase',match:/\bchase\b/i},
 {host:'bankofamerica.com',label:'Bank of America',match:/bank\s*of\s*america|\bbofa\b/i},
 {host:'citi.com',label:'Citi',match:/\bciti(bank)?\b|花旗/i},
 {host:'schwab.com',label:'Charles Schwab',match:/schwab|嘉信/i},
 {host:'monzo.com',label:'Monzo',match:/monzo/i},
 {host:'n26.com',label:'N26',match:/\bn26\b/i},
 {host:'giffgaff.com',label:'giffgaff',match:/giffgaff/i},
 {host:'cmlink.com',label:'CMLink',match:/cmlink/i},
 {host:'10086.cn',label:tr('中国移动'),match:/中国移动|china\s*mobile|10086/i},
 {host:'10010.com',label:tr('中国联通'),match:/中国联通|china\s*unicom|10010/i},
 {host:'189.cn',label:tr('中国电信'),match:/中国电信|china\s*telecom|189\.cn/i},
 {host:'hkcsl.com',label:'csl',match:/\bcsl\b|hkcsl/i},
 {host:'three.com.hk',label:'3HK',match:/\b3hk\b|three\.com\.hk|和记/i},
 {host:'t-mobile.com',label:'T-Mobile',match:/t-?mobile/i},
 {host:'usmobile.com',label:'US Mobile',match:/us\s*mobile/i},
 {host:'ultramobile.com',label:'Ultra Mobile',match:/ultra\s*mobile/i}
];
// Vendors offered for each category in the form and to agents (list_asset_types), most common first. Every name resolves to an
// iconVendors entry through its pattern, so a picked vendor also gets its site icon.
const PROVIDER_PRESETS={
 bankcard:['招商银行','中国银行','工商银行','建设银行','农业银行','交通银行','汇丰','中银香港','众安银行','渣打','Wise','Revolut','Chase','Bank of America','Citi','Charles Schwab','Monzo','N26'],
 phone:['中国移动','中国联通','中国电信','CMLink','csl','3HK','giffgaff','T-Mobile','US Mobile','Ultra Mobile'],
 server:['阿里云','腾讯云','华为云','AWS','Google Cloud','Azure','Oracle Cloud','DigitalOcean','Vultr','Linode','Hetzner','OVHcloud','Contabo','Scaleway','RackNerd','搬瓦工'],
 ai:['OpenAI','Anthropic','Gemini','DeepSeek','Kimi','豆包','Grok','Perplexity','Midjourney','Cursor','Devin','GitHub Copilot','Poe','OpenRouter','ElevenLabs'],
 domain:['Cloudflare','Namecheap','Porkbun','GoDaddy','Spaceship','NameSilo','Dynadot','Gandi','Squarespace','阿里云','腾讯云','DNSPod','西部数码','新网'],
 subscription:['Apple','Google','Microsoft','YouTube','Netflix','Spotify','Notion','Figma','Adobe','1Password','Bitwarden','Dropbox','Setapp','Raycast','Linear','Slack','Zoom','Canva','Sentry','Resend','Plausible'],
 database:['Supabase','Neon','Turso','Upstash','MongoDB Atlas','PlanetScale','Redis Cloud','Appwrite','Convex','AWS','Google Cloud','Azure','阿里云','腾讯云'],
 license:['JetBrains','Adobe','Microsoft','Setapp','Sketch','Parallels','Surge','CleanShot','Typora'],
 repository:['GitHub','GitLab','Gitee','Bitbucket'],
 deployment:['Vercel','Netlify','Cloudflare','Render','Railway','Fly.io','Koyeb','Zeabur','Deno Deploy','Heroku','Hugging Face','Streamlit','Replit','Sealos','Leapcell','Northflank','GitHub','Supabase'],
 storage:['Cloudflare','AWS','Backblaze','Wasabi','iCloud','阿里云','腾讯云','Google Cloud','Azure','七牛云','又拍云']
};
function providerPresets(type){return PROVIDER_PRESETS[type]||[];}
// Free tiers that go to sleep when nobody uses them, from each vendor's own docs (checked SLEEP_CHECKED). wake 'auto' = the next
// request wakes it after a cold start; 'manual' = it stays paused until the person resumes it in the dashboard. every = minutes
// between keep-alive requests that keep it awake; null where a request from outside does not count (Appwrite counts console use,
// Atlas counts database connections, Streamlit counts visitors). `free` rules hold only while the record is not marked as paid.
// A record matches by provider, or by the host its app runs on (`hosts`, checked against the url and the keep-alive address).
const SLEEP_CHECKED='2026-11-03';
const SLEEP_RULES=[
 {id:'supabase',types:['database','deployment'],provider:/supabase/i,hosts:/\.supabase\.co$/i,free:true,wake:'manual',every:1440,brief:tr('免费项目 7 天没有请求会暂停，要去控制台恢复；暂停一年内还能恢复'),source:'https://supabase.com/docs/guides/platform/free-project-pausing'},
 {id:'render',types:['deployment','server'],provider:/^render\b|render\.com/i,hosts:/\.onrender\.com$/i,free:true,wake:'auto',every:10,brief:tr('免费服务 15 分钟没有访问就休眠，再访问要等约 1 分钟；每月 750 小时用完全部停到下个月'),source:'https://render.com/docs/free'},
 {id:'koyeb',types:['deployment','server'],provider:/koyeb/i,hosts:/\.koyeb\.app$/i,free:true,wake:'auto',every:30,brief:tr('免费实例 1 小时没有访问就休眠，再访问几秒后醒'),source:'https://www.koyeb.com/docs/run-and-scale/scale-to-zero'},
 {id:'huggingface',types:['deployment'],provider:/hugging\s*face/i,hosts:/\.hf\.space$/i,free:true,wake:'auto',every:720,brief:tr('免费 Space 48 小时没人用就休眠，有人打开时重新启动'),source:'https://huggingface.co/docs/hub/spaces-gpus'},
 {id:'heroku',types:['deployment','server'],provider:/heroku/i,hosts:/\.herokuapp\.com$/i,free:false,wake:'auto',every:10,brief:tr('Eco dyno 30 分钟没有访问就休眠；保活会更快用完每月 1000 小时'),source:'https://devcenter.heroku.com/articles/eco-dyno-hours'},
 {id:'streamlit',types:['deployment'],provider:/streamlit/i,hosts:/\.streamlit\.app$/i,free:true,wake:'manual',every:null,brief:tr('12 小时没有访问就休眠，要有人打开页面点唤醒'),source:'https://docs.streamlit.io/deploy/streamlit-community-cloud/manage-your-app'},
 {id:'mongodb-atlas',types:['database'],provider:/mongodb|mongo\s*atlas/i,free:true,wake:'manual',every:null,brief:tr('免费集群 30 天没有连接会暂停，要去控制台恢复；网页请求不算，要真的连上数据库'),source:'https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/'},
 {id:'upstash',types:['database'],provider:/upstash/i,free:true,wake:'manual',every:1440,brief:tr('免费库 30 天没有请求会归档，要新建库再从备份恢复'),source:'https://upstash.com/docs/redis/help/faq'},
 {id:'appwrite',types:['database','deployment'],provider:/appwrite/i,free:true,wake:'manual',every:null,brief:tr('免费项目 7 天没在控制台操作会暂停，暂停 90 天后删除；定时请求不算'),source:'https://appwrite.io/changelog/entry/2026-06-29'}
];
const KEEPALIVE_TYPES=['deployment','database','server'];
const KEEPALIVE_EVERY=[10,30,60,360,720,1440];
function hostOf(url){try{return new URL(url).hostname;}catch{return '';}}
function sleepRuleOf(asset){
 if(!asset||!KEEPALIVE_TYPES.includes(asset.type))return null;
 const hosts=[asset.url,asset.keepAlive?.url].map(hostOf).filter(Boolean),paid=['recurring','one_off'].includes(billingTypeOf(asset));
 return SLEEP_RULES.find(rule=>rule.types.includes(asset.type)&&(rule.provider.test(String(asset.provider||''))||!!rule.hosts&&hosts.some(host=>rule.hosts.test(host)))&&!(rule.free&&paid))||null;
}
// A keep-alive setting: an http(s) address to request and how often. Addresses with a user name, a quote or a key in them are refused
// (the workflow is meant to be committed to a repository). → {url, every} or null.
function cleanKeepAlive(value){
 if(!value||typeof value!=='object')return null;
 const url=String(value.url||'').trim(),every=Number(value.every);
 if(!url||url.length>500||/['"`\s\\]/.test(url)||secretKinds(url).length)return null;
 let parsed;try{parsed=new URL(url);}catch{return null;}
 if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password||!parsed.hostname)return null;
 return {url,every:KEEPALIVE_EVERY.includes(every)?every:1440};
}
// Cron in UTC for GitHub Actions. Hourly and slower runs start at minute 17: GitHub delays or drops runs at the top of the hour.
function keepAliveCron(every){return {10:'*/10 * * * *',30:'*/30 * * * *',60:'17 * * * *',360:'17 */6 * * *',720:'17 */12 * * *',1440:'17 3 * * *'}[every]||'17 3 * * *';}
function keepAliveWorkflow(asset){
 const keep=cleanKeepAlive(asset?.keepAlive);if(!keep)return '';
 const slug=String(asset.name||'app').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'app';
 return [`name: keep-alive-${slug}`,'on:','  schedule:',`    - cron: '${keepAliveCron(keep.every)}'`,'  workflow_dispatch:','jobs:','  ping:','    runs-on: ubuntu-latest','    timeout-minutes: 5','    steps:',`      - run: curl -fsS --http1.1 --max-time 90 --retry 2 -o /dev/null '${keep.url}'`,''].join('\n');
}
// Common individual AI plans, so an AI 订阅 is picked rather than typed. Prices are what each vendor's own page showed on the
// `checked` day (US prices in USD, Kimi's 国内版 in CNY, before tax); `yearly` is one year paid up front where offered. Team,
// enterprise and API plans are left out. `provider` is a PROVIDER_PRESETS.ai name, so the record gets the vendor's icon;
// `url` is where the plan is managed or cancelled, only where the vendor's own page names it.
const AI_PLANS_CHECKED='2026-11-02';
// A plan's `prices` are the vendor's own prices in other currencies the app offers (MAIN_CURRENCIES), tax included as its page shows
// them, checked 2026-11-23: OpenAI and Google sell in euros and pounds (Google in yen too); the others listed here charge US dollars.
// A plan's `channels` are Apple's own App Store prices for ChatGPT and Claude (US where it differs from the site, Turkey, Nigeria),
// read from the store pages on 2026-11-23. Google Play shows one price range for the whole app, so it has no entry.
const AI_PLANS=[
 {provider:'OpenAI',plan:'Go',name:'ChatGPT Go',amount:8,currency:'USD',cycle:'monthly',source:'https://developers.openai.com/codex/pricing',prices:{EUR:{amount:8,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/DE'},GBP:{amount:7,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/GB'}},channels:[{id:'app-store-tr',amount:249.99,currency:'TRY',source:'https://apps.apple.com/tr/app/chatgpt/id6448311069'},{id:'app-store-ng',amount:6900,currency:'NGN',source:'https://apps.apple.com/ng/app/chatgpt/id6448311069'}]},
 {provider:'OpenAI',plan:'Plus',name:'ChatGPT Plus',amount:20,currency:'USD',cycle:'monthly',source:'https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus',prices:{EUR:{amount:23,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/DE'},GBP:{amount:20,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/GB'}},channels:[{id:'app-store',amount:19.99,currency:'USD',source:'https://apps.apple.com/us/app/chatgpt/id6448311069'},{id:'app-store-tr',amount:999.99,currency:'TRY',source:'https://apps.apple.com/tr/app/chatgpt/id6448311069'},{id:'app-store-ng',amount:31500,currency:'NGN',source:'https://apps.apple.com/ng/app/chatgpt/id6448311069'}]},
 {provider:'OpenAI',plan:'Pro 100',name:'ChatGPT Pro 100',amount:100,currency:'USD',cycle:'monthly',source:'https://help.openai.com/en/articles/9793128-what-is-chatgpt-pro',prices:{EUR:{amount:103,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/DE'},GBP:{amount:89,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/GB'}},channels:[{id:'app-store-tr',amount:5299.99,currency:'TRY',source:'https://apps.apple.com/tr/app/chatgpt/id6448311069'},{id:'app-store-ng',amount:144900,currency:'NGN',source:'https://apps.apple.com/ng/app/chatgpt/id6448311069'}]},
 {provider:'OpenAI',plan:'Pro 200',name:'ChatGPT Pro 200',amount:200,currency:'USD',cycle:'monthly',source:'https://help.openai.com/en/articles/9793128-what-is-chatgpt-pro',prices:{EUR:{amount:229,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/DE'},GBP:{amount:200,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/GB'}},channels:[{id:'app-store-tr',amount:9999.99,currency:'TRY',source:'https://apps.apple.com/tr/app/chatgpt/id6448311069'},{id:'app-store-ng',amount:299900,currency:'NGN',source:'https://apps.apple.com/ng/app/chatgpt/id6448311069'}]},
 {provider:'OpenAI',plan:'Pro 500',name:'ChatGPT Pro 500',amount:500,currency:'USD',cycle:'monthly',source:'https://help.openai.com/en/articles/9793128-what-is-chatgpt-pro',prices:{EUR:{amount:510,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/DE'},GBP:{amount:445,source:'https://chatgpt.com/backend-api/checkout_pricing_config/configs/GB'}},channels:[{id:'app-store-tr',amount:26499,currency:'TRY',source:'https://apps.apple.com/tr/app/chatgpt/id6448311069'},{id:'app-store-ng',amount:699900,currency:'NGN',source:'https://apps.apple.com/ng/app/chatgpt/id6448311069'}]},
 {provider:'Anthropic',plan:'Pro',name:'Claude Pro',amount:20,currency:'USD',cycle:'monthly',yearly:200,url:'https://claude.ai/settings/billing',source:'https://claude.com/pricing',channels:[{id:'app-store',amount:20,yearly:214.99,currency:'USD',source:'https://apps.apple.com/us/app/claude-by-anthropic/id6473753684'},{id:'app-store-tr',amount:999.99,yearly:11999.99,currency:'TRY',source:'https://apps.apple.com/tr/app/claude-by-anthropic/id6473753684'},{id:'app-store-ng',amount:29900,yearly:349900,currency:'NGN',source:'https://apps.apple.com/ng/app/claude-by-anthropic/id6473753684'}]},
 {provider:'Anthropic',plan:'Max',name:'Claude Max',amount:100,currency:'USD',cycle:'monthly',url:'https://claude.ai/settings/billing',source:'https://claude.com/pricing',channels:[{id:'app-store',amount:124.99,currency:'USD',source:'https://apps.apple.com/us/app/claude-by-anthropic/id6473753684'},{id:'app-store-tr',amount:6999.99,currency:'TRY',source:'https://apps.apple.com/tr/app/claude-by-anthropic/id6473753684'},{id:'app-store-ng',amount:199900,currency:'NGN',source:'https://apps.apple.com/ng/app/claude-by-anthropic/id6473753684'}]},
 {provider:'Anthropic',plan:'Ultra',name:'Claude Ultra',amount:200,currency:'USD',cycle:'monthly',url:'https://claude.ai/settings/billing',source:'https://claude.com/pricing',channels:[{id:'app-store',amount:249.99,currency:'USD',source:'https://apps.apple.com/us/app/claude-by-anthropic/id6473753684'},{id:'app-store-tr',amount:12999.99,currency:'TRY',source:'https://apps.apple.com/tr/app/claude-by-anthropic/id6473753684'},{id:'app-store-ng',amount:399900,currency:'NGN',source:'https://apps.apple.com/ng/app/claude-by-anthropic/id6473753684'}]},
 {provider:'Gemini',plan:'AI Plus',name:'Google AI Plus',amount:4.99,currency:'USD',cycle:'monthly',url:'https://one.google.com/settings',source:'https://gemini.google/us/subscriptions/',prices:{EUR:{amount:4.99,source:'https://gemini.google/de/subscriptions/'},GBP:{amount:4.49,source:'https://gemini.google/gb/subscriptions/'},JPY:{amount:725,source:'https://gemini.google/jp/subscriptions/'}}},
 {provider:'Gemini',plan:'AI Pro',name:'Google AI Pro',amount:19.99,currency:'USD',cycle:'monthly',url:'https://one.google.com/settings',source:'https://gemini.google/us/subscriptions/',prices:{EUR:{amount:21.99,source:'https://gemini.google/de/subscriptions/'},GBP:{amount:18.99,source:'https://gemini.google/gb/subscriptions/'},JPY:{amount:2900,source:'https://gemini.google/jp/subscriptions/'}}},
 {provider:'Gemini',plan:'Ultra 5x',name:'Google AI Ultra 5x',amount:99.99,currency:'USD',cycle:'monthly',url:'https://one.google.com/settings',source:'https://gemini.google/us/subscriptions/',prices:{EUR:{amount:99.99,source:'https://gemini.google/de/subscriptions/'},GBP:{amount:79.99,source:'https://gemini.google/gb/subscriptions/'},JPY:{amount:14500,source:'https://gemini.google/jp/subscriptions/'}}},
 {provider:'Gemini',plan:'Ultra 20x',name:'Google AI Ultra 20x',amount:199.99,currency:'USD',cycle:'monthly',url:'https://one.google.com/settings',source:'https://gemini.google/us/subscriptions/',prices:{EUR:{amount:219.99,source:'https://gemini.google/de/subscriptions/'},GBP:{amount:189.99,source:'https://gemini.google/gb/subscriptions/'},JPY:{amount:32000,source:'https://gemini.google/jp/subscriptions/'}}},
 {provider:'Kimi',plan:'Plus',name:'Kimi Plus',amount:19,currency:'USD',cycle:'monthly',yearly:180,source:'https://www.kimi.ai/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Pro',name:'Kimi Pro',amount:39,currency:'USD',cycle:'monthly',yearly:372,source:'https://www.kimi.ai/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Max',name:'Kimi Max',amount:99,currency:'USD',cycle:'monthly',yearly:948,source:'https://www.kimi.ai/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Ultra',name:'Kimi Ultra',amount:199,currency:'USD',cycle:'monthly',yearly:1908,source:'https://www.kimi.ai/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Go',name:'Kimi Go (CN)',amount:49,currency:'CNY',cycle:'monthly',yearly:468,note:'国内版',source:'https://www.kimi.com/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Plus',name:'Kimi Plus (CN)',amount:99,currency:'CNY',cycle:'monthly',yearly:948,note:'国内版',source:'https://www.kimi.com/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Pro',name:'Kimi Pro (CN)',amount:199,currency:'CNY',cycle:'monthly',yearly:1908,note:'国内版',source:'https://www.kimi.com/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Max',name:'Kimi Max (CN)',amount:699,currency:'CNY',cycle:'monthly',yearly:6708,note:'国内版',source:'https://www.kimi.com/help/membership/membership-pricing'},
 {provider:'Kimi',plan:'Ultra',name:'Kimi Ultra (CN)',amount:1399,currency:'CNY',cycle:'monthly',yearly:13428,note:'国内版',source:'https://www.kimi.com/help/membership/membership-pricing'},
 {provider:'Grok',plan:'Plus',name:'Grok Plus',amount:8,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',source:'https://x.ai/pricing'},
 {provider:'Grok',plan:'Premium',name:'Grok Premium',amount:30,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',source:'https://x.ai/pricing'},
 {provider:'Grok',plan:'Super',name:'Grok Super',amount:100,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',source:'https://x.ai/pricing'},
 {provider:'Grok',plan:'Ultra',name:'Grok Ultra',amount:200,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',source:'https://x.ai/pricing'},
 {provider:'Cursor',plan:'Plus',name:'Cursor Plus',amount:8,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',url:'https://cursor.com/dashboard',source:'https://cursor.com/pricing'},
 {provider:'Cursor',plan:'Premium',name:'Cursor Premium',amount:30,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',url:'https://cursor.com/dashboard',source:'https://cursor.com/pricing'},
 {provider:'Cursor',plan:'Super',name:'Cursor Super',amount:100,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',url:'https://cursor.com/dashboard',source:'https://cursor.com/pricing'},
 {provider:'Cursor',plan:'Ultra',name:'Cursor Ultra',amount:200,currency:'USD',cycle:'monthly',note:'同一订阅含 Grok、Cursor 与 X',url:'https://cursor.com/dashboard',source:'https://cursor.com/pricing'},
 {provider:'GitHub Copilot',plan:'Pro',name:'GitHub Copilot Pro',amount:10,currency:'USD',cycle:'monthly',url:'https://github.com/settings/copilot',source:'https://github.com/features/copilot/plans'},
 {provider:'GitHub Copilot',plan:'Pro+',name:'GitHub Copilot Pro+',amount:39,currency:'USD',cycle:'monthly',url:'https://github.com/settings/copilot',source:'https://github.com/features/copilot/plans'},
 {provider:'GitHub Copilot',plan:'Max',name:'GitHub Copilot Max',amount:100,currency:'USD',cycle:'monthly',url:'https://github.com/settings/copilot',source:'https://github.com/features/copilot/plans'},
 {provider:'Perplexity',plan:'Max',name:'Perplexity Max',amount:200,currency:'USD',cycle:'monthly',yearly:2000,url:'https://www.perplexity.ai/settings/account',source:'https://www.perplexity.ai/help-center/en/articles/11680686-perplexity-max'},
 {provider:'Midjourney',plan:'Basic',name:'Midjourney Basic',amount:10,currency:'USD',cycle:'monthly',yearly:96,url:'https://www.midjourney.com/account',source:'https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans'},
 {provider:'Midjourney',plan:'Standard',name:'Midjourney Standard',amount:30,currency:'USD',cycle:'monthly',yearly:288,url:'https://www.midjourney.com/account',source:'https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans'},
 {provider:'Midjourney',plan:'Pro',name:'Midjourney Pro',amount:60,currency:'USD',cycle:'monthly',yearly:576,url:'https://www.midjourney.com/account',source:'https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans'},
 {provider:'Midjourney',plan:'Mega',name:'Midjourney Mega',amount:120,currency:'USD',cycle:'monthly',yearly:1152,url:'https://www.midjourney.com/account',source:'https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans'},
 {provider:'Devin',plan:'Pro',name:'Devin Pro',amount:20,currency:'USD',cycle:'monthly',note:'原 Windsurf',source:'https://devin.ai/pricing'},
 {provider:'Devin',plan:'Max',name:'Devin Max',amount:200,currency:'USD',cycle:'monthly',note:'原 Windsurf',source:'https://devin.ai/pricing'},
 {provider:'ElevenLabs',plan:'Starter',name:'ElevenLabs Starter',amount:6,currency:'USD',cycle:'monthly',url:'https://elevenlabs.io/app/subscription',source:'https://elevenlabs.io/pricing'},
 {provider:'ElevenLabs',plan:'Creator',name:'ElevenLabs Creator',amount:22,currency:'USD',cycle:'monthly',url:'https://elevenlabs.io/app/subscription',source:'https://elevenlabs.io/pricing'},
 {provider:'ElevenLabs',plan:'Pro',name:'ElevenLabs Pro',amount:99,currency:'USD',cycle:'monthly',url:'https://elevenlabs.io/app/subscription',source:'https://elevenlabs.io/pricing'}
].map(plan=>({...plan,checked:AI_PLANS_CHECKED}));
// Plans of the other categories: what an individual developer commonly pays for by the month or the year, each from the vendor's
// own pricing page (US list price, read 2026-11-23). `type` is the category the record goes in; `cycle:'yearly'` is a plan sold
// by the year only, its `amount` the year's price. Only plans that belong to a category of the board and have a fixed price are
// here; a plan billed by use alone is not.
const SERVICE_PLANS_CHECKED='2026-11-23';
const SERVICE_PLANS=[
 {type:'subscription',provider:'Apple',plan:'Developer Program',name:'Apple Developer Program',amount:99,currency:'USD',cycle:'yearly',url:'https://developer.apple.com/account',source:'https://developer.apple.com/programs/whats-included/'},
 {type:'subscription',provider:'Google',plan:'Workspace Business Starter',name:'Google Workspace Business Starter',amount:7,currency:'USD',cycle:'monthly',note:'每位用户',url:'https://admin.google.com/',source:'https://workspace.google.com/pricing'},
 {type:'subscription',provider:'1Password',plan:'Individual',name:'1Password Individual',amount:47.88,currency:'USD',cycle:'yearly',url:'https://my.1password.com/',source:'https://1password.com/pricing/password-manager'},
 {type:'subscription',provider:'Bitwarden',plan:'Premium',name:'Bitwarden Premium',amount:19.8,currency:'USD',cycle:'yearly',source:'https://bitwarden.com/pricing/'},
 {type:'subscription',provider:'Raycast',plan:'Pro',name:'Raycast Pro',amount:10,currency:'USD',cycle:'monthly',yearly:96,source:'https://www.raycast.com/pricing'},
 {type:'subscription',provider:'Sentry',plan:'Team',name:'Sentry Team',amount:29,currency:'USD',cycle:'monthly',yearly:312,note:'超出用量另计',url:'https://sentry.io/settings/billing/',source:'https://sentry.io/pricing/'},
 {type:'subscription',provider:'Resend',plan:'Pro',name:'Resend Pro',amount:20,currency:'USD',cycle:'monthly',url:'https://resend.com/settings/billing',source:'https://resend.com/pricing'},
 {type:'subscription',provider:'Plausible',plan:'Starter',name:'Plausible Starter',amount:9,currency:'USD',cycle:'monthly',note:'每月 1 万次浏览',source:'https://plausible.io/'},
 {type:'deployment',provider:'Vercel',plan:'Pro',name:'Vercel Pro',amount:20,currency:'USD',cycle:'monthly',note:'每个开发者席位，超出用量另计',url:'https://vercel.com/account/billing',source:'https://vercel.com/pricing'},
 {type:'deployment',provider:'Netlify',plan:'Personal',name:'Netlify Personal',amount:9,currency:'USD',cycle:'monthly',source:'https://www.netlify.com/pricing/'},
 {type:'deployment',provider:'Cloudflare',plan:'Workers Paid',name:'Cloudflare Workers Paid',amount:5,currency:'USD',cycle:'monthly',note:'超出用量另计',source:'https://developers.cloudflare.com/workers/platform/pricing/'},
 {type:'deployment',provider:'Cloudflare',plan:'Pro',name:'Cloudflare Pro',amount:25,currency:'USD',cycle:'monthly',yearly:240,source:'https://www.cloudflare.com/plans/network-cdn/'},
 {type:'deployment',provider:'Render',plan:'Pro',name:'Render Pro',amount:25,currency:'USD',cycle:'monthly',note:'计算资源另计',url:'https://dashboard.render.com/billing',source:'https://render.com/pricing'},
 {type:'deployment',provider:'Railway',plan:'Hobby',name:'Railway Hobby',amount:5,currency:'USD',cycle:'monthly',note:'超出用量另计',source:'https://railway.com/pricing'},
 {type:'deployment',provider:'Railway',plan:'Pro',name:'Railway Pro',amount:20,currency:'USD',cycle:'monthly',note:'超出用量另计',source:'https://railway.com/pricing'},
 {type:'database',provider:'Supabase',plan:'Pro',name:'Supabase Pro',amount:25,currency:'USD',cycle:'monthly',note:'超出用量另计',source:'https://supabase.com/pricing'},
 {type:'database',provider:'PlanetScale',plan:'Postgres PS-5',name:'PlanetScale Postgres PS-5',amount:5,currency:'USD',cycle:'monthly',source:'https://planetscale.com/pricing'},
 {type:'storage',provider:'iCloud',plan:'50 GB',name:'iCloud+ 50 GB',amount:0.99,currency:'USD',cycle:'monthly',source:'https://support.apple.com/en-us/108047'},
 {type:'storage',provider:'iCloud',plan:'200 GB',name:'iCloud+ 200 GB',amount:2.99,currency:'USD',cycle:'monthly',source:'https://support.apple.com/en-us/108047'},
 {type:'storage',provider:'iCloud',plan:'2 TB',name:'iCloud+ 2 TB',amount:9.99,currency:'USD',cycle:'monthly',source:'https://support.apple.com/en-us/108047'}
].map(plan=>({...plan,checked:SERVICE_PLANS_CHECKED}));
// Vendors with plans, in PROVIDER_PRESETS.ai order.
function aiPlanProviders(){return providerPresets('ai').filter(name=>AI_PLANS.some(p=>p.provider===name));}
function aiPlansFor(provider){return AI_PLANS.filter(p=>p.provider===provider);}
// The plans a category's form offers for a vendor, and the vendors of a category that have any, in preset order.
function plansFor(provider,type='ai'){return type==='ai'?aiPlansFor(provider):SERVICE_PLANS.filter(p=>p.type===type&&p.provider===provider);}
function planProviders(type='ai'){return type==='ai'?aiPlanProviders():providerPresets(type).filter(name=>SERVICE_PLANS.some(p=>p.type===type&&p.provider===name));}
const aiPlanKey=text=>String(text||'').toLowerCase().replace(/\s+/g,' ').trim();
// A plan by its name ("Claude Max", any case and spacing), or null.
function findAiPlan(name){const key=aiPlanKey(name);return key?AI_PLANS.find(p=>aiPlanKey(p.name)===key)||null:null;}
// The same over every category's plans; with a category, only that category's. The category a plan goes in is planType.
function findPlan(name,type=''){const key=aiPlanKey(name);if(!key)return null;const ai=!type||type==='ai'?findAiPlan(name):null;return ai||SERVICE_PLANS.find(p=>(!type||p.type===type)&&aiPlanKey(p.name)===key)||null;}
const planType=plan=>plan?.type||'ai';
// A plan's price in a currency the vendor itself sells it in: the currency it is listed in, or one of plan.prices (the vendor's
// own price there, {amount, yearly?, source}). Monthly, or by the year where that currency has a yearly price. null when the
// vendor has no price of its own in that currency.
function aiPlanPrice(plan,currency,cycle='monthly'){
 const own=!plan?null:currency===plan.currency?plan:plan.prices?.[currency];if(!own||!(own.amount>0))return null;
 if(plan.cycle==='yearly')return {currency,value:own.amount,cycle:'yearly',listed:true};
 const yearly=cycle==='yearly'&&own.yearly>0;return {currency,value:yearly?own.yearly:own.amount,cycle:yearly?'yearly':'monthly',listed:true};
}
// The same for any currency: the vendor's own price where it has one, else its listed price at the given rates (rounded to the
// cent, whole for yen), marked listed:false. null without a rate.
function aiPlanPriceIn(plan,currency,cycle='monthly',rates){
 const own=aiPlanPrice(plan,currency,cycle);if(own)return own;
 const base=aiPlanPrice(plan,plan?.currency,cycle),value=base&&convertMoney(base.value,base.currency,currency,rates);if(!(value>0))return null;
 return {currency,value:currency==='JPY'?Math.round(value):Math.round(value*100)/100,cycle:base.cycle,listed:false};
}
// Where a plan is bought besides the vendor's own site (plan.channels: {id, amount, yearly?, currency, source}): an app store,
// where the store's price differs from the site's, or the store of a region where the plan costs less. The names are AI_PLAN_CHANNELS.
// A store price in a currency the app does not keep (lira, naira) is given in US dollars at AI_STORE_RATES, the rate of the day
// the prices were checked, with the store's own figure beside it (local).
const AI_PLAN_CHANNELS={'app-store':'App Store','google-play':'Google Play','app-store-tr':'App Store 土耳其区','app-store-ng':'App Store 尼日利亚区','google-play-tr':'Google Play 土耳其区','google-play-ng':'Google Play 尼日利亚区'};
const AI_STORE_RATES={TRY:{perUSD:50.583634,date:'2026-11-23',source:'https://open.er-api.com/v6/latest/USD'},NGN:{perUSD:1367.642612,date:'2026-11-23',source:'https://open.er-api.com/v6/latest/USD'}};
function aiPlanChannels(plan){return (plan?.channels||[]).filter(c=>AI_PLAN_CHANNELS[c.id]&&aiPlanChannelPrice(plan,c.id));}
function aiPlanChannelPrice(plan,id,cycle='monthly'){
 const c=(plan?.channels||[]).find(x=>x.id===id);if(!c||!(c.amount>0))return null;
 const yearly=cycle==='yearly'&&c.yearly>0,raw=yearly?c.yearly:c.amount,period=yearly?'yearly':'monthly';
 if(c.currency in FALLBACK_RATES.rates)return {currency:c.currency,value:raw,cycle:period,listed:true};
 const rate=AI_STORE_RATES[c.currency];if(!(rate?.perUSD>0))return null;
 return {currency:'USD',value:Math.round(raw/rate.perUSD*100)/100,cycle:period,listed:false,local:{currency:c.currency,amount:raw},rateDate:rate.date};
}
// The plan as record fields, paid monthly or (where offered) yearly, in the currency it is listed in or another one the vendor
// sells it in, or at a store's price (channel). The date stays for the person: the next charge is theirs.
function aiPlanFields(plan,cycle='monthly',currency=plan.currency,channel=''){
 const price=channel&&aiPlanChannelPrice(plan,channel,cycle)||aiPlanPrice(plan,currency,cycle)||aiPlanPrice(plan,plan.currency,cycle);
 return {name:plan.name,provider:plan.provider,cost:formatCostParts(price.currency,String(price.value),price.cycle),cycle:price.cycle,dateKind:'renew',...(plan.url?{url:plan.url}:{})};
}
// Types whose record name is the person's own thing (their domain, repository, machine, bucket…): only provider, account and source say who runs it.
const ownNamedTypes=new Set(['domain','server','database','repository','deployment','storage']);
// Known vendor for a host, including its subdomains (dash.cloudflare.com → Cloudflare).
function vendorForHost(host){const h=String(host||'').toLowerCase().replace(/^www\./,'');if(!h)return null;return iconVendors.find(v=>h===v.host||h.endsWith('.'+v.host))||null;}
// The vendor behind an asset, or null. Order: sync source, management link on a vendor host, provider/account text, then the name for service-named types.
function iconVendor(asset){
 if(!asset)return null;
 if(asset.source==='cloudflare')return vendorForHost('cloudflare.com');
 if(asset.source==='github')return vendorForHost('github.com');
 let linkHost='';try{linkHost=new URL(asset.url||'').hostname;}catch{}
 const byLink=vendorForHost(linkHost);if(byLink)return byLink;
 const text=[asset.provider,asset.account].filter(Boolean).join(' ');
 const byText=text&&iconVendors.find(v=>v.match.test(text));if(byText)return byText;
 if(asset.type==='appleid')return vendorForHost('apple.com');
 if(asset.type==='google')return vendorForHost('google.com');
 if(!ownNamedTypes.has(asset.type)&&asset.name)return iconVendors.find(v=>v.match.test(asset.name))||null;
 return null;
}
// Suggested website for the per-asset icon dialog (the person can change it). Beyond known vendors, a service-type asset may suggest its own management link;
// own-named types never suggest their link, which may be the person's own site.
function iconHost(asset){
 const vendor=iconVendor(asset);if(vendor)return vendor.host;
 if(ownNamedTypes.has(asset?.type))return '';
 try{const host=new URL(asset?.url||'').hostname.replace(/^www\./,'');if(host&&host!=='example.com')return host;}catch{}
 return '';
}
// Plan for 「为全部资产获取网站图标」: one request per host, shared by every asset it serves: a known vendor's host, or for a service-type record
// its own management link's host (iconHost). The dialog lists every host before anything is fetched.
// Assets with a custom icon are left alone (it wins anyway); assets that already have a site icon are skipped unless overwrite is set; hidden assets are skipped.
function iconPlan(assets,{overwrite=false}={}){
 const groups=new Map(),skipped={custom:0,existing:0,unknown:0,hidden:0};
 for(const asset of assets||[]){
  if(asset.hiddenAt){skipped.hidden++;continue;}
  if(typeof asset.iconData==='string'&&asset.iconData.startsWith('data:image/')){skipped.custom++;continue;}
  if(asset.siteIcon&&!overwrite){skipped.existing++;continue;}
  const vendor=iconVendor(asset),host=vendor?.host||iconHost(asset);if(!host){skipped.unknown++;continue;}
  if(!groups.has(host))groups.set(host,{host,label:vendor?.label||host,ids:[]});
  groups.get(host).ids.push(asset.id);
 }
 return {hosts:[...groups.values()].sort((a,b)=>b.ids.length-a.ids.length||a.host.localeCompare(b.host)),skipped};
}
// A platform's own site for its icon, chosen by the person in 获取网站图标 (state.iconSites: platform host → site host). The input may be a
// pasted link or a bare host; the rules match IconFetcher.host(from:) in Swift (no IPs, local names or credentials). '' when refused.
function iconSiteHost(input){
 let text=String(input||'').trim().toLowerCase();if(!text||text.length>300)return '';
 if(!text.includes('://'))text='https://'+text;
 let url;try{url=new URL(text);}catch{return '';}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return '';
 const host=url.hostname,labels=host.split('.'),last=labels[labels.length-1];
 if(!host||host.length>253||labels.length<2||!labels.every(l=>l&&l.length<=63&&/^[a-z0-9-]+$/.test(l)&&!l.startsWith('-')&&!l.endsWith('-'))||!/[a-z]/.test(last)||['localhost','local','internal','lan','home','arpa'].includes(last))return '';
 return host;
}
// Where a platform's icon is fetched from: the person's site for it when one is set, otherwise the platform host itself.
function iconSiteFor(sites,host){const own=sites&&Object.prototype.hasOwnProperty.call(sites,host)?iconSiteHost(sites[host]):'';return own||host;}
// The platform an icon was fetched for, from the host it came from (siteIconHost): a chosen site maps back to its platform.
function iconPlatformOf(sites,host){const h=String(host||'').toLowerCase();if(!h)return '';for(const [platform,site] of Object.entries(sites||{}))if(iconSiteHost(site)===h)return platform;return vendorForHost(h)?.host||h;}
// Rows of 获取网站图标: every platform with its assets (hidden and custom-icon assets left out, as in iconPlan), whether the person chose
// a site for it, which assets already have a site icon, and the icon most of them show. Never carries asset names.
function iconRows(assets,{sites={}}={}){
 const byId=new Map((assets||[]).map(a=>[a.id,a]));
 return iconPlan(assets,{overwrite:true}).hosts.map(h=>{
  const have=h.ids.filter(id=>typeof byId.get(id).siteIcon==='string'&&byId.get(id).siteIcon),tally=new Map();
  for(const id of have){const src=byId.get(id).siteIcon;tally.set(src,(tally.get(src)||0)+1);}
  const icon=[...tally].sort((a,b)=>b[1]-a[1])[0]?.[0]||'',site=iconSiteFor(sites,h.host);
  return {...h,site,custom:site!==h.host,have,icon};
 });
}

// Display limits. Counts read 99+ beyond this (the real number stays in title and labels); data is never truncated.
// The v15 overview lists every record and groups fold instead, so no row or column cap is left.
const DISPLAY_LIMITS={count:99};
function formatCount(value){const n=Math.max(0,Math.floor(Number(value)||0));return n>DISPLAY_LIMITS.count?DISPLAY_LIMITS.count+'+':String(n);}

// Batch import (2026-10-09): CSV/table paste, JSON backup restore. Pure; the UI decides when to preview.
const IMPORT_ROW_LIMIT=100;
// A column is a secret when its whole name is one of these, or its name holds a password, a TOTP or a key (login_password, OTPAuth, 恢复码).
const IMPORT_SECRET_HEADERS=/^(?:passwd|pwd|pass|token|auth|authorization|cvv|cvc|pin|ssn|otp|2fa|信用卡|令牌)$|password|totp|otpauth|secret|apikey|accesskey|accesstoken|privatekey|accountkey|recoverycode|backupcode|密码|密钥|口令|验证码|恢复码/i;
const IMPORT_HEADER_ALIASES={
 name:['name','domain','domain name','hostname','host name','asset','title','名称','域名','主机','资产','项目'],
 type:['type','category','kind','类别','类型','分类'],
 provider:['provider','registrar','vendor','platform','平台','注册商','厂商','服务商'],
 account:['account','owner','login','账号','账户','登录','归属'],
 date:['date','expiry','expires','expires at','expiration','expiration date','next date','renewal','due','到期','到期日','过期','下次','续费','扣款'],
 dateKind:['date kind','date type','日期类型'],
 cycle:['cycle','billing cycle','period','周期','计费周期'],
 cost:['cost','price','amount','fee','费用','价格','金额'],
 url:['url','link','management url','dashboard','网址','链接','管理链接'],
 notes:['notes','note','remark','comment','备注','说明'],
 purpose:['purpose','description','用途','描述']
};
const IMPORT_TYPE_ALIASES={
 device:['device','devices','computer','laptop','设备','电脑'],
 domain:['domain','domains','域名'],
 server:['server','vps','droplet','instance','服务器','云主机'],
 subscription:['subscription','subscriptions','tool','tools','订阅','工具'],
 database:['database','db','数据库'],
 license:['license','licence','授权','许可证'],
 repository:['repository','repo','repositories','仓库','代码仓库'],
 deployment:['deployment','pages','worker','workers','部署','部署服务'],
 storage:['storage','bucket','r2','对象存储','存储'],
 ai:['ai','ai subscription','ai 订阅'],
 bankcard:['bankcard','card','银行卡'],
 phone:['phone','mobile','手机','手机号'],
 appleid:['appleid','apple id','apple'],
 google:['google','gmail','google 账号']
};
// A preset maps a field to a column (its header, or a function of the headers that returns one) or writes {value} itself.
const VENDOR_CSV_PRESETS=[
 {id:'namecheap',label:'Namecheap',match:h=>h.includes('domain name')&&(h.includes('expires')||h.includes('expired date')),map:{name:'domain name',date:'expires',provider:{value:'Namecheap'},type:{value:'domain'}}},
 {id:'godaddy',label:'GoDaddy',match:h=>h.includes('domain name')&&(h.includes('expiration date')||h.includes('expires')),map:{name:'domain name',date:h=>h.find(x=>x.includes('expiration')||x==='expires')||'expiration date',provider:{value:'GoDaddy'},type:{value:'domain'}}},
 {id:'porkbun',label:'Porkbun',match:h=>h.includes('domain')&&h.includes('expire date'),map:{name:'domain',date:'expire date',provider:{value:'Porkbun'},type:{value:'domain'}}},
 {id:'aliyun',label:'阿里云',match:h=>(h.includes('域名')||h.includes('实例名称'))&&(h.includes('到期')||h.includes('到期日期')),map:{name:h=>h.find(x=>x.includes('域名')||x.includes('实例')||x==='名称')||'域名',date:h=>h.find(x=>x.includes('到期'))||'到期日期',provider:{value:'阿里云'}}},
 {id:'tencent',label:'腾讯云',match:h=>h.includes('域名')&&h.includes('到期时间'),map:{name:'域名',date:'到期时间',provider:{value:'腾讯云'},type:{value:'domain'}}},
 {id:'vultr',label:'Vultr',match:h=>h.includes('label')&&(h.includes('main ip')||h.includes('ip address')),map:{name:'label',provider:{value:'Vultr'},type:{value:'server'},notes:h=>h.find(x=>x.includes('ip'))||'main ip'}},
 {id:'digitalocean',label:'DigitalOcean',match:h=>h.includes('name')&&h.includes('ip address')&&h.includes('region'),map:{name:'name',provider:{value:'DigitalOcean'},type:{value:'server'},account:'region'}},
 {id:'hetzner',label:'Hetzner',match:h=>h.includes('name')&&(h.includes('server')||h.includes('ipv4')),map:{name:'name',provider:{value:'Hetzner'},type:{value:'server'}}}
];

function normalizeImportHeader(value){return String(value||'').trim().toLowerCase().replace(/[\s_-]+/g,' ').replace(/[^\w\u4e00-\u9fa5 ]+/g,'');}
function importHeaderField(header){
 const key=normalizeImportHeader(header);
 if(IMPORT_SECRET_HEADERS.test(key.replace(/\s/g,'')))return 'secret';
 for(const [field,aliases] of Object.entries(IMPORT_HEADER_ALIASES))if(aliases.includes(key))return field;
 return null;
}
function importTypeFromText(value){
 const key=normalizeImportHeader(value);
 for(const [type,aliases] of Object.entries(IMPORT_TYPE_ALIASES))if(aliases.includes(key))return type;
 return null;
}
// Records of a table (RFC 4180): a cell that starts with a quote runs to its closing quote, newlines and delimiters included,
// and "" inside it is one quote. Each record keeps the line it starts on; blank lines are left out.
function delimitedRecords(text,delimiter){
 const records=[];let cells=[],cell='',quoted=false,started=false,line=1,start=1;
 const endCell=()=>{cells.push(cell.trim());cell='';started=false;};
 const endRecord=()=>{endCell();if(cells.some(Boolean))records.push({line:start,cells});cells=[];};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){
   if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else quoted=false;}
   else if(ch==='\r'&&text[i+1]==='\n')continue;
   else{if(ch==='\n')line++;cell+=ch;}
   continue;
  }
  if(ch==='"'&&!started){quoted=true;started=true;cell='';continue;}
  if(ch===delimiter){endCell();continue;}
  if(ch==='\r'&&text[i+1]==='\n')continue;
  if(ch==='\n'||ch==='\r'){endRecord();line++;start=line;continue;}
  if(ch!==' '&&ch!=='\t')started=true;
  cell+=ch;
 }
 endRecord();
 return records;
}
function splitDelimitedLine(line,delimiter){return delimitedRecords(String(line||''),delimiter)[0]?.cells||[''];}
function detectDelimiter(sample){
 const lines=sample.split(/\r?\n/).filter(line=>line.trim()).slice(0,5);
 if(!lines.length)return ',';
 const scores={'\t':0,',':0,';':0};
 for(const line of lines)for(const d of Object.keys(scores))scores[d]+=Math.max(0,splitDelimitedLine(line,d).length-1);
 return Object.entries(scores).sort((a,b)=>b[1]-a[1])[0][0];
}
function parseDelimitedText(text,{limit=IMPORT_ROW_LIMIT}={}){
 const raw=String(text||'').replace(/^﻿/,'').trim();
 if(!raw)return {ok:false,error:tr('没有可解析的表格内容'),headers:[],rows:[],droppedSecrets:[],truncated:null};
 const delimiter=detectDelimiter(raw);
 const records=delimitedRecords(raw,delimiter);
 if(records.length<2)return {ok:false,error:tr('表格至少需要表头和一行数据'),headers:[],rows:[],droppedSecrets:[],delimiter};
 const headers=records[0].cells,normalized=headers.map(normalizeImportHeader);
 const droppedSecrets=[];
 const fields=headers.map(header=>{
  const field=importHeaderField(header);
  if(field==='secret')droppedSecrets.push(header);
  return field;
 });
 const preset=VENDOR_CSV_PRESETS.find(item=>item.match(normalized))||null;
 // Vendor presets may still map a name column by raw header.
 if(!fields.includes('name')&&!preset)return {ok:false,error:tr('未识别到名称列。请包含「名称」或「域名」表头。'),headers,rows:[],droppedSecrets,delimiter};
 const dataRecords=records.slice(1);
 const truncated=dataRecords.length>limit;
 // A secret column's cells are kept nowhere, not even under their raw header.
 const rows=dataRecords.slice(0,limit).map(({line,cells})=>{
  const row={_line:line};
  headers.forEach((header,i)=>{if(fields[i]==='secret')return;if(fields[i])row[fields[i]]=cells[i]??'';row['raw:'+normalized[i]]=cells[i]??'';});
  return row;
 });
 return {ok:true,headers,rows,droppedSecrets,delimiter,truncated,preset,totalRows:dataRecords.length};
}
function resolvePresetValue(spec,headers,row){
 if(spec&&typeof spec==='object')return spec.value??'';
 if(typeof spec==='function'){
  const key=spec(headers.map(normalizeImportHeader));
  return typeof key==='string'?row['raw:'+normalizeImportHeader(key)]??row[key]??'':key;
 }
 if(typeof spec==='string')return row['raw:'+normalizeImportHeader(spec)]??row[importHeaderField(spec)]??'';
 return '';
}
function parseImportDate(value){
 const text=String(value||'').trim();
 if(!text)return '';
 for(const [pattern,read] of datePatterns){
  pattern.lastIndex=0;
  const match=pattern.exec(text);
  if(match){
   const [y,m,d]=read(match);
   if(y>=2000&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=31)return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  }
 }
 return '';
}
// The import gate. Every way in (files and text dropped or pasted in the window, the Dock and 打开方式, the Services menu, the
// Inbox folder, the MCP and CLI add tools, tables, JSON, mail and pasted text) passes `importGate` or `secretKinds` before anything
// becomes a record, a review card or an AI request. Password manager exports are refused whole; a row holding a full card number,
// a private key, a token or a TOTP secret is left out and named in the preview; secret files (.env, keys, password databases),
// spreadsheets and other binary formats are never read as text. Only screenshots, PDFs, mail and pasted text go to the AI on their own.
const PRIVATE_KEY_TEXT=/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|PuTTY-User-Key-File-\d/;
const TOTP_TEXT=/otpauth(?:-migration)?:\/\//i;
const TOKEN_TEXT=/\b(?:ghp_|gho_|ghs_|github_pat_|glpat-|xox[abp]-|sk-(?:ant-|proj-)?|AKIA)[A-Za-z0-9_-]{16,}/;
const SECRET_KINDS={card:tr('完整卡号'),key:tr('私钥'),token:tr('访问令牌'),totp:tr('TOTP 密钥'),env:tr('.env 密钥')};
function secretKinds(text){const v=String(text||'');return [looksLikeCardNumber(v)&&'card',PRIVATE_KEY_TEXT.test(v)&&'key',TOKEN_TEXT.test(v)&&'token',TOTP_TEXT.test(v)&&'totp'].filter(Boolean);}
function rowSecrets(row){return [...new Set(Object.entries(row||{}).filter(([key])=>key!=='_line').flatMap(([,v])=>typeof v==='string'?secretKinds(v):[]))];}
// .env text: most of its lines are NAME=value.
function looksLikeEnv(text){
 const lines=String(text||'').split(/\r?\n/).map(line=>line.trim()).filter(line=>line&&!line.startsWith('#'));
 const set=lines.filter(line=>/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=\S/.test(line)).length;
 return set>=2&&set>=lines.length*.6;
}
// Pasted text and mail before they become a review card or go to the AI: refused when they hold a key, a token, a TOTP secret
// or .env lines; a full card number is masked to its last 4 digits.
function screenText(text){
 const v=String(text||''),found=secretKinds(v).filter(kind=>kind!=='card');
 if(looksLikeEnv(v))found.push('env');
 if(found.length)return {ok:false,found};
 let cards=0;
 const masked=v.replace(/(?:\d[ -]?){12,18}\d/g,run=>{if(!looksLikeCardNumber(run))return run;cards++;return '•••• '+run.replace(/\D/g,'').slice(-4);});
 return {ok:true,text:masked,cards};
}
// Password manager exports, told by their header row (each tool's CSV export; field names as Bitwarden's importers read them)
// or by the shape of the file. The last entry is any table of web logins with passwords.
const PASSWORD_EXPORTS=[
 ['Bitwarden',h=>h.includes('loginpassword')||h.includes('loginuri')&&h.includes('loginusername')],
 ['Firefox',h=>h.includes('password')&&(h.includes('httprealm')||h.includes('formactionorigin'))],
 ['KeePassXC',h=>['group','title','username','password'].every(x=>h.includes(x))],
 ['1Password',h=>h.includes('masterpassword')||h.includes('accountkey')||h.includes('password')&&h.includes('otpauth')&&['favorite','archived','tags'].some(x=>h.includes(x))],
 ['Apple',h=>['title','url','username','password'].every(x=>h.includes(x))],
 ['Chrome',h=>['name','url','username','password'].every(x=>h.includes(x))],
 ['other',h=>h.some(x=>x.includes('password'))&&h.some(x=>/^(?:username|loginname|login|email|user)$/.test(x))&&h.some(x=>/^(?:url|website|weburl|site|uri|loginuri|title)$/.test(x))]
];
function passwordExportOf(text){
 const raw=String(text||'').replace(/^﻿/,'').trim();
 if(!raw)return '';
 if(/^(?:<\?xml[^>]*>\s*)?<KeePassFile[\s>]/.test(raw))return 'KeePassXC';
 if(raw.slice(0,4000).includes('***5642bee8-a5ff-11dc-8314-0800200c9a66***'))return '1Password';
 if(/^[\[{]/.test(raw)){
  let value=null;try{value=JSON.parse(raw);}catch{}
  if(value&&typeof value==='object'&&!Array.isArray(value)&&(typeof value.encrypted==='boolean'&&(Array.isArray(value.items)||typeof value.data==='string')||Array.isArray(value.items)&&value.items.some(item=>item&&typeof item.login==='object'&&item.login)))return 'Bitwarden';
  return '';
 }
 const first=raw.split(/\r?\n/,1)[0],headers=splitDelimitedLine(first,detectDelimiter(first)).map(h=>normalizeImportHeader(h).replace(/\s/g,''));
 if(headers.length<3)return '';
 return PASSWORD_EXPORTS.find(([,match])=>match(headers))?.[0]||'';
}
// What a file is, from its name and type, before it is read: only text formats are read as text.
const SECRET_FILE_NAMES=/^(?:\.env(?:\..+)?|.+\.env|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|\.netrc|\.npmrc|\.pypirc|\.pgpass|credentials|.+\.(?:pem|key|p8|p12|pfx|ppk|jks|keystore|kdbx|kdb|1pux|1pif|keychain|keychain-db|gpg|age))$/i;
const TEXT_FILE_NAMES=/\.(?:csv|tsv|txt|text|json|eml|ics|html?)$/i;
function importFileKind(filename='',mime=''){
 const name=String(filename||'').split(/[\\/]/).pop().toLowerCase(),type=String(mime||'').toLowerCase();
 if(/\.(png|jpe?g|webp)$/.test(name)||/^image\//.test(type))return 'image';
 if(/\.pdf$/.test(name)||type==='application/pdf')return 'pdf';
 if(SECRET_FILE_NAMES.test(name))return 'secret';
 if(!name)return !type||/^(?:text\/|application\/json$|message\/rfc822$)/.test(type)?'text':'other';
 return TEXT_FILE_NAMES.test(name)?'text':'other';
}
// The gate itself: {kind:'refused', reason:'secret'|'other'|'passwords'|'secrets', …} or classifyImportPayload's answer with `ai`,
// whether the content may go to the AI on its own. Pasted text comes back screened (`screenText`); mail is screened once decoded.
function importGate({text='',filename='',mime=''}={}){
 const file=importFileKind(filename,mime);
 if(file==='secret'||file==='other')return {kind:'refused',reason:file,filename};
 if(file==='image'||file==='pdf')return {kind:file,filename,ai:true};
 const vendor=passwordExportOf(text);
 if(vendor)return {kind:'refused',reason:'passwords',vendor,filename};
 const classified=classifyImportPayload({text,filename,mime});
 if(classified.kind==='paste'){
  const screened=screenText(classified.text);
  if(!screened.ok)return {kind:'refused',reason:'secrets',found:screened.found,filename};
  return {...classified,text:screened.text,maskedCards:screened.cards,ai:!filename};
 }
 return {...classified,ai:classified.kind==='eml'};
}
// A board backup's records pass the same row check: one holding a card number, a key, a token or a TOTP secret is not restored.
// Ids, times and icons are left out of the check: a uuid or a data URL can hold a digit run that passes Luhn.
const BACKUP_UNSCREENED=/^(?:id|externalId|iconData|siteIcon|.+At)$/;
function screenBackup(backup){
 if(!backup?.ok)return {backup,refused:[]};
 const refused=[],assets=backup.board.assets.filter(asset=>{const found=rowSecrets(Object.fromEntries(Object.entries(asset).filter(([key])=>!BACKUP_UNSCREENED.test(key))));if(found.length)refused.push({name:asset.name,found});return !found.length;});
 return {backup:{...backup,board:{...backup.board,assets}},refused};
}
function csvSyncKey(type,name){return syncKey('csv',`${type}:${String(name||'').trim().toLowerCase()}`);}
function rowsToImportItems(parsed,{types=Object.keys(IMPORT_TYPE_ALIASES)}={}){
 if(!parsed?.ok)return {items:[],unreadable:[{reason:parsed?.error||tr('无法解析')}],refused:[]};
 const items=[],unreadable=[],refused=[];
 for(const row of parsed.rows){
  // A full card number, a private key, a token or a TOTP secret anywhere in the row leaves the whole row out.
  const found=rowSecrets(row);
  if(found.length){refused.push({line:row._line,found});continue;}
  let name=String(row.name||'').trim();
  let type=importTypeFromText(row.type)||'';
  let provider=String(row.provider||'').trim();
  let account=String(row.account||'').trim();
  let date=parseImportDate(row.date);
  let dateKind=dateKinds[row.dateKind]?row.dateKind:'expire';
  let cycle=billingCycles[row.cycle]?row.cycle:'';
  let cost=String(row.cost||'').trim();
  let url=String(row.url||'').trim();
  let notes=String(row.notes||'').trim();
  let purpose=String(row.purpose||'').trim();
  if(parsed.preset){
   const map=parsed.preset.map;
   if(map.name)name=String(resolvePresetValue(map.name,parsed.headers,row)||name).trim();
   if(map.type)type=importTypeFromText(resolvePresetValue(map.type,parsed.headers,row))||type;
   // The file's own provider column wins over the vendor the preset names.
   if(map.provider)provider=typeof map.provider==='object'?provider||map.provider.value:String(resolvePresetValue(map.provider,parsed.headers,row)||provider).trim();
   if(map.account)account=String(resolvePresetValue(map.account,parsed.headers,row)||account).trim();
   if(map.date)date=parseImportDate(resolvePresetValue(map.date,parsed.headers,row))||date;
   if(map.notes){const extra=String(resolvePresetValue(map.notes,parsed.headers,row)||'').trim();if(extra)notes=notes?`${notes} · ${extra}`:extra;}
   if(map.cost)cost=String(resolvePresetValue(map.cost,parsed.headers,row)||cost).trim();
   if(map.url)url=String(resolvePresetValue(map.url,parsed.headers,row)||url).trim();
  }
  if(!type)type=guessAssetType(`${name} ${provider} ${notes} ${purpose}`,/\./.test(name)?[name.toLowerCase()]:[]);
  if(!types.includes(type))type='subscription';
  if(!name){unreadable.push({line:row._line,reason:tr('缺少名称'),raw:row});continue;}
  if(url){try{const parsedUrl=new URL(url);if(!/^https?:$/.test(parsedUrl.protocol)||parsedUrl.username||parsedUrl.password)url='';}catch{url='';}}
  const externalId=`${type}:${name.toLowerCase()}`;
  items.push({name:name.slice(0,100),type,provider:provider.slice(0,80),account:account.slice(0,100),date,dateKind,cycle,cost:cost.slice(0,80),url:url.slice(0,2000),notes:notes.slice(0,2000),purpose:purpose.slice(0,100),source:'csv',externalId,vendorPreset:parsed.preset?.id||null,importedFrom:parsed.preset?.label||''});
 }
 return {items,unreadable,refused,preset:parsed.preset||null,droppedSecrets:parsed.droppedSecrets||[],truncated:parsed.truncated,totalRows:parsed.totalRows};
}

// CF-Server-Monitor's server backup (后台 → 数据库 → 导出服务器, servers-backup-<date>.json): a JSON array of its servers rows.
// Read from the file only; Assetboard never calls the panel. Price, cycle and expiry become the server's cost and date, its region
// the server's region; its 备注 is left out (people keep passwords there), and the probe settings (ping nodes, intervals,
// corrections) are not ours to keep.
const CFSM_CYCLES={month:['monthly'],quarter:['quarterly'],half_year:['halfyearly'],year:['yearly'],two_years:['','2 年'],three_years:['','3 年'],four_years:['','4 年'],five_years:['','5 年']};
const CFSM_CURRENCIES={'¥':'CNY','$':'USD','€':'EUR','£':'GBP','₽':'RUB','₣':'CHF','₹':'INR','₫':'VND','฿':'THB'};
function isCfsmBackup(value){
 return Array.isArray(value)&&value.length>0&&value.every(row=>row&&typeof row==='object'&&!Array.isArray(row)&&'name' in row&&'billing_cycle' in row&&'expire_date' in row);
}
function parseCfsmBackup(text){
 let value=null;try{value=JSON.parse(text);}catch{}
 if(!isCfsmBackup(value))return {ok:false,error:tr('不是 CF-Server-Monitor 的服务器备份')};
 const items=[],unreadable=[],refused=[],clean=value=>String(value??'').trim();
 value.slice(0,IMPORT_ROW_LIMIT).forEach((row,index)=>{
  const found=rowSecrets({name:clean(row.name),group:clean(row.server_group),tags:clean(row.tags)});
  if(found.length){refused.push({line:index+1,found});return;}
  const name=clean(row.name);
  if(!name){unreadable.push({line:index+1,reason:tr('缺少名称')});return;}
  // Its price is "12.00"; 0 and -1 mean free, blank means not set.
  const [cycle,longCycle]=CFSM_CYCLES[row.billing_cycle]||[''],price=clean(row.price);
  let cost='';
  if(price&&Number(price)<=0)cost='免费';
  else if(Number(price)>0)cost=`${formatCost({currency:CFSM_CURRENCIES[clean(row.currency)]||'',value:price},cycle)}${longCycle?` / ${longCycle}`:''}`;
  const group=clean(row.server_group),tags=clean(row.tags),region=clean(row.region).toUpperCase(),traffic=clean(row.traffic_limit);
  const notes=[group&&group!=='Default'&&`分组 ${group}`,tags&&`标签 ${tags}`,!regionName(region)&&/^[A-Z]{2}$/.test(region)&&`地区 ${region}`,traffic&&`流量 ${traffic}`].filter(Boolean).join(' · ');
  items.push({name:name.slice(0,100),type:'server',provider:'',account:'',...(regionName(region)?{region}:{}),date:parseImportDate(row.expire_date),dateKind:String(row.auto_renewal)==='1'?'renew':'expire',cycle,cost:cost.slice(0,80),url:'',notes:notes.slice(0,2000),purpose:'',source:'csv',externalId:`server:${name.toLowerCase()}`,vendorPreset:'cfsm',importedFrom:'CF-Server-Monitor'});
 });
 // Its 备注 is not a secret column, so the preview says it was left out rather than dropped as a key.
 return {ok:true,items,unreadable,refused,preset:{id:'cfsm',label:'CF-Server-Monitor'},droppedSecrets:[],leftOut:value.some(row=>clean(row.note))?[{label:tr('备注'),why:tr('CF-Server-Monitor 的备注常记着密码，没有导入')}]:[],truncated:value.length>IMPORT_ROW_LIMIT,totalRows:value.length};
}

// Cloudflare user-token template URL (permission keys verified against Cloudflare template docs 2026).
// Registrar is requested separately when possible; missing Registrar permission only skips expiry enrichment.
const CLOUDFLARE_TOKEN_PERMISSIONS=[{key:'zone',type:'read'},{key:'account_settings',type:'read'},{key:'page',type:'read'},{key:'workers_scripts',type:'read'},{key:'workers_r2',type:'read'}];
function cloudflareTokenTemplateUrl({name='Assetboard',includeRegistrar=true}={}){
 const perms=[...CLOUDFLARE_TOKEN_PERMISSIONS];
 // Undocumented-ish key used by the dashboard for Registrar Domains Read; if Cloudflare ignores it, the form still prefills the rest.
 if(includeRegistrar)perms.push({key:'registrar',type:'read'});
 const encoded=encodeURIComponent(JSON.stringify(perms));
 return `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encoded}&accountId=*&zoneId=all&name=${encodeURIComponent(name)}`;
}
function githubTokenTemplateUrl(){
 return 'https://github.com/settings/tokens?type=beta';
}

// ~/.ssh/config → server candidates. Only Host / HostName / User / Port; never reads key files.
// Code hosting reached over SSH (Host github.com, User git): an account on a git service, not a server, so neither the import nor the
// server picker nor SSH 直读 takes it. The repositories come from the GitHub connection instead.
const GIT_SSH_HOSTS=new Set(['github.com','ssh.github.com','gitlab.com','altssh.gitlab.com','bitbucket.org','altssh.bitbucket.org','codeberg.org','gitee.com','git.sr.ht','ssh.dev.azure.com','vs-ssh.visualstudio.com']);
function sshGitHost(h){return String(h.sshUser||'').toLowerCase()==='git'||GIT_SSH_HOSTS.has(String(h.host||h.name||'').toLowerCase());}
function sshGitHosts(text){return parseSshConfig(text,{git:true});}
function parseSshConfig(text,{git=false}={}){
 const lines=String(text||'').split(/\r?\n/),hosts=[],glob=/[*?]/;
 let current=null;
 const flush=()=>{if(current&&current.name&&!glob.test(current.name)&&current.name.toLowerCase()!=='host')hosts.push(current);current=null;};
 for(const raw of lines){
  const line=raw.replace(/(^|\s)#.*$/,'').trim();if(!line)continue;
  const match=/^(Host|HostName|User|Port|Include)\s+(.+)$/i.exec(line);if(!match)continue;
  const key=match[1].toLowerCase(),value=match[2].trim();
  if(key==='include')continue; // skip includes for safety/simplicity
  if(key==='host'){flush();const name=value.split(/\s+/)[0];if(name&&!glob.test(name))current={name,host:'',sshUser:'',sshPort:'22'};continue;}
  if(!current)continue;
  if(key==='hostname')current.host=value;
  else if(key==='user')current.sshUser=value;
  else if(key==='port')current.sshPort=/^\d{1,5}$/.test(value)?value:'22';
 }
 flush();
 return hosts.filter(h=>(h.host||h.name)&&sshGitHost({sshUser:h.sshUser,host:h.host||h.name})===git).map(h=>{
  const host=h.host||h.name,externalId=h.name.toLowerCase();
  return {name:h.name,type:'server',provider:'SSH',account:h.sshUser||'',host,...(normalizeIp(host)?{ips:[normalizeIp(host).ip]}:{}),sshUser:h.sshUser||'',sshPort:h.sshPort||'22',purpose:'本机 SSH 配置',event:'来自 ~/.ssh/config',date:'',cost:'未知',notes:`从 ~/.ssh/config 的 Host「${h.name}」读取；不读取私钥。`,url:'',source:'ssh',externalId,art:'generic'};
 });
}
function mergeSshConfig(board,hosts,syncedAt=new Date().toISOString()){
 const next=structuredClone(board),seen=new Set(),collisions=[];let added=0;
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 for(const item of hosts||[]){
  const id='ssh-host-'+item.externalId;seen.add(id);
  if(isBlacklisted(next,syncKey('ssh',item.externalId))||isBlacklisted(next,id))continue;
  const fields={name:item.name,account:item.account,host:item.host,...(item.ips&&!(next.assets.find(a=>a.id===id)?.ips?.length)?{ips:item.ips}:{}),sshUser:item.sshUser,sshPort:item.sshPort,syncedAt,externalId:item.externalId,source:'ssh',provider:'SSH',event:item.event||'来自 ~/.ssh/config'};
  const existing=next.assets.find(a=>a.id===id)||findByExternal(next,'ssh',item.externalId);
  if(existing){applySyncedFields(existing,fields);seen.add(existing.id);}
  else{
   const collision=findNameCollision(next,'ssh',item.name,'server',item.externalId);
   if(collision){collisions.push({assetId:collision.id,name:item.name,source:'SSH',fields:{...fields,type:'server'}});continue;}
   next.assets.push({id,createdAt:syncedAt,type:'server',...fields,purpose:item.purpose,date:'',cost:'未知',notes:item.notes,url:'',art:'generic'});
   added++;
  }
  ensureBlock(next,'server');
 }
 for(const asset of next.assets)if(asset.source==='ssh'&&!seen.has(asset.id))asset.syncMissing=true;
 return {board:next,added,read:(hosts||[]).length,collisions};
}

// Minimal .eml parser (headers + best-effort body). Quoted-printable/base64 text bodies only; HTML stripped lightly.
function decodeQuotedPrintable(input){
 return String(input||'').replace(/=\r?\n/g,'').replace(/=([0-9A-Fa-f]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
}
function decodeBase64Text(input){
 try{
  if(typeof atob==='function')return decodeURIComponent(escape(atob(String(input||'').replace(/\s+/g,''))));
  return Buffer.from(String(input||'').replace(/\s+/g,''),'base64').toString('utf8');
 }catch{return '';}
}
function stripHtml(html){return String(html||'').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();}
function parseEml(raw){
 const text=String(raw||'').replace(/^\uFEFF/,'');
 if(!/^(?:From:|To:|Subject:|Date:|MIME-Version:)/im.test(text.slice(0,2000))&&!text.includes('\n\n'))return {ok:false,error:tr('不是有效的邮件文件')};
 const headerEnd=text.search(/\r?\n\r?\n/);
 const head=headerEnd>=0?text.slice(0,headerEnd):text.slice(0,8000);
 const bodyRaw=headerEnd>=0?text.slice(headerEnd).replace(/^\r?\n\r?\n/,''):'';
 const header=(name)=>{const re=new RegExp('^'+name+':\\s*(.*(?:\\r?\\n[ \\t].*)*)','im');const m=re.exec(head);return m?m[1].replace(/\r?\n[ \\t]+/g,' ').trim():'';};
 const subject=header('Subject'),from=header('From'),date=header('Date');
 let body=bodyRaw;
 const cte=header('Content-Transfer-Encoding').toLowerCase();
 const ctype=header('Content-Type').toLowerCase();
 // Multipart: take the first text/plain or text/html part heuristically
 if(/multipart\//i.test(ctype)){
  const boundary=(/boundary="?([^";\s]+)"?/i.exec(header('Content-Type'))||[])[1];
  if(boundary){
   const parts=bodyRaw.split('--'+boundary).slice(1,-1);
   let plain='',html='';
   for(const part of parts){
    const pe=part.search(/\r?\n\r?\n/);if(pe<0)continue;
    const ph=part.slice(0,pe),pb=part.slice(pe).replace(/^\r?\n\r?\n/,'');
    const pt=/Content-Type:\s*([^\s;]+)/i.exec(ph)?.[1]?.toLowerCase()||'';
    const enc=(/Content-Transfer-Encoding:\s*(\S+)/i.exec(ph)?.[1]||'').toLowerCase();
    let decoded=pb;
    if(enc==='base64')decoded=decodeBase64Text(pb);
    else if(enc==='quoted-printable')decoded=decodeQuotedPrintable(pb);
    if(pt==='text/plain'&&!plain)plain=decoded;
    if(pt==='text/html'&&!html)html=decoded;
   }
   body=plain||stripHtml(html)||bodyRaw.slice(0,6000);
  }
 }else{
  if(cte==='base64')body=decodeBase64Text(bodyRaw);
  else if(cte==='quoted-printable')body=decodeQuotedPrintable(bodyRaw);
  if(/text\/html/i.test(ctype))body=stripHtml(body);
 }
 body=String(body||'').replace(/\r\n/g,'\n').trim().slice(0,6000);
 if(!subject&&!body)return {ok:false,error:tr('邮件没有可读的标题或正文')};
 return {ok:true,from,subject:subject||'(无标题)',date,body,source:from,title:subject||from||'邮件'};
}

// Agent import: {"assetboard":1,"items":[{name,type,provider,account,date,dateKind,cycle,cost,url,notes,purpose}]}.
// Items go through the same normalisation as CSV rows, so types, dates and URLs are validated in one place.
const AGENT_FIELDS=['name','type','provider','account','date','dateKind','cycle','cost','url','notes','purpose'];
function isAgentImport(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&value.assetboard===1&&Array.isArray(value.items);}
function parseAgentImport(text){
 let value;
 try{value=typeof text==='string'?JSON.parse(text):text;}catch{return {ok:false,error:tr('不是有效的 JSON')};}
 if(!value||typeof value!=='object'||Array.isArray(value)||value.assetboard!==1)return {ok:false,error:tr('缺少 "assetboard": 1')};
 if(!Array.isArray(value.items))return {ok:false,error:tr('缺少 items 数组')};
 const rows=value.items.slice(0,IMPORT_ROW_LIMIT).map((item,index)=>{
  const row={_line:index+1};
  for(const key of AGENT_FIELDS)row[key]=item&&typeof item[key]==='string'?item[key]:item&&typeof item[key]==='number'?String(item[key]):'';
  return row;
 });
 return {ok:true,headers:AGENT_FIELDS,rows,truncated:value.items.length>IMPORT_ROW_LIMIT,totalRows:value.items.length};
}
// Form entry helpers. A date may be typed in full or as month/day ("3/1", "3月1日"), meaning the next one coming up.
function parseLooseDate(text,now=new Date()){
 const full=parseImportDate(text);
 if(full)return full;
 const match=/^\s*(\d{1,2})\s*[\/.\-月]\s*(\d{1,2})\s*[日号]?\s*$/.exec(String(text||''));
 if(!match)return '';
 const month=+match[1],day=+match[2],today=localDay(now);
 for(const year of [now.getFullYear(),now.getFullYear()+1]){
  const time=Date.UTC(year,month-1,day);
  if(new Date(time).getUTCMonth()!==month-1)return '';
  if(time/DAY_MS>=today)return isoDay(time/DAY_MS);
 }
 return '';
}
function shiftDate(base,months,now=new Date()){return addMonths(dayNumber(base)!==null?base:isoDay(localDay(now)),months);}
// The cost field is stored as text ("$10.98 / 年"); the form edits it as an amount plus a currency.
function costParts(text){
 const value=String(text||'').trim();
 if(!value||value.length>40)return null;
 const hit=findAmounts(value)[0];
 // Anything besides the amount and a "/ period" tail ("约 100 元左右") stays free text, so it is not rewritten.
 if(!hit||`${value.slice(0,hit.index)}${value.slice(hit.end)}`.replace(/\s*\/\s*[^/]+$/,'').trim())return null;
 return {currency:hit.currency,value:hit.value.replace(/,/g,'')};
}
function formatCostParts(currency,value,cycle){return formatCost({currency,value},cycle);}
// Money (v20). The cost stays the text people read ("$10.98 / 年"); every save also stores what it says as amount (a number) and
// currency (an ISO code), whoever wrote it: the form, an import, AI or an agent. Text that is not a plain amount ("约 100 元左右")
// carries neither and is left out of totals. Rates are per 1 USD; converting never touches the record.
const MAIN_CURRENCIES=['CNY','USD','EUR','GBP','HKD','JPY'];
const FALLBACK_RATES={date:'2026-10-20',source:tr('内置参考汇率'),rates:{USD:1,CNY:6.678,EUR:0.89166,GBP:0.74925,HKD:7.8487,JPY:158.13,SGD:1.2785,AUD:1.4317,CAD:1.4051}};
// {currency, value, months} from a record's cost; months is null when no cycle is known (one-off or unclear), the whole thing null
// when the cost is empty, 未知 or free text.
function costAmount(asset){
 const text=String(asset?.cost||'').trim();if(!text||text==='未知')return null;
 const parts=costParts(text),value=Number(parts?.value);if(!parts||!(value>0))return null;
 const tail=(/\/\s*(.+)$/.exec(text)?.[1]||'').trim();
 const cycle=Object.keys(billingCycles).find(key=>billingCycles[key].suffix===tail)||(tail?textCycle('/'+tail)||textCycle(tail):null)||(billingCycles[asset.cycle]?asset.cycle:'');
 return {currency:parts.currency,value,months:cycle?billingCycles[cycle].months:null};
}
// Keeps amount and currency in step with the cost text; returns whether anything changed.
function syncMoney(asset){
 const money=costAmount(asset),before=`${asset.amount}|${asset.currency}`;
 if(money){asset.amount=money.value;asset.currency=money.currency;}else{delete asset.amount;delete asset.currency;}
 return before!==`${asset.amount}|${asset.currency}`;
}
function convertMoney(value,from,to,rates){
 const r=rates||FALLBACK_RATES.rates;
 if(from===to)return value;
 return r[from]>0&&r[to]>0?value/r[from]*r[to]:null;
}
// One formatter per digit count; building it on every call dominated a render with many converted rows.
const moneyFormats={};
function formatMoney(value,currency){
 const digits=currency==='JPY'||Math.abs(value)>=1000?0:2;
 const text=(moneyFormats[digits]||=new Intl.NumberFormat('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits})).format(Number(value));
 return `${currencyDisplay[currency]??currency+' '}${text}`;
}
// Recurring cost of a set of records in one currency. Hidden and stopped records are not paid for, so they stay out; records with
// no readable amount, no cycle, or a currency without a rate are listed instead of guessed.
// Billing (v21): recurring, one_off, free or unknown. Stored as billingType when someone said so; otherwise read from the cost: a zero
// amount or 免费 is free, an amount with a cycle is recurring, anything else stays unknown (an amount without a cycle is not
// assumed to be one-off — that has to be said).
const BILLING_TYPES=['recurring','one_off','free','unknown'];
const billingLabels={recurring:tr('周期付费'),one_off:tr('一次性'),free:tr('免费'),unknown:tr('未知')};
function isFreeCost(text){
 const value=String(text||'').trim();if(!value)return false;
 if(/^(免费|free)\b/i.test(value)||/^免费/.test(value))return true;
 const bare=value.replace(/\s*\/\s*[^/]+$/,'').replace(/^(?:[A-Z]{3}\s*|HK\$|S\$|A\$|C\$|JP¥|[$¥€£￥])/i,'').replace(/\s*(?:[A-Z]{3}|元|美元|人民币)$/i,'').trim();
 return /^0+(?:\.0+)?$/.test(bare);
}
function billingTypeOf(asset){
 if(BILLING_TYPES.includes(asset?.billingType))return asset.billingType;
 if(isFreeCost(asset?.cost))return 'free';
 return costAmount(asset)?.months?'recurring':'unknown';
}
// Promotion: {start, end, amount, regularAmount, currency}. Between start and end the promo amount is what is paid per cycle;
// after end the regular amount is. settlePromotions writes the regular price into the cost once the promotion is over.
function validPromotion(promo){
 if(!promo||typeof promo!=='object')return null;
 const end=dayNumber(promo.end)!==null?promo.end:'',start=dayNumber(promo.start)!==null?promo.start:'',amount=Number(promo.amount),regular=Number(promo.regularAmount),currency=String(promo.currency||'').toUpperCase();
 if(!end||!(amount>=0)||!(regular>0)||!/^[A-Z]{3}$/.test(currency)||(start&&dayNumber(start)>dayNumber(end)))return null;
 return {...(start?{start}:{}),end,amount:roundMoney(amount),regularAmount:roundMoney(regular),currency,...(promo.settledAt?{settledAt:promo.settledAt}:{})};
}
// What one cycle costs on a given day: {currency, value, months, basis} — basis is 'promotion', 'regular' (promotion over but not
// settled yet), 'free' or 'cost'. null when nothing readable.
function moneyOn(asset,day){
 const own=costAmount(asset),promo=validPromotion(asset?.promotion),months=own?.months||billingCycles[asset?.cycle]?.months||null;
 if(promo&&!promo.settledAt){
  const lo=dayNumber(promo.start)??-Infinity,hi=dayNumber(promo.end);
  if(day>=lo&&day<=hi)return {currency:promo.currency,value:promo.amount,months,basis:'promotion'};
  if(day>hi)return {currency:promo.currency,value:promo.regularAmount,months,basis:'regular'};
 }
 if(billingTypeOf(asset)==='free')return {currency:own?.currency||'',value:0,months,basis:'free'};
 return own?{...own,basis:'cost'}:null;
}
function settlePromotions(assets,now=new Date()){
 const today=localDay(now),changed=[];
 for(const asset of assets||[]){
  const promo=validPromotion(asset.promotion);if(!promo||promo.settledAt||today<=dayNumber(promo.end))continue;
  const cycle=billingCycles[asset.cycle]?asset.cycle:Object.keys(billingCycles).find(key=>billingCycles[key].months===costAmount(asset)?.months)||'';
  const before=asset.cost;asset.cost=formatCost({currency:promo.currency,value:String(promo.regularAmount)},cycle);
  asset.promotion={...promo,settledAt:now.toISOString()};
  noteCostChange(asset,before,'promotion-end',now);changed.push(asset);
 }
 return changed;
}
// Price history: every change of the cost text, with the amounts it read as. Kept on the asset, newest last.
const COST_HISTORY_LIMIT=100;
function noteCostChange(asset,before,source='edit',now=new Date()){
 if(!asset||String(before??'')===String(asset.cost??''))return null;
 const read=text=>{const parts=costParts(text);return parts?{amount:Number(parts.value),currency:parts.currency}:isFreeCost(text)?{amount:0,currency:''}:{amount:null,currency:''};};
 const from=read(before),to=read(asset.cost);
 const entry={at:now.toISOString(),from:String(before??''),to:String(asset.cost??''),amountFrom:from.amount,amountTo:to.amount,currencyFrom:from.currency,currencyTo:to.currency,source:String(source).slice(0,40)};
 asset.costHistory=[...(Array.isArray(asset.costHistory)?asset.costHistory:[]),entry].slice(-COST_HISTORY_LIMIT);
 return entry;
}
// Recurring cost of a set of records in one currency, as of `now` (a running promotion counts at its price). Hidden and stopped
// records are not paid for, so they stay out. Free records, one-off costs (summed apart), amounts without a cycle, unreadable
// text and currencies without a rate are listed instead of guessed.
// One record's part in the recurring totals on `today`: kind monthly (monthly = one month in `currency`), free, oneOff (value = the
// amount converted, null without a rate or an amount), noCycle, unreadable, noRate, or none (no cost written, or 未知).
function costKind(asset,{currency='CNY',rates,today=localDay()}={}){
 const type=billingTypeOf(asset);
 if(type==='free')return {kind:'free'};
 if(!asset.cost||asset.cost==='未知')return {kind:type==='one_off'?'oneOff':'none',value:null};
 const money=moneyOn(asset,today);
 if(!money||!(money.value>=0)||(money.basis==='cost'&&!(money.value>0)))return {kind:'unreadable'};
 if(type==='one_off')return {kind:'oneOff',value:convertMoney(money.value,money.currency,currency,rates),money};
 if(!money.months)return {kind:'noCycle',money};
 const monthly=convertMoney(money.value/money.months,money.currency,currency,rates);
 return monthly===null?{kind:'noRate',money}:{kind:'monthly',monthly,money};
}
function costTotals(assets,{currency='CNY',rates,now=new Date()}={}){
 const items=[],unreadable=[],oneOff=[],noCycle=[],noRate=[],free=[],byType=new Map(),today=localDay(now);let monthly=0,oneOffTotal=0;
 for(const asset of assets||[]){
  if(asset.hiddenAt||asset.stopped)continue;
  const c=costKind(asset,{currency,rates,today});
  if(c.kind==='free')free.push(asset);
  else if(c.kind==='unreadable')unreadable.push(asset);
  else if(c.kind==='oneOff'){oneOff.push(asset);if(c.money){if(c.value===null)noRate.push(asset);else oneOffTotal+=c.value;}}
  else if(c.kind==='noCycle')noCycle.push(asset);
  else if(c.kind==='noRate')noRate.push(asset);
  else if(c.kind==='monthly'){monthly+=c.monthly;items.push({asset,monthly:c.monthly,money:c.money});byType.set(asset.type,(byType.get(asset.type)||0)+c.monthly);}
 }
 items.sort((left,right)=>right.monthly-left.monthly);
 return {currency,monthly,yearly:monthly*12,items,unreadable,oneOff,oneOffTotal,noCycle,noRate,free,byType:[...byType].sort((left,right)=>right[1]-left[1])};
}
// Expected spending between two days: every charge date of each record, priced on that day (promotions and their end, trials
// that turn into charges, manual renewals at today's price). A recurring cost without a date is spread per month and marked.
function costForecast(assets,{from,to,currency='CNY',rates,now=new Date()}={}){
 const lo=dayNumber(from)??localDay(now),hi=dayNumber(to)??dayNumber(addMonths(isoDay(lo),12))-1;
 const items=[],byMonth=new Map(),unreadable=[],noRate=[],noCycle=[];let total=0;
 const add=(asset,date,money,basis)=>{
  const converted=convertMoney(money.value,money.currency,currency,rates);
  if(converted===null){if(!noRate.includes(asset))noRate.push(asset);return;}
  total+=converted;const month=date.slice(0,7);byMonth.set(month,(byMonth.get(month)||0)+converted);
  items.push({id:asset.id,name:asset.name,type:asset.type,date,amount:roundMoney(money.value),currency:money.currency,converted:roundMoney(converted),basis});
 };
 for(const asset of assets||[]){
  if(asset.hiddenAt||asset.stopped)continue;
  const type=billingTypeOf(asset);if(type==='free')continue;
  const months=billingCycles[asset.cycle]?.months||costAmount(asset)?.months||null,dated=dayNumber(asset.date)!==null;
  if(type==='one_off'){if(dated&&dayNumber(asset.date)>=lo&&dayNumber(asset.date)<=hi){const m=moneyOn(asset,dayNumber(asset.date));if(m)add(asset,asset.date,m,'one_off');else unreadable.push(asset);}continue;}
  if(!asset.cost||asset.cost==='未知')continue;
  if(!moneyOn(asset,lo)){unreadable.push(asset);continue;}
  if(!months){noCycle.push(asset);continue;}
  if(dated){
   const anchor={...asset,cycle:Object.keys(billingCycles).find(key=>billingCycles[key].months===months)};
   for(const date of occurrencesBetween(anchor,lo,hi)){const m=moneyOn(asset,dayNumber(date));if(m&&m.value>0)add(asset,date,m,asset.dateKind==='trial'?'trial-ends':m.basis==='promotion'?'promotion':m.basis==='regular'?'promotion-ended':'charge');}
  }else{
   // No date: one share per calendar month in range.
   for(let month=isoDay(lo).slice(0,7);month<=isoDay(hi).slice(0,7);month=addMonths(month+'-01',1).slice(0,7)){const day=Math.max(lo,dayNumber(month+'-01'));const m=moneyOn(asset,day);if(m&&m.value>0)add(asset,isoDay(day),{...m,value:m.value/months},'spread');}
  }
 }
 items.sort((left,right)=>dayNumber(left.date)-dayNumber(right.date)||String(left.name).localeCompare(String(right.name)));
 // Every calendar month in range, in order; a month without a charge is 0 so charts and agents never skip it.
 const allMonths=[];
 for(let month=isoDay(lo).slice(0,7);month<=isoDay(hi).slice(0,7);month=addMonths(month+'-01',1).slice(0,7))allMonths.push({month,total:roundMoney(byMonth.get(month)||0)});
 return {currency,from:isoDay(lo),to:isoDay(hi),total:roundMoney(total),byMonth:allMonths,items,notCounted:{unreadable:unreadable.map(a=>a.id),noCycle:noCycle.map(a=>a.id),noRate:noRate.map(a=>a.id)}};
}
// Best guess of the category from what was typed as the name; '' when it is not clear.
// A repository address (https, without scheme, or git@host:owner/repo.git) on the hosts people use; null for anything else.
const REPO_HOSTS={'github.com':'GitHub','gitlab.com':'GitLab','gitee.com':'Gitee','bitbucket.org':'Bitbucket'};
function parseRepoUrl(text){
 const value=String(text||'').trim(),m=/^(?:https?:\/\/)?(?:www\.)?(github\.com|gitlab\.com|gitee\.com|bitbucket\.org)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob|issues|pulls?|actions|commits?|-)(?:\/.*)?)?\/?(?:[?#].*)?$/i.exec(value)||/^git@(github\.com|gitlab\.com|gitee\.com|bitbucket\.org):([\w.-]+)\/([\w.-]+?)(?:\.git)?$/i.exec(value);
 if(!m)return null;const host=m[1].toLowerCase();return {provider:REPO_HOSTS[host],owner:m[2],name:m[3],url:`https://${host}/${m[2]}/${m[3]}`};
}
function inferTypeFromName(name){
 const text=String(name||'').trim();
 if(!text)return '';
 if(parseRepoUrl(text))return 'repository';
 const ips=parseIps(text);
 if(ips.ips.length&&!ips.invalid.length)return 'server';
 if(/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(text))return 'domain';
 // A web address of a site (not a repository, which is caught above) is read as its domain.
 if(/^https?:\/\//i.test(text)&&domainFromText(text))return 'domain';
 const guess=guessAssetType(text,[]);
 return guess==='subscription'?'':guess;
}
// One typed line ("example.com namecheap 2027-03-01 $11/年") into form fields; whatever is not recognised is left out.
function parseQuickLine(text,now=new Date()){
 let rest=String(text||'').replace(/\s+/g,' ').trim().slice(0,200);
 if(!rest)return null;
 const fill={};
 const amount=findAmounts(rest)[0];
 if(amount){
  const cycle=amount.cycle||textCycle(rest)||'';
  fill.cost=formatCost({currency:amount.currency,value:amount.value.replace(/,/g,'')},cycle);
  if(cycle){fill.cycle=cycle;fill.dateKind='renew';}
  rest=`${rest.slice(0,amount.index)} ${rest.slice(amount.end)}`.replace(/(?:^|\s)(?:\/|per\s|每)\s?(?:mo\b|month|yr\b|year|月|年)\S*/gi,' ');
 }
 const dates=findDates(rest);
 if(dates[0]){
  fill.date=dates[0].value;if(dateKinds[dates[0].kind])fill.dateKind=dates[0].kind;
  rest=`${rest.slice(0,dates[0].index)} ${rest.slice(dates[0].end)}`;
 }else{
  const token=rest.split(' ').find(item=>/^\d{1,2}[\/.\-月]\d{1,2}[日号]?$/.test(item)&&parseLooseDate(item,now));
  if(token){fill.date=parseLooseDate(token,now);rest=rest.replace(token,' ');}
 }
 const tokens=rest.split(/[\s,;，；]+/).filter(Boolean);
 if(!tokens.length)return null;
 const found=tokens.findIndex(item=>inferTypeFromName(item)),index=found>=0?found:0;
 fill.name=tokens.splice(index,1)[0].slice(0,100);
 const type=inferTypeFromName(fill.name)||inferTypeFromName(rest);
 if(type==='domain')fill.name=domainFromText(fill.name)||fill.name;
 if(type)fill.type=type;
 if(tokens.length)fill.provider=tokens.join(' ').slice(0,80);
 return fill;
}
function classifyImportPayload({text='',filename='',mime=''}={}){
 const name=String(filename||'').toLowerCase(),type=String(mime||'').toLowerCase(),body=String(text||'');
 if(/\.(png|jpe?g|webp)$/i.test(name)||/^image\//.test(type))return {kind:'image',filename};
 if(/\.pdf$/i.test(name)||type==='application/pdf')return {kind:'pdf',filename};
 if(/\.eml$/i.test(name)||type==='message/rfc822')return {kind:'eml',filename,text:body};
 // Assetboard's own read-only exports (calendar, payment ledger, handover page) carry too little to rebuild records from;
 // they are named so the import can point at the backup instead of making half-empty or duplicate records.
 const copy=exportCopyKind(name,type,body);if(copy)return {kind:'copy',copy,filename};
 if(/\.csv$/i.test(name)||type==='text/csv'||type==='text/tab-separated-values')return {kind:'csv',filename,text:body};
 if(/\.tsv$/i.test(name))return {kind:'csv',filename,text:body};
 // The agent format is told apart from a board backup by content, so it is read the same however it arrives.
 if(/\.json$/i.test(name)||type==='application/json'){let value=null;try{value=JSON.parse(body);}catch{}return {kind:isAgentImport(value)?'agent':isCfsmBackup(value)?'cfsm':'json',filename,text:body};}
 const trimmed=body.trim();
 if(!trimmed)return {kind:'empty'};
 if(/^[\[{]/.test(trimmed)){
  try{const value=JSON.parse(trimmed);if(isAgentImport(value))return {kind:'agent',filename,text:trimmed};if(isCfsmBackup(value))return {kind:'cfsm',filename,text:trimmed};if(value&&typeof value==='object'&&(Array.isArray(value.assets)||Array.isArray(value.blocks)))return {kind:'json',filename,text:trimmed};}catch{}
 }
 // Nothing but domains or web addresses, two or more: a domain record each (checked before tables, since "a.example,b.example" splits too).
 const list=domainListText(trimmed);if(list)return {kind:'domains',filename,...list};
 if((trimmed.includes('\n')&&(/,|\t|;/.test(trimmed.split(/\n/,1)[0])))||(trimmed.includes('\t')&&trimmed.includes('\n'))){
  const parsed=parseDelimitedText(trimmed);
  if(parsed.ok)return {kind:'csv',filename,text:trimmed,parsed};
 }
 return {kind:'paste',text:trimmed};
}
function exportCopyKind(name,type,body){
 const head=body.replace(/^\ufeff/,'').trimStart().slice(0,400);
 if(/\.ics$/i.test(name)||type==='text/calendar'||/^BEGIN:VCALENDAR/i.test(head))return '日历';
 if(/^(?:付款日期,名称,类别,|Paid on,Name,)/.test(head))return '付款账本';
 if(/\.html?$/i.test(name)||type==='text/html'||/^<!doctype html/i.test(head))return /资产交接清单|Asset handover sheet/.test(body.slice(0,2000))?'交接清单':'网页';
 return '';
}
function findCsvMatch(board,item){
 const key=csvSyncKey(item.type,item.name);
 const byKey=board.assets.find(asset=>assetSyncKey(asset)===key||(asset.source==='csv'&&asset.externalId===item.externalId));
 if(byKey)return byKey;
 return board.assets.find(asset=>asset.type===item.type&&asset.name===item.name&&asset.source!=='demo');
}
function planImport(board,items,{sameName='skip'}={}){
 const added=[],updated=[],collisions=[],skippedDeleted=[],hidden=[],skippedSame=[];
 if(!Array.isArray(board.deletedExternalIds))board={...board,deletedExternalIds:[]};
 for(const item of items||[]){
  const key=csvSyncKey(item.type,item.name);
  if(isBlacklisted(board,key)||isBlacklisted(board,`csv:${item.externalId}`)){skippedDeleted.push({item,key});continue;}
  const existing=findCsvMatch(board,item);
  if(existing){
   if(sameName==='skip'){skippedSame.push({item,assetId:existing.id,name:existing.name,hidden:!!existing.hiddenAt});continue;}
   const target={item,assetId:existing.id,name:existing.name,hidden:!!existing.hiddenAt};
   if(existing.hiddenAt)hidden.push(target);else updated.push(target);
   continue;
  }
  const collision=findNameCollision(board,'csv',item.name,item.type,item.externalId);
  if(collision){
   if(sameName==='skip'){skippedSame.push({item,assetId:collision.id,name:collision.name,hidden:!!collision.hiddenAt});continue;}
   collisions.push({item,assetId:collision.id,name:collision.name,hidden:!!collision.hiddenAt});
   continue;
  }
  added.push({item});
 }
 const conflicts=collisions.length+skippedDeleted.length+hidden.length>0;
 return {added,updated,collisions,skippedDeleted,hidden,skippedSame,conflicts,sameName};
}
function importItemFields(item,syncedAt){
 return {
  name:item.name,type:item.type,provider:item.provider||'',account:item.account||'',purpose:item.purpose||'',
  date:item.date||'',dateKind:item.dateKind||'expire',cycle:item.cycle||'',cost:item.cost||'未知',
  notes:item.notes||'',url:item.url||'',source:'csv',externalId:item.externalId,syncedAt,
  ...(item.region?{region:item.region}:{}),...(item.importedFrom?{importedFrom:item.importedFrom}:{}),
  event:item.date?`${item.date} ${dateKinds[item.dateKind||'expire'].future}`:'日期待补充',art:'generic'
 };
}
function applyImport(board,plan,{restoreKeys=[],applySame=[],applyCollisions=[],now=new Date().toISOString()}={}){
 const next=structuredClone(board);
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 const restore=new Set(restoreKeys);
 if(restore.size)next.deletedExternalIds=next.deletedExternalIds.filter(key=>!restore.has(key));
 const writeNew=entry=>{
  const fields=importItemFields(entry.item,now);
  const id='csv-'+cryptoRandomId();
  next.assets.push({id,createdAt:now,...fields});
  ensureBlock(next,fields.type);
  if(next.cardOrder?.[fields.type]?.length)next.cardOrder[fields.type].unshift(id);
 };
 const writeUpdate=(assetId,item)=>{
  const asset=next.assets.find(a=>a.id===assetId);if(!asset)return;
  const fields=importItemFields(item,now);
  Object.assign(asset,{name:fields.name,provider:fields.provider,account:fields.account,purpose:fields.purpose||asset.purpose,date:fields.date||asset.date,dateKind:fields.dateKind,cycle:fields.cycle||asset.cycle,cost:fields.cost==='未知'?asset.cost:fields.cost,notes:fields.notes||asset.notes,url:fields.url||asset.url,source:'csv',externalId:fields.externalId,syncedAt:now,updatedAt:now,event:fields.event});
  if(fields.region)asset.region=fields.region;
  if(fields.importedFrom)asset.importedFrom=fields.importedFrom;
  // Keep hiddenAt untouched.
  ensureBlock(next,asset.type);
 };
 for(const entry of plan.added||[])writeNew(entry);
 for(const entry of plan.updated||[])writeUpdate(entry.assetId,entry.item);
 for(const entry of plan.hidden||[])writeUpdate(entry.assetId,entry.item);
 for(const key of applySame){const entry=(plan.skippedSame||[]).find(row=>row.assetId===key||row.item.externalId===key);if(entry)writeUpdate(entry.assetId,entry.item);}
 for(const key of applyCollisions){const entry=(plan.collisions||[]).find(row=>row.assetId===key);if(entry)writeUpdate(entry.assetId,entry.item);}
 for(const entry of plan.skippedDeleted||[]){
  if(!restore.has(entry.key))continue;
  writeNew(entry);
 }
 return next;
}
function cryptoRandomId(){
 if(typeof crypto!=='undefined'&&crypto.randomUUID)return crypto.randomUUID();
 return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return (c==='x'?r:(r&0x3|0x8)).toString(16);});
}
// A deleted manual record leaves a tombstone {id, at} (synced ones are remembered in deletedExternalIds), so restoring an older backup
// keeps it deleted. The newest TOMBSTONE_LIMIT are kept.
const TOMBSTONE_LIMIT=500;
function cleanTombstones(list){
 const newest=new Map();
 for(const t of Array.isArray(list)?list:[]){const time=Date.parse(t?.at||'');if(typeof t?.id!=='string'||!t.id||!Number.isFinite(time))continue;if(!newest.has(t.id)||Date.parse(newest.get(t.id).at)<time)newest.set(t.id,{id:t.id,at:t.at});}
 return [...newest.values()].sort((left,right)=>Date.parse(left.at)-Date.parse(right.at)).slice(-TOMBSTONE_LIMIT);
}
function addTombstone(board,id,at=new Date().toISOString()){if(!board||!id)return;board.deletedRecords=cleanTombstones([...(board.deletedRecords||[]).filter(t=>t?.id!==id),{id,at}]);}
// Board settings travel with the backup: what each may hold, and how a merge combines the local value with the backup's. A merge fills
// what the local board leaves unset (a new Mac) and keeps what it has set; the day pending charges are asked from keeps the earlier one,
// and icon sites are combined with the local choice winning.
const BOARD_SETTINGS={
 autoIcons:{valid:v=>v===false},
 rdapAuto:{valid:v=>v===true},
 rdapAsked:{valid:v=>v===true},
 iconSites:{valid:v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.values(v).every(x=>typeof x==='string'),merge:(local,backup)=>({...backup,...local})},
 paymentsSince:{valid:v=>typeof v==='string'&&dayNumber(v)!==null,merge:(local,backup)=>dayNumber(backup)<dayNumber(local)?backup:local},
 // Each project's revenue: a merge adds the projects the local board has nothing for and keeps the local ones.
 projects:{valid:v=>Object.keys(cleanProjectMeta(v)).length>0,clean:cleanProjectMeta,merge:(local,backup)=>({...cleanProjectMeta(backup),...cleanProjectMeta(local)})}
};
function backupSettings(value){const out={};for(const [key,rule] of Object.entries(BOARD_SETTINGS))if(value&&rule.valid(value[key]))out[key]=rule.clean?rule.clean(value[key]):value[key];return out;}
function stableValue(value){return Array.isArray(value)?value.map(stableValue):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,stableValue(value[key])])):value;}
function sameValue(left,right){return JSON.stringify(stableValue(left))===JSON.stringify(stableValue(right));}
// The settings a merge changes: {key: new value}.
function mergeBoardSettings(current,board){
 const out={};
 for(const [key,rule] of Object.entries(BOARD_SETTINGS)){
  if(!(key in board))continue;
  const local=current?.[key],value=local===undefined?board[key]:rule.merge?rule.merge(local,board[key]):local;
  if(!sameValue(value,local))out[key]=value;
 }
 return out;
}
function parseBoardBackup(text){
 let value;
 try{value=typeof text==='string'?JSON.parse(text):text;}catch{return {ok:false,error:tr('不是有效的 JSON')};}
 if(!value||typeof value!=='object'||Array.isArray(value))return {ok:false,error:tr('备份需要是对象')};
 if(!Array.isArray(value.assets)||!Array.isArray(value.blocks))return {ok:false,error:tr('备份缺少 assets 或 blocks')};
 if(value.blocks.some(block=>!block||typeof block.id!=='string'))return {ok:false,error:tr('区块格式无效')};
 if(value.assets.some(asset=>!asset||typeof asset.id!=='string'||typeof asset.name!=='string'||typeof asset.type!=='string'))return {ok:false,error:tr('资产格式无效')};
 const exportedAt=typeof value.exportedAt==='string'&&Number.isFinite(Date.parse(value.exportedAt))?value.exportedAt:'';
 return {ok:true,exportedAt,board:{blocks:value.blocks.map(block=>({id:block.id,folded:!!block.folded})),assets:value.assets,deletedExternalIds:Array.isArray(value.deletedExternalIds)?value.deletedExternalIds:[],deletedRecords:cleanTombstones(value.deletedRecords),evidenceDecisions:value.evidenceDecisions&&typeof value.evidenceDecisions==='object'?value.evidenceDecisions:{},cardOrder:value.cardOrder&&typeof value.cardOrder==='object'?value.cardOrder:{},...(Array.isArray(value.views)?{views:value.views}:{}),theme:value.theme,...backupSettings(value)}};
}
// Restoring a backup always goes through the preview. Merge compares each record with the local one by editedTime: the backup's copy
// is taken by default only when it is newer (`updated`); a newer or equally old local copy stays (`newerLocal`); identical ones are
// `same`. A record missing locally comes back (`added`) unless it was deleted after the backup's copy (a tombstone newer than it) or is
// a deleted synced record (`skippedDeleted`, restorable). Replace makes the board the backup's and lists the local records it drops (`removed`).
function planBoardBackup(current,backup,{mode='merge'}={}){
 if(!backup?.ok)return {ok:false,error:backup?.error||tr('无效备份'),conflicts:true};
 const local=new Map(current.assets.map(a=>[a.id,a])),exportedAt=backup.exportedAt||'';
 const base={ok:true,mode,preview:true,conflicts:true,collisions:[],hidden:[],skippedSame:[],board:backup.board,exportedAt};
 const row=(asset,mine)=>({item:asset,assetId:asset.id,name:asset.name,hidden:!!mine?.hiddenAt,localAt:editedTime(mine),backupAt:editedTime(asset)});
 if(mode==='replace'){
  const ids=new Set(backup.board.assets.map(a=>a.id)),settings={};
  for(const key of Object.keys(BOARD_SETTINGS))if(!sameValue(backup.board[key],current[key])&&!(key==='paymentsSince'&&backup.board[key]===undefined))settings[key]=backup.board[key];
  return {...base,added:backup.board.assets.filter(a=>!local.has(a.id)).map(asset=>({item:asset})),updated:backup.board.assets.filter(a=>local.has(a.id)).map(a=>row(a,local.get(a.id))),newerLocal:[],same:[],skippedDeleted:[],
   removed:current.assets.filter(a=>!ids.has(a.id)).map(a=>({assetId:a.id,name:a.name,type:a.type,localAt:editedTime(a)})),settings};
 }
 const added=[],updated=[],newerLocal=[],same=[],skippedDeleted=[];
 const deleted=new Set(current.deletedExternalIds||[]),stones=new Map(cleanTombstones(current.deletedRecords).map(t=>[t.id,t.at]));
 for(const asset of backup.board.assets){
  const key=assetSyncKey(asset),mine=local.get(asset.id);
  if(!mine&&(deleted.has(asset.id)||(key&&deleted.has(key)))){skippedDeleted.push({item:asset,key:key||asset.id});continue;}
  if(!mine){const gone=stones.get(asset.id);if(gone&&Date.parse(gone)>editedTime(asset))skippedDeleted.push({item:asset,key:asset.id,deletedAt:gone,backupAt:editedTime(asset)});else added.push({item:asset});continue;}
  const entry=row(asset,mine);
  if(sameValue(asset,mine))same.push(entry);else if(entry.backupAt>entry.localAt)updated.push(entry);else newerLocal.push(entry);
 }
 return {...base,added,updated,newerLocal,same,skippedDeleted,removed:[],settings:mergeBoardSettings(current,backup.board)};
}
// After a merge a link can be held by one side only (one copy came from the backup, the other is local): the side changed last decides,
// since linking and unlinking stamp both. Only pairs that touch a record the merge wrote are settled.
function settleLinks(assets,changed){
 const byId=new Map(assets.map(a=>[a.id,a])),add=[],drop=[];
 for(const a of assets)for(const id of Array.isArray(a.links)?a.links:[]){
  const b=byId.get(id);if(!b||(Array.isArray(b.links)&&b.links.includes(a.id))||!(changed.has(a.id)||changed.has(b.id)))continue;
  if(editedTime(b)>editedTime(a))drop.push([a,id]);else add.push([b,a.id]);
 }
 for(const [a,id] of drop){a.links=a.links.filter(x=>x!==id);dropLinkMeta(a,id);}
 for(const [b,id] of add)b.links=[...(Array.isArray(b.links)?b.links:[]),id];
}
// `take`: ids whose backup copy replaces the local one (default: the rows where the backup is newer). `restoreKeys`: skipped deleted rows to bring back.
function applyBoardBackup(current,plan,{restoreKeys=[],take}={}){
 if(plan.mode==='replace'){
  const next=structuredClone(plan.board);
  if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
  if(!next.deletedRecords?.length)delete next.deletedRecords;
  if(next.paymentsSince===undefined&&current.paymentsSince)next.paymentsSince=current.paymentsSince;
  // Pending requests from external tools belong to this Mac, not to the backup.
  if(current.agentActions)next.agentActions=structuredClone(current.agentActions);
  return next;
 }
 const next=structuredClone(current);
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 const restore=new Set(restoreKeys),taken=new Set(take||(plan.updated||[]).map(row=>row.assetId)),changed=new Set();
 if(restore.size)next.deletedExternalIds=next.deletedExternalIds.filter(key=>!restore.has(key));
 const index=new Map(next.assets.map((asset,i)=>[asset.id,i]));
 for(const entry of [...(plan.updated||[]),...(plan.newerLocal||[])]){
  if(!taken.has(entry.assetId)||!index.has(entry.assetId))continue;
  const i=index.get(entry.assetId),mine=next.assets[i],copy=structuredClone(entry.item);
  for(const key of ['iconData','siteIcon','siteIconHost'])if(!copy[key]&&mine[key])copy[key]=mine[key];
  next.assets[i]=copy;changed.add(copy.id);ensureBlock(next,copy.type);
 }
 const push=item=>{if(index.has(item.id))return;next.assets.push(structuredClone(item));index.set(item.id,next.assets.length-1);changed.add(item.id);ensureBlock(next,item.type);};
 for(const entry of plan.added||[])push(entry.item);
 for(const entry of plan.skippedDeleted||[])if(restore.has(entry.key))push(entry.item);
 for(const [key,value] of Object.entries(plan.settings||{}))next[key]=value;
 const present=new Set(next.assets.map(a=>a.id));
 next.deletedRecords=cleanTombstones([...(next.deletedRecords||[]),...(plan.board.deletedRecords||[])].filter(t=>!present.has(t?.id)));
 if(!next.deletedRecords.length)delete next.deletedRecords;
 settleLinks(next.assets,changed);
 if(plan.board.evidenceDecisions)next.evidenceDecisions={...(next.evidenceDecisions||{}),...plan.board.evidenceDecisions};
 if(plan.board.cardOrder)next.cardOrder={...(next.cardOrder||{}),...plan.board.cardOrder};
 // A restore adds the backup's 组合视图 the board does not have (by id); the board's own stay as they are.
 if(Array.isArray(plan.board.views)){const have=new Set((next.views||[]).map(v=>v?.id));const add=plan.board.views.filter(v=>v&&!have.has(v.id));if(add.length)next.views=[...(next.views||[]),...add];}
 for(const key of plan.board.deletedExternalIds||[])if(!restore.has(key)&&!next.deletedExternalIds.includes(key))next.deletedExternalIds.push(key);
 return next;
}
// What a restore wrote, for its toast; replace counts against the board it replaced.
function backupCounts(plan,{restoreKeys=[],take}={}){
 if(plan.mode==='replace')return {added:(plan.added||[]).length,updated:(plan.updated||[]).length,restored:0,removed:(plan.removed||[]).length,kept:0};
 const taken=new Set(take||(plan.updated||[]).map(row=>row.assetId)),restore=new Set(restoreKeys),rows=[...(plan.updated||[]),...(plan.newerLocal||[])];
 const updated=rows.filter(row=>taken.has(row.assetId)).length;
 return {added:(plan.added||[]).length,updated,restored:(plan.skippedDeleted||[]).filter(row=>restore.has(row.key)).length,removed:0,kept:rows.length-updated};
}
function demoImportSampleCsv(){
 return ['名称,类别,平台,到期日,费用,备注','sample-studio.com,域名,Namecheap,2026-10-21,$10.98 / 年,演示用域名','demo-box-tokyo,服务器,Example VPS,2026-11-04,$6.00 / 月,演示用服务器','Example Notes Pro,订阅与工具,Example Notes,2026-11-06,$8.00 / 月,演示用订阅'].join('\n');
}

// Renewals and payments (v21). A payment is what was actually paid for one due date and lives on the asset:
// {id, paidOn, amount, currency, months, covers, via, status}. status 'missed' records that an expected charge did not happen and
// never counts as spending. Charges on recurring dates still roll by themselves; confirming them only adds the record.
// CONFIRM_DAYS is how far back automatic charges are asked about; RENEWAL_GRACE_DAYS is the gTLD auto-renew grace, used for a missed
// renewal when the provider has no published rule.
const PAYMENT_LIMIT=240,CONFIRM_DAYS=45,RENEWAL_GRACE_DAYS=45,RENEWABLE_KINDS=['expire','renew','keep'];
let paymentSequence=0;
function paymentId(){return `pay-${Date.now().toString(36)}-${(++paymentSequence).toString(36)}${Math.random().toString(36).slice(2,6)}`;}
function paymentList(asset){return Array.isArray(asset?.payments)?asset.payments.filter(p=>p&&dayNumber(p.paidOn)!==null):[];}
function paidPayments(asset){return paymentList(asset).filter(p=>p.status!=='missed'&&Number(p.amount)>0&&/^[A-Z]{3}$/.test(p.currency||''));}
function lastPayment(asset){return paidPayments(asset).sort((left,right)=>dayNumber(right.paidOn)-dayNumber(left.paidOn))[0]||null;}
function roundMoney(value){return Math.round(Number(value)*100)/100;}
function recordPayment(asset,{paidOn,amount=0,currency='',months=null,covers='',via='manual',status='paid',note=''}){
 if(!asset||dayNumber(paidOn)===null)return null;
 const value=roundMoney(amount);
 if(status!=='missed'&&!(value>0&&/^[A-Z]{3}$/.test(currency)))return null;
 const payment={id:paymentId(),paidOn,amount:status==='missed'?0:value,currency:status==='missed'?'':currency,months:Number(months)>0?Number(months):null,covers:dayNumber(covers)!==null?covers:'',via,status:status==='missed'?'missed':'paid',...(note?{note:String(note).slice(0,200)}:{})};
 const list=paymentList(asset).filter(p=>!(payment.covers&&p.covers===payment.covers));
 list.push(payment);
 list.sort((left,right)=>dayNumber(left.paidOn)-dayNumber(right.paidOn)||String(left.covers).localeCompare(String(right.covers)));
 asset.payments=list.slice(-PAYMENT_LIMIT);settleCreditExpiry(asset);touchAsset(asset);
 return payment;
}
function removePayment(asset,id){const before=paymentList(asset).length;asset.payments=paymentList(asset).filter(p=>p.id!==id);if(!asset.payments.length)delete asset.payments;settleCreditExpiry(asset);const changed=before!==(asset.payments?.length||0);if(changed)touchAsset(asset);return changed;}
// Prepaid API credit runs out a year after it was bought and cannot be extended (research A1, A4: OpenAI and Anthropic say so in their
// terms, OpenRouter may expire it after 365 days). A prepaid (not recurring) AI record of one of these keeps its date at the newest
// purchase + 365 days, as an expiry, while that date is one this rule set (creditExpiry); a date someone typed is left alone. For
// OpenAI and Anthropic the name must say it is the API, so a ChatGPT or Claude plan with no cycle yet does not get one.
const CREDIT_RULES=[{match:/openrouter/i,days:365},{match:/openai|anthropic/i,need:/api|credit|额度|platform|console/i,days:365}];
function creditRule(asset){
 if(asset?.type!=='ai'||billingTypeOf(asset)==='recurring')return null;
 const text=`${asset.provider||''} ${asset.name||''} ${asset.purpose||''}`;
 return CREDIT_RULES.find(r=>r.match.test(text)&&(!r.need||r.need.test(text)))||null;
}
function settleCreditExpiry(asset){
 const rule=creditRule(asset);if(!rule||(asset.date&&!asset.creditExpiry))return false;
 const last=lastPayment(asset);
 if(!last){if(!asset.creditExpiry)return false;delete asset.date;delete asset.creditExpiry;return true;}
 Object.assign(asset,{date:isoDay(dayNumber(last.paidOn)+rule.days),dateKind:'expire',cycle:'',creditExpiry:true});return true;
}
// Due dates of a recurring record between two day numbers (inclusive), counted from its anchor.
function occurrencesBetween(asset,from,to){
 const start=dayNumber(asset?.date),months=billingCycles[asset?.cycle]?.months;
 if(start===null||from>to)return [];
 if(!months)return start>=from&&start<=to?[asset.date]:[];
 const out=[];
 for(let step=0;step<=1200;step++){const value=step?addMonths(asset.date,months*step):asset.date,day=dayNumber(value);if(day>to)break;if(day>=from)out.push(value);}
 return out;
}
function createdDay(asset){const time=Date.parse(asset?.createdAt||'');return Number.isNaN(time)?null:localDay(new Date(time));}
// Automatic charges whose day has come and that nobody has confirmed yet: the last CONFIRM_DAYS days, never before `since`
// (when payments arrived) or before the record existed, so an old board does not wake up to a pile of questions.
function pendingCharges(assets,{now=new Date(),since=''}={}){
 const today=localDay(now),floor=Math.max(today-CONFIRM_DAYS+1,dayNumber(since)??-Infinity),out=[];
 for(const asset of assets||[]){
  if(asset.hiddenAt||asset.stopped||asset.dateKind!=='renew'||!billingCycles[asset.cycle])continue;
  const answered=new Set(paymentList(asset).map(p=>p.covers).filter(Boolean)),from=Math.max(floor,createdDay(asset)??-Infinity);
  for(const due of occurrencesBetween(asset,from,today))if(!answered.has(due))out.push({asset,due,days:today-dayNumber(due),money:moneyOn(asset,dayNumber(due))});
 }
 return out.sort((left,right)=>dayNumber(left.due)-dayNumber(right.due)||String(left.asset.name).localeCompare(String(right.asset.name)));
}
// Repeating expiries and keep-alive deadlines whose day has passed and nobody has confirmed: renewals fail silently (a stopped card,
// notices going to an old address) and a keep-alive only counts when it was done, so the date does not just roll on as if it worked.
// Asked from the day after until answered, never about a date before `since` or before the record existed. Within the registrar's
// grace (renewalGrace) the question counts as due soon; past it, unanswered, the record counts as expired (`overdue`).
function renewalGrace(asset){return lifecycleRule(asset)?.stages[0]?.to||RENEWAL_GRACE_DAYS;}
function pendingRenewals(assets,{now=new Date(),since=''}={}){
 const today=localDay(now),floor=dayNumber(since)??-Infinity,out=[];
 for(const asset of assets||[]){
  if(asset.hiddenAt||asset.stopped||!needsConfirm(asset))continue;
  const answered=new Set(paymentList(asset).map(p=>p.covers).filter(Boolean)),from=Math.max(floor,createdDay(asset)??-Infinity);
  const due=occurrencesBetween(asset,from,today-1).filter(day=>!answered.has(day)).pop();
  if(!due)continue;
  const days=today-dayNumber(due),grace=renewalGrace(asset);
  out.push({asset,due,days,grace,overdue:days>grace,kind:asset.dateKind==='keep'?'keep':'expire',money:moneyOn(asset,dayNumber(due))});
 }
 return out.sort((left,right)=>dayNumber(left.due)-dayNumber(right.due)||String(left.asset.name).localeCompare(String(right.asset.name)));
}
// The answer to pendingRenewals. Renewed (or kept alive): the date moves to the next term from the due date, and the price is written
// down when it is known. Not renewed: it stops repeating and keeps the date it ran out on, so it shows as expired and the after-expiry
// reminders start.
function confirmRenewal(asset,due,{renewed=true,now=new Date()}={}){
 const months=billingCycles[asset?.cycle]?.months;
 if(!months||dayNumber(due)===null)return null;
 if(renewed){
  const payment=moneyOn(asset,dayNumber(due))?.value>0?confirmCharge(asset,due,{now}):null;
  asset.date=addMonths(due,months);touchAsset(asset,now);delete asset.registryPhase;
  return {renewed:true,date:asset.date,payment};
 }
 asset.date=due;asset.cycle='';touchAsset(asset,now);
 return {renewed:false,date:due,payment:null};
}
// A card's next month and recent trouble: the automatic charges due on what it pays for within `days`, and the charges marked as not
// taken in the last 60 days (a stopped or refused card shows up here before the expiry date does).
function cardOutlook(assets,card,{now=new Date(),days=30}={}){
 const today=localDay(now),upcoming=[],missed=[];
 for(const asset of linkImpact(assets,card)){
  if(asset.stopped)continue;
  if(asset.dateKind==='renew'||needsConfirm(asset)&&asset.dateKind!=='keep')for(const due of occurrencesBetween(asset,today,today+days))upcoming.push({asset,due,money:moneyOn(asset,dayNumber(due))});
  for(const payment of paymentList(asset))if(payment.status==='missed'&&today-dayNumber(payment.paidOn)<=60)missed.push({asset,payment});
 }
 const totals=new Map();
 for(const {money} of upcoming)if(money?.value>0)totals.set(money.currency,roundMoney((totals.get(money.currency)||0)+money.value));
 upcoming.sort((left,right)=>dayNumber(left.due)-dayNumber(right.due));
 return {upcoming,missed,totals:[...totals.entries()]};
}
function monthsBetween(from,to){
 const a=dayNumber(from),b=dayNumber(to);if(a===null||b===null||b<=a)return null;
 const [y1,m1]=from.split('-').map(Number),[y2,m2]=to.split('-').map(Number);let months=(y2-y1)*12+m2-m1;
 if(addMonths(from,months)!==to&&dayNumber(addMonths(from,months))>b)months--;
 return months>0?months:null;
}
// The date a renewal starts from: the next due date for a recurring record, the stored date otherwise (even when it has passed).
function renewBase(asset,now=new Date()){
 if(dayNumber(asset?.date)===null)return '';
 return billingCycles[asset.cycle]?nextOccurrence(asset.date,asset.cycle,localDay(now))||asset.date:asset.date;
}
function canRenew(asset){return !!asset&&!asset.hiddenAt&&dayNumber(asset.date)!==null&&RENEWABLE_KINDS.includes(asset.dateKind||'expire');}
// Choices offered by 已续费: the record's own cycle first, then the usual longer terms. An expired one-off renews from its old date
// (registrars count from the expiry, not from the day you pay); the person can still type any date.
function renewOptions(asset,now=new Date()){
 const base=renewBase(asset,now);if(!base)return {base:'',options:[]};
 const steps={monthly:[1,3,12],quarterly:[3,6,12],halfyearly:[6,12,24],yearly:[12,24,36,60]}[asset.cycle]||[12,24,36,1];
 const label=months=>months%12===0?tr('{n} 年',{n:months/12}):tr('{n} 个月',{n:months});
 return {base,options:steps.map(months=>({months,label:label(months),until:addMonths(base,months)}))};
}
// Cost text for what was paid, when it covers exactly one cycle of the record (or a year for one without a cycle).
function costFromPayment(asset,{amount,currency,months}){
 const value=roundMoney(amount);if(!(value>0)||!/^[A-Z]{3}$/.test(currency||''))return '';
 const cycle=billingCycles[asset?.cycle]?asset.cycle:Object.keys(billingCycles).find(key=>billingCycles[key].months===months)||'';
 if(!cycle||billingCycles[cycle].months!==months)return '';
 return formatCost({currency,value:String(value)},cycle);
}
// 已续费: move the date to `until`, write the payment and, when asked, the new price. Returns the payment (null when nothing was paid).
function renewAsset(asset,{until,paidOn,amount=0,currency='',updateCost=false,via='renew',now=new Date()}){
 const base=renewBase(asset,now);
 if(dayNumber(until)===null||(base&&dayNumber(until)<=dayNumber(base)))return {ok:false,error:tr('新的日期要晚于现在的日期')};
 const months=base?monthsBetween(base,until):null,payment=Number(amount)>0?recordPayment(asset,{paidOn:paidOn||isoDay(localDay(now)),amount,currency,months,covers:base,via}):null;
 if(Number(amount)>0&&!payment)return {ok:false,error:tr('金额或币种不对')};
 asset.date=until;asset.dateKind=RENEWABLE_KINDS.includes(asset.dateKind)?asset.dateKind:'expire';
 asset.event=`${until} ${dateKinds[asset.dateKind].future}`;
 let costChanged=false;
 if(updateCost&&payment){const cost=costFromPayment(asset,payment),own=costAmount(asset);if(cost&&!(own&&own.value===payment.amount&&own.currency===payment.currency&&own.months===payment.months)){asset.cost=cost;costChanged=true;}}
 touchAsset(asset,now);delete asset.warn;
 return {ok:true,payment,base,months,costChanged};
}
// One automatic charge confirmed as paid (amount defaults to the record's cost) or as not taken.
function confirmCharge(asset,due,{amount,currency,paidOn,missed=false,now=new Date()}={}){
 if(missed)return recordPayment(asset,{paidOn:paidOn||isoDay(localDay(now)),covers:due,via:'confirm',status:'missed'});
 const own=moneyOn(asset,dayNumber(due)??localDay(now)),value=amount??own?.value,code=currency||own?.currency;
 const payment=recordPayment(asset,{paidOn:paidOn||due,amount:value,currency:code,months:billingCycles[asset.cycle]?.months||own?.months||null,covers:due,via:'confirm'});
 if(payment)touchAsset(asset,now);
 return payment;
}
// The price moved: today's cost against the last payment, or (when the cost was already updated) the last payment against the one
// before. Compared per month and only in one currency; null when nothing comparable moved by at least 1%.
function priceChange(asset){
 const paid=paidPayments(asset).filter(p=>p.months).sort((left,right)=>dayNumber(left.paidOn)-dayNumber(right.paidOn)),own=costAmount(asset);
 const compare=(before,after,months,currency)=>{const pct=(after-before)/before;return Math.abs(pct)>=.01?{before:roundMoney(before),after:roundMoney(after),months,currency,pct,up:pct>0}:null;};
 const last=paid.at(-1),prev=paid.at(-2);
 if(last&&own?.months&&own.currency===last.currency){const change=compare(last.amount/last.months*own.months,own.value,own.months,own.currency);if(change)return {...change,since:last.paidOn,basis:'cost'};}
 if(last&&prev&&prev.currency===last.currency){const change=compare(prev.amount/prev.months*last.months,last.amount,last.months,last.currency);if(change)return {...change,since:prev.paidOn,basis:'payments'};}
 return null;
}
// Totals of what was paid, by currency, within [from, to] (ISO days, inclusive).
function paidTotals(assets,{from='',to=''}={}){
 const lo=dayNumber(from)??-Infinity,hi=dayNumber(to)??Infinity,totals=new Map();let count=0;
 for(const asset of assets||[])for(const p of paidPayments(asset)){const day=dayNumber(p.paidOn);if(day<lo||day>hi)continue;count++;totals.set(p.currency,roundMoney((totals.get(p.currency)||0)+p.amount));}
 return {count,byCurrency:[...totals].sort((left,right)=>right[1]-left[1])};
}
// The ledger: every payment in a period, oldest first, ready for a spreadsheet.
function ledgerRows(assets,{from='',to='',typeName=type=>type}={}){
 const lo=dayNumber(from)??-Infinity,hi=dayNumber(to)??Infinity,rows=[];
 for(const asset of assets||[])for(const p of paidPayments(asset)){const day=dayNumber(p.paidOn);if(day<lo||day>hi)continue;rows.push({date:p.paidOn,name:asset.name,type:typeName(asset.type),provider:asset.provider==='平台待补充'?'':asset.provider||'',project:projectsOf(asset).join(' / '),amount:p.amount,currency:p.currency,months:p.months||'',covers:p.covers||'',note:p.note||'',id:asset.id});}
 return rows.sort((left,right)=>dayNumber(left.date)-dayNumber(right.date)||String(left.name).localeCompare(String(right.name)));
}
// Spreadsheet-safe CSV: quoted when needed, and a leading = + - @ is defused so a name never runs as a formula.
function csvCell(value){let text=String(value??'');if(/^[=+\-@\t\r]/.test(text))text="'"+text;return /[",\n\r]/.test(text)?`"${text.replace(/"/g,'""')}"`:text;}
function ledgerCsv(rows,{converted=null}={}){
 const head=[tr('付款日期'),tr('名称'),tr('类别'),tr('平台'),tr('项目'),tr('金额'),tr('币种'),tr('覆盖月数'),tr('对应到期日'),tr('备注'),...(converted?[tr('折合 {currency}',{currency:converted.currency})]:[])];
 const line=r=>[r.date,r.name,r.type,r.provider,r.project,r.amount.toFixed(r.currency==='JPY'?0:2),r.currency,r.months,r.covers,r.note,...(converted?[(()=>{const v=convertMoney(r.amount,r.currency,converted.currency,converted.rates);return v===null?'':v.toFixed(2);})()]:[])].map(csvCell).join(',');
 return '\ufeff'+[head.map(csvCell).join(','),...rows.map(line)].join('\r\n')+'\r\n';
}

// Projects (v21): a free-text label that ties a side project's domain, repo, hosting and subscriptions together.
// One record can serve several projects (a Supabase account or a shared server behind two side projects): `project` is then a list,
// one name stays a plain string. projectsOf reads either; setProjects writes the shortest form and drops the field when empty.
const PROJECT_LIMIT=40,PROJECTS_PER_ASSET=8;
function cleanProject(value){return String(value??'').replace(/\s+/g,' ').trim().slice(0,PROJECT_LIMIT);}
function projectsOf(asset){const raw=asset?.project,list=Array.isArray(raw)?raw:[raw];return [...new Set(list.map(cleanProject).filter(Boolean))].slice(0,PROJECTS_PER_ASSET);}
function parseProjects(value){return [...new Set((Array.isArray(value)?value:String(value??'').split(/[,，、;；\n]/)).map(cleanProject).filter(Boolean))].slice(0,PROJECTS_PER_ASSET);}
function setProjects(asset,list){const names=parseProjects(list);if(!asset)return names;if(!names.length)delete asset.project;else asset.project=names.length===1?names[0]:names;pruneProjectShares(asset);return names;}
// Renaming a project renames it on every record; a name another project has merges the two. A name holds no list separator.
// With `projects` (state.projects) the project's own facts move too: into an empty name, or added to the same currency's revenue;
// two currencies are both converted with `rates` and stored as one sum in PROJECT_CURRENCY; without a rate for one of them the
// moved revenue stays under the old name rather than being dropped.
function projectNameOk(name){const n=cleanProject(name);return !!n&&!/[,，、;；]/.test(n);}
function renameProject(assets,from,to,now=new Date(),projects=null,rates=undefined){
 const old=cleanProject(from),next=cleanProject(to);if(!old||!projectNameOk(next)||old===next)return 0;
 let n=0;
 for(const a of assets||[]){
  const names=projectsOf(a);if(!names.includes(old))continue;
  const shares=a.projectShares&&typeof a.projectShares==='object'?Object.entries(a.projectShares).reduce((out,[k,v])=>{const key=cleanProject(k)===old?next:cleanProject(k);out[key]=(out[key]||0)+Number(v);return out;},{}):null;
  setProjects(a,names.map(x=>x===old?next:x));if(shares&&projectsOf(a).length>1){a.projectShares=shares;pruneProjectShares(a);}
  touchAsset(a,now);n++;
 }
 if(projects&&typeof projects==='object'&&Object.hasOwn(projects,old)){
  const mine=cleanProjectMeta({[old]:projects[old]})[old],theirs=cleanProjectMeta({[next]:projects[next]})[next];
  if(mine&&theirs&&mine.revenue.currency!==theirs.revenue.currency){
   const sum=[mine,theirs].map(m=>convertMoney(m.revenue.amount,m.revenue.currency,PROJECT_CURRENCY,rates));
   if(sum.includes(null))return n;
   projects[next]={...theirs,revenue:{amount:roundMoney(sum[0]+sum[1]),currency:PROJECT_CURRENCY}};
  }
  else if(mine)projects[next]=theirs?{...theirs,revenue:{amount:roundMoney(theirs.revenue.amount+mine.revenue.amount),currency:theirs.revenue.currency}}:mine;
  delete projects[old];
 }
 return n;
}
function inProject(asset,name){const want=cleanProject(name);return !!want&&projectsOf(asset).includes(want);}
function projectNames(assets){
 const counts=new Map();
 for(const asset of assets||[])if(!asset.hiddenAt)for(const name of projectsOf(asset))counts.set(name,(counts.get(name)||0)+1);
 return [...counts].sort((left,right)=>right[1]-left[1]||left[0].localeCompare(right[0])).map(([name,count])=>({name,count}));
}
function projectAssets(assets,name){return (assets||[]).filter(asset=>!asset.hiddenAt&&inProject(asset,name));}
const KEEP_ON_SHUTDOWN=['bankcard','phone','appleid','google','device'];
// 关停清单: what to do for each record of a project, the last day it still saves money, and what else still depends on it.
function shutdownPlan(assets,name,{now=new Date(),currency='CNY',rates}={}){
 const today=localDay(now),own=projectAssets(assets,name),ids=new Set(own.map(asset=>asset.id)),steps=[],kept=[],staying=[];
 for(const asset of own){
  if(KEEP_ON_SHUTDOWN.includes(asset.type)){kept.push(asset);continue;}
  // Still serving another project: it stays, only this project's label comes off.
  const others=projectsOf(asset).filter(other=>other!==cleanProject(name));
  if(others.length){staying.push({asset,projects:others});continue;}
  const status=assetDateStatus(asset,now),auto=asset.dateKind==='renew'||!!billingCycles[asset.cycle];
  const domainStep=auto?tr('关掉自动续费，或转出给别人'):tr('不再续费，或转出给别人');
  const action={domain:asset.icp?tr('先注销备案，然后{step}',{step:domainStep}):domainStep,server:tr('备份数据，然后删除实例'),repository:tr('归档仓库，或设为私有'),database:tr('导出数据，然后删除实例'),subscription:tr('取消订阅'),ai:tr('取消订阅'),license:tr('停用授权，不再续期')}[asset.type]||tr('停用或取消');
  const deadline=status.level==='none'?'':status.date,money=moneyOn(asset,today);
  const monthly=money?.months?convertMoney(money.value/money.months,money.currency,currency,rates):null;
  const shared=linkedAssets(assets,asset).filter(other=>!other.hiddenAt&&!ids.has(other.id)&&!KEEP_ON_SHUTDOWN.includes(other.type)).map(other=>other.name);
  steps.push({asset,action,deadline,days:deadline?dayNumber(deadline)-today:null,auto,monthly,shared,done:!!(asset.stopped||asset.hiddenAt)});
 }
 steps.sort((left,right)=>(left.deadline?0:1)-(right.deadline?0:1)||(left.days??0)-(right.days??0)||String(left.asset.name).localeCompare(String(right.asset.name)));
 return {name:cleanProject(name),steps,kept,shared:staying,monthlySaving:steps.reduce((sum,step)=>sum+(step.asset.stopped?0:step.monthly||0),0)};
}

// A project's own facts sit beside the records in state.projects: {name: {revenue: {amount, currency}}}, revenue per month. Sparse:
// a project with nothing set has no entry, and an entry stays while no record carries the name, so the label coming back finds it.
// One revenue per project: a project that earns from several sources keeps their sum. Revenue keeps the currency it was written in;
// a project's figures (revenue, split cost, net) are added up and shown in PROJECT_CURRENCY.
const PROJECT_META_LIMIT=200,PROJECT_CURRENCY='USD';
function cleanRevenue(value){
 if(!value||typeof value!=='object'||value.amount===null||typeof value.amount==='boolean'||typeof value.amount==='string'&&!value.amount.trim())return null;
 const amount=Number(value.amount),currency=String(value.currency||'').trim().toUpperCase();
 return Number.isFinite(amount)&&amount>=0&&amount<1e12&&/^[A-Z]{3}$/.test(currency)?{amount:roundMoney(amount),currency}:null;
}
function cleanProjectMeta(value){
 const out={};if(!value||typeof value!=='object'||Array.isArray(value))return out;
 for(const [key,meta] of Object.entries(value)){const name=cleanProject(key),revenue=projectNameOk(name)&&meta&&typeof meta==='object'?cleanRevenue(meta.revenue):null;if(revenue&&Object.keys(out).length<PROJECT_META_LIMIT)out[name]={revenue};}
 return out;
}
// The board's projects map with one project's monthly revenue set; null or '' clears it. {ok, projects} or {ok:false, error}.
function setProjectRevenue(projects,name,value){
 const n=cleanProject(name);if(!projectNameOk(n))return {ok:false,error:tr('项目名无效')};
 const next=cleanProjectMeta(projects);
 if(value===null||value===undefined||value===''){delete next[n];return {ok:true,projects:next};}
 const revenue=cleanRevenue(value);if(!revenue)return {ok:false,error:tr('收入要写成不小于 0 的金额和三位币种代码')};
 next[n]={...next[n],revenue};return {ok:true,projects:next};
}
// A record in several projects splits its cost equally, or by asset.projectShares {project: percent}: one entry for each of its
// projects, each 0–100 with at most two decimals, adding up to 100 (±0.01). Shares that no longer fit (a project was added or
// removed) fall back to equal and say so.
function shareDecimalsOk(value){return Math.abs(value*100-Math.round(value*100))<1e-6;}
function checkProjectShares(names,shares){
 const list=parseProjects(names);
 if(shares===null||shares===undefined)return {ok:true,shares:null};
 if(typeof shares!=='object'||Array.isArray(shares))return {ok:false,error:tr('份额要写成「项目: 百分比」')};
 if(list.length<2)return {ok:false,error:tr('只在一个项目里，不用分摊')};
 const given=new Map(Object.entries(shares).map(([key,value])=>[cleanProject(key),value]));
 if(given.size!==list.length||!list.every(name=>given.has(name)))return {ok:false,error:tr('每个项目都要有一个份额')};
 const out={};
 for(const name of list){const raw=given.get(name),value=typeof raw==='string'&&raw.trim()?Number(raw):typeof raw==='number'?raw:NaN;if(!Number.isFinite(value)||value<0||value>100)return {ok:false,error:tr('份额是 0 到 100 之间的数')};if(!shareDecimalsOk(value))return {ok:false,error:tr('份额最多两位小数')};out[name]=value;}
 const sum=Object.values(out).reduce((total,value)=>total+value,0);
 if(Math.abs(sum-100)>0.01+1e-9)return {ok:false,error:tr('份额加起来要等于 100%，现在是 {sum}%',{sum:roundMoney(sum)})};
 return {ok:true,shares:out};
}
// Equal percents for n projects to two decimals, the last taking what is left so they add up to 100 (3 → 33.33, 33.33, 33.34).
function evenShares(n){if(!(n>0))return [];const each=Math.round(10000/n)/100;return Array.from({length:n},(_,i)=>i<n-1?each:roundMoney(100-each*(n-1)));}
function setProjectShares(asset,shares){const check=checkProjectShares(projectsOf(asset),shares);if(!check.ok)return check;if(check.shares)asset.projectShares=check.shares;else delete asset.projectShares;return check;}
function pruneProjectShares(asset){if(asset&&'projectShares' in asset&&!checkProjectShares(projectsOf(asset),asset.projectShares).ok)delete asset.projectShares;}
// {split:'equal'|'custom', shares:{project: fraction}, invalid}: how one record's cost is divided among its projects.
function projectSharesOf(asset){
 const names=projectsOf(asset),check=asset?.projectShares!=null&&names.length>1?checkProjectShares(names,asset.projectShares):null;
 if(check?.ok)return {split:'custom',shares:Object.fromEntries(names.map(name=>[name,check.shares[name]/100])),invalid:false};
 return {split:'equal',shares:Object.fromEntries(names.map(name=>[name,1/names.length])),invalid:!!check};
}
// What each project costs a month with shared records split (projectSharesOf), what it earns (state.projects) and the difference, in
// one currency. A yearly or quarterly cost counts per month; free records, one-off costs, records with no cost, unreadable text, a
// missing cycle or rate are listed in notCounted instead of counting as 0, and `complete` is false while any cost is unknown.
// net is null without a revenue (or a rate for it). `name` narrows to one project.
function projectEconomics(assets,projects,{currency=PROJECT_CURRENCY,rates,now=new Date(),name=''}={}){
 const today=localDay(now),meta=cleanProjectMeta(projects),want=cleanProject(name);
 const list=projectNames(assets).filter(p=>!want||p.name===want);
 return {currency,projects:list.map(({name,count})=>{
  const rows=[],notCounted={free:[],oneOff:[],none:[],noCycle:[],unreadable:[],noRate:[],stopped:[]},invalidShares=[];let monthlyCost=0,oneOffTotal=0;
  for(const asset of projectAssets(assets,name)){
   const split=projectSharesOf(asset),share=split.shares[name];if(split.invalid)invalidShares.push(asset.id);
   const c=asset.stopped?{kind:'stopped'}:costKind(asset,{currency,rates,today}),monthly=c.kind==='monthly'?c.monthly:null;
   if(monthly!==null)monthlyCost+=monthly*share;else notCounted[c.kind].push(asset.id);
   if(c.kind==='oneOff'&&c.value!==null&&c.value!==undefined)oneOffTotal+=c.value*share;
   rows.push({id:asset.id,name:asset.name,type:asset.type,share,split:split.split,shared:projectsOf(asset).length>1,kind:c.kind,monthly,cost:monthly===null?null:monthly*share});
  }
  rows.sort((left,right)=>(right.cost??-1)-(left.cost??-1)||String(left.name).localeCompare(String(right.name)));
  const revenue=meta[name]?.revenue||null,revenueMonthly=revenue?convertMoney(revenue.amount,revenue.currency,currency,rates):null;
  const unknown=notCounted.none.length+notCounted.noCycle.length+notCounted.unreadable.length+notCounted.noRate.length;
  return {name,count,revenue,revenueMonthly,monthlyCost,oneOffTotal,net:revenueMonthly===null?null:revenueMonthly-monthlyCost,complete:!unknown&&(!revenue||revenueMonthly!==null),assets:rows,notCounted,invalidShares};
 })};
}

// 定期清理: records that cost money or keep a date, most expensive and longest untouched first. The clock starts at the last
// review, or when the record was added (updatedAt for old records without createdAt); nothing joins before REVIEW_QUIET_DAYS
// have passed on that clock. A record with no time at all joins at once.
const REVIEW_QUIET_DAYS=80,REVIEW_SKIP=['bankcard','phone','appleid','google','device'];
function lastTouchedDay(asset){return Math.max(...[asset.reviewedAt,asset.updatedAt,asset.createdAt].map(value=>Date.parse(value||'')).filter(time=>!Number.isNaN(time)).map(time=>localDay(new Date(time))),-Infinity);}
function reviewQueue(assets,{now=new Date(),currency='CNY',rates}={}){
 const today=localDay(now),out=[];
 for(const asset of assets||[]){
  if(asset.hiddenAt||asset.stopped||REVIEW_SKIP.includes(asset.type))continue;
  const money=moneyOn(asset,today),monthly=money?.months&&money.value>0?convertMoney(money.value/money.months,money.currency,currency,rates):null;
  if(!(monthly>0)&&dayNumber(asset.date)===null)continue;
  const touched=lastTouchedDay(asset),idle=Number.isFinite(touched)?today-touched:365;
  const since=[asset.reviewedAt,asset.createdAt,asset.updatedAt].map(value=>Date.parse(value||'')).find(time=>!Number.isNaN(time));
  if(since!==undefined&&today-localDay(new Date(since))<REVIEW_QUIET_DAYS)continue;
  out.push({asset,monthly:monthly||0,idle,score:(monthly||0)*(1+idle/30)+(monthly>0?0:idle/365)});
 }
 return out.sort((left,right)=>right.score-left.score||String(left.asset.name).localeCompare(String(right.asset.name)));
}

// Calendar export (RFC 5545): one all-day event per dated record, repeating with its cycle, with alarms at 09:00 on the same
// lead days as the app's own reminders. Text is escaped and lines are folded at 75 octets. With minimal (只写类别和天数) each event
// says only its category and how many days are left: maskAsset's calendar set drops every other text, and the UID is a hash of
// the record id (ids of synced records name the zone or the host).
function icsText(value){return String(value??'').replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');}
function icsFold(line){
 const bytes=text=>new TextEncoder().encode(text).length;if(bytes(line)<=75)return line;
 const parts=[];let current='';
 for(const ch of line){if(bytes(current+ch)>(parts.length?74:75)){parts.push(current);current=ch;}else current+=ch;}
 parts.push(current);return parts.join('\r\n ');
}
function icsDate(value){return value.replace(/-/g,'');}
// A repeat every `months` months from date. Past the 28th the app keeps the day where the month has it and takes the month's last
// day otherwise (addMonths); a plain FREQ=MONTHLY would skip the months without that day (RFC 5545 §3.3.10 drops invalid dates).
function icsRepeat(date,months){
 const day=Number(date.slice(8,10)),base=`RRULE:FREQ=MONTHLY;INTERVAL=${months}`;
 if(day<=28)return base;
 if(day===31)return `${base};BYMONTHDAY=-1`;
 return `${base};BYMONTHDAY=${Array.from({length:day-27},(_,i)=>28+i).join(',')};BYSETPOS=-1`;
}
function icsHash(text){let a=0x811c9dc5,b=0x01000193;for(const ch of String(text)){const c=ch.codePointAt(0);a=Math.imul(a^c,0x01000193)>>>0;b=Math.imul(b^c,0x5bd1e995)>>>0;}return a.toString(16).padStart(8,'0')+b.toString(16).padStart(8,'0');}
function calendarIcs(assets,{now=new Date(),name='Assetboard',minimal=false,types={}}={}){
 const stamp=now.toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z'),lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Assetboard//Renewals//ZH','CALSCALE:GREGORIAN','METHOD:PUBLISH',`X-WR-CALNAME:${icsText(name)}`];
 for(const real of assets||[]){
  if(real.hiddenAt||real.stopped||!real.name||dayNumber(real.date)===null)continue;
  const asset=minimal?{...maskAsset(real,'calendar'),name:types[real.type]||real.type||'Assetboard'}:real;
  const kind=dateKinds[asset.dateKind]?asset.dateKind:'expire',months=billingCycles[asset.cycle]?.months,cost=asset.cost&&asset.cost!=='未知'?asset.cost:'';
  const details=[asset.provider&&asset.provider!=='平台待补充'?tr('平台：{value}',{value:asset.provider}):'',cost&&tr('费用：{value}',{value:cost}),asset.account&&tr('账号：{value}',{value:asset.account}),projectsOf(asset).length&&tr('项目：{value}',{value:projectsOf(asset).join(tr('、'))})].filter(Boolean).join('\n');
  lines.push('BEGIN:VEVENT',`UID:${minimal?icsHash(real.id):icsText(real.id)}@assetboard.local`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${icsDate(asset.date)}`,`DTEND;VALUE=DATE:${icsDate(isoDay(dayNumber(asset.date)+1))}`,`SUMMARY:${icsText(dateStatusWords[kind][4](asset.name))}`);
  if(months)lines.push(icsRepeat(asset.date,months));
  if(details)lines.push(`DESCRIPTION:${icsText(details)}`);
  if(/^https?:\/\//.test(asset.url||'')&&!/\/\/example\.com/.test(asset.url))lines.push(`URL:${asset.url}`);
  lines.push('TRANSP:TRANSPARENT');
  for(const lead of reminderLeads(real))lines.push('BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${icsText(`${asset.name} ${dateWhen(kind,lead)}`)}`,`TRIGGER:-P${lead>1?lead-1+'D':''}T15H`,'END:VALARM');
  lines.push('END:VEVENT');
 }
 lines.push('END:VCALENDAR');
 return lines.map(icsFold).join('\r\n')+'\r\n';
}

// 交接清单: one self-contained page someone else can follow without the app — what exists, where it lives, what it costs, when it
// is due and how it is paid. Masking (maskAsset's handover set) hides names, accounts with their mail domains, addresses, SSH
// targets and users, numbers, notes and management links.
function escHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function handoverHtml(board,{now=new Date(),mask=false,types={},order=[],owner=''}={}){
 const assets=(board?.assets||[]).filter(asset=>!asset.hiddenAt),veil=asset=>mask?maskAsset(asset,'handover'):asset;
 const ids=[...new Set([...order,...assets.map(asset=>asset.type)])].filter(type=>assets.some(asset=>asset.type===type));
 const day=isoDay(localDay(now)),money=new Map();
 for(const asset of assets){const m=costAmount(asset);if(m?.months&&!asset.stopped)money.set(m.currency,(money.get(m.currency)||0)+m.value/m.months);}
 const totals=[...money].map(([currency,value])=>tr('{money} / 月',{money:formatMoney(value,currency)})).join(' + ');
 const card=real=>{
  const asset=veil(real),status=assetDateStatus(real,now),link=/^https?:\/\//.test(real.url||'')&&!/\/\/example\.com/.test(real.url)?asset.url:'';
  const linked=linkedAssets(board.assets||[],real).filter(other=>!other.hiddenAt).map(other=>{const shown=veil(other).name;return tr('{label}：{value}',{label:escHtml(linkKind(real,other).label),value:escHtml(other.type==='bankcard'&&other.last4?`${shown} •••• ${other.last4}`:shown)});});
  const ips=assetIps(real).map(x=>mask?maskValue('ips',x.ip):x.ip);
  const kindLabel=(dateKinds[asset.dateKind]||dateKinds.expire).label,when=billingCycles[asset.cycle]?tr('{a}，{b}',{a:kindLabel,b:billingCycles[asset.cycle].label}):kindLabel;
  const rows=[[tr('平台'),asset.provider==='平台待补充'?'':asset.provider],[tr('账号'),asset.account],[tr('项目'),projectsOf(asset).join(tr('、'))],[tr('下一日期'),status.level==='none'?'':tr('{date}（{what}）',{date:status.date,what:when})],[tr('费用'),asset.cost&&asset.cost!=='未知'?asset.cost:''],[tr('地址'),ips.join('  ')],['SSH',asset.host?`${asset.sshUser?asset.sshUser+'@':''}${asset.host}${asset.sshPort?':'+asset.sshPort:''}`:''],[tr('卡'),[asset.last4?`${asset.network||''} •••• ${asset.last4}`.trim():'',CARD_STATUSES[asset.cardStatus]||''].filter(Boolean).join(tr('，'))],[tr('重要程度'),IMPORTANCE[asset.importance]||''],[tr('用途'),asset.purpose&&asset.purpose!==types[asset.type]?asset.purpose:''],[tr('找回'),recoveryText(asset)],[tr('备份'),backupText(asset)],[tr('保留原因'),asset.reason],[tr('状态'),asset.stopped?tr('已停用'):'']].filter(([,v])=>v);
  return `<article><h3>${escHtml(asset.name)}</h3><dl>${rows.map(([k,v])=>`<dt>${k}</dt><dd>${escHtml(v)}</dd>`).join('')}${link?`<dt>${tr('管理')}</dt><dd>${mask?escHtml(link):`<a href="${escHtml(link)}">${escHtml(link)}</a>`}</dd>`:''}${linked.length?`<dt>${tr('关联')}</dt><dd>${linked.join('<br>')}</dd>`:''}</dl>${asset.notes?`<p class="notes">${escHtml(asset.notes)}</p>`:''}</article>`;
 };
 const due=upcomingEvents(assets,now,90);
 return `<!doctype html><html lang="${trLocale()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${tr('资产交接清单 {day}',{day})}</title><style>
:root{color-scheme:light dark;--ink:#1f2a24;--muted:#66736b;--line:#dfe7e2;--paper:#fbfdfb;--accent:#2f7d68}
@media(prefers-color-scheme:dark){:root{--ink:#e6eee9;--muted:#9aa8a0;--line:#2c3631;--paper:#141a17;--accent:#6cc3a6}}
body{margin:0 auto;max-width:860px;padding:40px 20px 80px;background:var(--paper);color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif}
h1{font-size:26px;margin:0 0 4px}h2{font-size:17px;margin:36px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line)}h3{font-size:15px;margin:0 0 6px}
.lead{color:var(--muted);margin:0 0 20px}.summary{display:flex;gap:28px;flex-wrap:wrap;padding:14px 16px;border:1px solid var(--line);border-radius:12px}
.summary b{display:block;font-size:18px}.summary span{color:var(--muted);font-size:13px}
article{padding:14px 16px;border:1px solid var(--line);border-radius:12px;margin:10px 0;break-inside:avoid}
dl{display:grid;grid-template-columns:88px 1fr;gap:2px 12px;margin:0}dt{color:var(--muted)}dd{margin:0;overflow-wrap:anywhere}
.notes{white-space:pre-wrap;margin:8px 0 0;color:var(--muted)}a{color:var(--accent)}ol{padding-left:20px}li{margin:4px 0}
.due{color:var(--muted)}@media print{body{padding:0}article{border-color:#ccc}}
</style></head><body><h1>${tr('资产交接清单')}</h1><p class="lead">${owner?escHtml(owner)+' · ':''}${tr('由 Assetboard 生成于 {day}',{day})}${mask?' · '+tr('名称、账号、地址、备注和链接已遮挡'):''}${tr('。这里只有记录，没有密码；登录方式请按各项的账号去找。')}</p>
<div class="summary"><div><b>${assets.length}</b><span>${tr('项资产')}</span></div>${totals?`<div><b>${escHtml(totals)}</b><span>${tr('周期费用')}</span></div>`:''}<div><b>${due.length}</b><span>${tr('项 90 天内到期或扣款')}</span></div></div>
${due.length?`<h2>${tr('最先要处理的')}</h2><ol>${due.map(({asset,status})=>`<li>${escHtml(veil(asset).name)} <span class="due">· ${escHtml(status.label)}${asset.cost&&asset.cost!=='未知'?' · '+escHtml(asset.cost):''}</span></li>`).join('')}</ol>`:''}
${ids.map(type=>`<h2>${escHtml(types[type]||type)}</h2>${assets.filter(asset=>asset.type===type).sort((left,right)=>IMPORTANCE_RANK(left)-IMPORTANCE_RANK(right)).map(card).join('')}`).join('\n')}
</body></html>`;
}

// RDAP (the registries' JSON successor to WHOIS): the expiry date, registrar and nameservers of a domain, read from what the registry
// returned; the lifecycle phase when the domain is past expiry and a hold when it is frozen (RFC 8056 status names; EPP's camelCase
// spellings such as pendingDelete or clientHold are read the same way).
const RDAP_PHASES={'auto renew period':'autoRenew','redemption period':'redemption','pending restore':'pendingRestore','pending delete':'pendingDelete'};
const rdapPhaseLabels={autoRenew:tr('自动续费宽限期'),redemption:tr('赎回期'),pendingRestore:tr('正在赎回'),pendingDelete:tr('待删除')};
// A hold takes the domain out of the DNS: client hold is set by the registrar (often an unpaid bill, a failed verification or an
// abuse report), server hold by the registry. Either way it does not resolve until the side that set it lifts it.
const RDAP_HOLDS={'server hold':'server','client hold':'client'};
const rdapHoldLabels={server:tr('注册局冻结了这个域名，解析已停止'),client:tr('注册商冻结了这个域名，解析已停止')};
// TLDs whose registries publish no RDAP server in IANA's bootstrap file, so there is nothing to ask.
const RDAP_MISSING_TLDS=['io','co','me','sh','ac','cn','de','eu','jp'];
const NS_LIMIT=13;
function rdapWord(value){return String(value||'').trim().replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/\s+/g,' ');}
function rdapMissing(domain){return RDAP_MISSING_TLDS.includes(String(domain||'').trim().toLowerCase().replace(/\.$/,'').split('.').pop());}
function rdapNameservers(list){
 const out=new Set();
 for(const item of Array.isArray(list)?list:[]){const name=String((typeof item==='string'?item:item?.ldhName)||'').trim().toLowerCase().replace(/\.$/,'');if(/^(?:[a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(name)&&name.length<=253)out.add(name);}
 return [...out].sort().slice(0,NS_LIMIT);
}
function rdapFacts(json){
 if(!json||typeof json!=='object')return {expires:'',registrar:'',phase:'',hold:'',ns:[]};
 const event=(json.events||[]).find(item=>String(item?.eventAction||'').toLowerCase()==='expiration'),time=Date.parse(event?.eventDate||'');
 const registrarEntity=(json.entities||[]).find(item=>(item?.roles||[]).includes('registrar')),card=registrarEntity?.vcardArray?.[1]||[];
 const fn=card.find(entry=>entry?.[0]==='fn')?.[3];
 const statuses=(Array.isArray(json.status)?json.status:[]).map(rdapWord);
 const phase=['pendingDelete','pendingRestore','redemption','autoRenew'].find(key=>statuses.some(item=>RDAP_PHASES[item]===key))||'';
 const hold=['server','client'].find(key=>statuses.some(item=>RDAP_HOLDS[item]===key))||'';
 return {expires:Number.isNaN(time)?'':new Date(time).toISOString().slice(0,10),registrar:typeof fn==='string'?fn.trim().slice(0,80):'',phase,hold,ns:rdapNameservers(json.nameservers)};
}
// The registry date against the stored one, for a domain; a recurring record compares by its next due date. Past expiry the registry
// date says nothing about a renewal: gTLD registries add a year the day after expiry and take it back if the registrar does not renew
// within the 45-day auto-renew grace, so a domain in a lifecycle phase is reported as such instead of as a newer date.
// A frozen domain is never 一致: the state is `hold`, and `dates` says how the dates compared.
// A lifecycle phase read from the registry, while it is recent enough to mean something (the auto-renew grace is 45 days).
function registryPhaseOf(asset,now=new Date()){
 const phase=asset?.registryPhase,time=Date.parse(asset?.registryCheckedAt||'');
 return rdapPhaseLabels[phase]&&!Number.isNaN(time)&&localDay(now)-localDay(new Date(time))<=CONFIRM_DAYS?phase:'';
}
// A hold stays until a later check reads none: a frozen domain that is no longer checked is still the last thing known about it.
function registryHoldOf(asset){return asset?.type==='domain'&&rdapHoldLabels[asset.registryHold]&&!asset.hiddenAt?asset.registryHold:'';}
function registryChangeOf(asset){const change=asset?.registryChange;return asset?.type==='domain'&&change&&typeof change==='object'&&!Number.isNaN(Date.parse(change.at||''))?change:null;}
function rdapCompare(asset,facts,now=new Date()){
 const hold=facts?.hold&&RDAP_HOLDS[`${facts.hold} hold`]?facts.hold:'';
 if(facts?.phase)return {state:'phase',phase:facts.phase,registry:facts.expires||'',...(hold?{hold}:{})};
 const stored=dayNumber(asset?.date)===null?'':billingCycles[asset.cycle]?nextOccurrence(asset.date,asset.cycle,localDay(now)):asset.date;
 const dates=!facts?.expires?{state:'unknown'}:!stored?{state:'missing',registry:facts.expires}:stored===facts.expires?{state:'same',registry:facts.expires}:{state:'differs',registry:facts.expires,stored};
 return hold?{...dates,state:'hold',hold,dates:dates.state}:dates;
}
// What a check leaves on the record besides the date: the hold, the registrar's name (registryRegistrar) and the nameservers
// (registryNS). When an earlier check stored a registrar or nameservers and this one reads others, registryChange keeps the earlier
// values (the first ones seen, if it changes again before anyone looked) until the person has seen it. Returns that change, or null.
function rdapRemember(asset,facts,now=new Date()){
 if(!asset||!facts)return null;
 if(facts.hold)asset.registryHold=facts.hold;else delete asset.registryHold;
 const was={registrar:String(asset.registryRegistrar||''),ns:rdapNameservers(asset.registryNS)},ns=rdapNameservers(facts.ns);
 const registrarMoved=!!(was.registrar&&facts.registrar&&was.registrar.toLowerCase()!==facts.registrar.toLowerCase());
 const nsMoved=!!(was.ns.length&&ns.length&&was.ns.join(' ')!==ns.join(' '));
 if(facts.registrar)asset.registryRegistrar=facts.registrar;
 if(ns.length)asset.registryNS=ns;
 if(!registrarMoved&&!nsMoved)return null;
 const before=registryChangeOf(asset)||{};
 asset.registryChange={at:now.toISOString(),...(registrarMoved||before.registrar?{registrar:before.registrar||was.registrar}:{}),...(nsMoved||before.ns?{ns:before.ns||was.ns}:{})};
 return asset.registryChange;
}
// The domains 即将到来 names apart from dates: frozen ones, and ones whose registrar or nameservers changed since an earlier check.
function registryAlerts(assets){
 const live=(assets||[]).filter(a=>a.type==='domain'&&!a.hiddenAt&&!a.stopped);
 return {frozen:live.filter(a=>registryHoldOf(a)),changed:live.filter(a=>registryChangeOf(a))};
}
// How a record counts in the sidebar, the group summaries and the menu bar: a frozen domain is overdue; a renewal nobody confirmed is
// due soon while the registrar's grace lasts and overdue after it; anything else goes by its date.
function dueLevel(asset,{now=new Date(),since=''}={}){
 if(!asset||asset.stopped||asset.hiddenAt)return 'none';
 if(registryHoldOf(asset))return 'overdue';
 const renewal=pendingRenewals([asset],{now,since})[0];
 if(renewal)return renewal.overdue?'overdue':'soon';
 return assetDateStatus(asset,now).level;
}

// A domain from what was pasted or typed: a bare name (kept as typed, lowercased, without www.) or a web address (scheme, www., port,
// path and query dropped, cut to the registrable domain a registrar renews); '' for anything else (IP addresses, mail addresses,
// repository addresses, one label).
// Non-ASCII names come back in their punycode form, which is what RDAP and the registrars' APIs take.
const DOMAIN_NAME=/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
function domainFromText(text){
 const value=String(text||'').trim().replace(/^<|>$/g,'');
 if(!value||value.length>2000||/\s/.test(value)||parseRepoUrl(value))return '';
 const web=/^https?:\/\//i.test(value);
 if(!web&&(/^[a-z][a-z0-9+.-]*:/i.test(value)&&!/^[^:]+:\d+(?:[/?#]|$)/.test(value)||value.includes('@')))return '';
 let host;try{const url=new URL(web?value:'http://'+value);if(url.username||url.password)return '';host=url.hostname;}catch{return '';}
 host=host.toLowerCase().replace(/\.$/,'').replace(/^www\./,'');
 return DOMAIN_NAME.test(host)?web?registrableDomain(host):host:'';
}
// A pasted list of domains (one per line, or separated by commas, semicolons or 、; list bullets allowed): the distinct domains in order,
// or null unless there are at least two pieces and every piece is a domain. At most IMPORT_ROW_LIMIT are kept.
function domainListText(text){
 const pieces=String(text||'').split(/[\n\r,;，；、]+/).map(piece=>piece.trim().replace(/^(?:[-*•·]|\d{1,3}[.)])\s*/,'')).filter(Boolean);
 if(pieces.length<2||pieces.length>2000)return null;
 const domains=[];
 for(const piece of pieces){const domain=domainFromText(piece);if(!domain)return null;if(!domains.includes(domain))domains.push(domain);}
 return {domains:domains.slice(0,IMPORT_ROW_LIMIT),truncated:domains.length>IMPORT_ROW_LIMIT,total:domains.length};
}
// Import items for such a list: a domain record each, with nothing known yet but the name (importedFrom is stored as is and
// translated where it is shown).
function domainListItems(domains){return (domains||[]).map(name=>({name,type:'domain',provider:'',account:'',date:'',dateKind:'expire',cycle:'',cost:'',url:'',notes:'',purpose:'',source:'csv',externalId:`domain:${name}`,importedFrom:'粘贴的域名'}));}
// The registrar as RDAP names it ("NameCheap, Inc.", "GoDaddy.com, LLC") → the name the form's registrar chips use when it is one of
// them, else the name without its company suffix.
const REGISTRAR_ALIASES={alibaba:'阿里云',aliyun:'阿里云',hichina:'阿里云',tencent:'腾讯云',dnspod:'DNSPod',west263:'西部数码',xinnet:'新网',squarespace:'Squarespace'};
function registrarProvider(name){
 const text=String(name||'').replace(/\s+/g,' ').trim().slice(0,80);if(!/[\p{L}\p{N}]/u.test(text))return '';
 const flat=text.toLowerCase().replace(/[^a-z0-9]/g,'');
 const preset=PROVIDER_PRESETS.domain.find(item=>{const key=item.toLowerCase().replace(/[^a-z0-9]/g,'');return key.length>=4&&flat.startsWith(key);});
 if(preset)return preset;
 const alias=Object.keys(REGISTRAR_ALIASES).find(key=>flat.startsWith(key));if(alias)return REGISTRAR_ALIASES[alias];
 let previous,value=text;
 do{previous=value;value=value.replace(/[\s,.]*\b(?:inc|llc|ltd|limited|corp|corporation|co|gmbh|sas|sarl|s\.?a|b\.?v|pty|plc|ag|ab|oy|kk)\.?$/i,'').replace(/[\s,]+$/,'');}while(value!==previous&&value);
 return value||text;
}
// What an RDAP answer adds to a record being filled in: the expiry date when none is typed, the registrar when none is named. A typed
// date is never replaced; when the registry's differs it is only reported (`differs`).
function rdapFormFields(current,facts){
 const fill={},date=String(current?.date||'').trim(),provider=String(current?.provider||'').trim(),registry=facts?.expires||'';
 // Past expiry the registry's date is no renewal (see rdapCompare), so a domain in a lifecycle phase fills no date.
 if(registry&&!date&&!facts.phase)Object.assign(fill,{date:registry,dateKind:'expire'});
 const registrar=registrarProvider(facts?.registrar);
 if(registrar&&!provider)fill.provider=registrar;
 return {fill,registry,registrar,differs:!!(registry&&date&&date!==registry)};
}

// ---- Connect, then pick. A platform read (Cloudflare, GitHub, a registrar, a cloud platform) updates the records already on the board
// at once; the records it would add are held in board.connectPending[source] = {at, since, items} until the person picks them
// (importHeld) or turns them down (ignoreHeld: onto the sync blocklist, so later reads skip them too). Each read replaces the
// source's held list, so something removed on the platform leaves it. An item keeps firstSeen across reads; after the first read of a
// source (since), an item first seen later is new on the platform.
const CONNECT_PENDING_LIMIT=2000;
const CONNECT_SOURCES=()=>['cloudflare','github',...Object.keys(REGISTRARS),...Object.keys(CLOUD_IMPORTS)];
function holdNewAssets(before,merged,source,at=new Date().toISOString()){
 const known=new Set(before.assets.map(a=>a.id)),held=merged.assets.filter(a=>!known.has(a.id));
 const next={...merged,assets:merged.assets.filter(a=>known.has(a.id))};
 next.blocks=merged.blocks.filter(b=>before.blocks.some(x=>x.id===b.id)||next.assets.some(a=>a.type===b.id));
 const pending={...(merged.connectPending||{})},old=pending[source],was=new Map((old?.items||[]).map(a=>[a.id,a.firstSeen]));
 // The first read of a source is the baseline: a source with records on the board, or held ones, has been read before.
 const since=old?.since||old?.at||(before.assets.some(a=>a.source===source)?before.assets.filter(a=>a.source===source).map(a=>a.syncedAt||'').sort().pop()||at:'');
 if(held.length)pending[source]={at,...(since?{since}:{}),items:held.slice(0,CONNECT_PENDING_LIMIT).map(a=>({...a,firstSeen:was.get(a.id)||at}))};else delete pending[source];
 if(Object.keys(pending).length)next.connectPending=pending;else delete next.connectPending;
 return {board:next,held:pending[source]?.items||[]};
}
function heldItems(board,source){const items=board?.connectPending?.[source]?.items;return Array.isArray(items)?items:[];}
// An item is new when the source had been read before it first showed up.
function heldIsNew(board,source,item){const since=board?.connectPending?.[source]?.since;return !!(since&&item?.firstSeen&&item.firstSeen>since);}
function heldSources(board){
 return CONNECT_SOURCES().filter(source=>heldItems(board,source).length).map(source=>{const items=heldItems(board,source);return {source,name:SYNC_SOURCE_NAMES[source]||source,at:board.connectPending[source].at,count:items.length,fresh:items.filter(item=>heldIsNew(board,source,item)).length,types:[...new Set(items.map(a=>a.type))]};});
}
function heldCount(board){return heldSources(board).reduce((n,s)=>n+s.count,0);}
// What the board already holds from a source (shown as 已引入 in the pick list), newest read first.
function connectedOnBoard(board,source){return (board?.assets||[]).filter(a=>a.source===source&&!a.syncMissing);}
function setHeld(next,source,items){
 const pending={...(next.connectPending||{})};
 if(items.length)pending[source]={...pending[source],items};else delete pending[source];
 if(Object.keys(pending).length)next.connectPending=pending;else delete next.connectPending;
}
// Moves the picked items (ids; null = all) onto the board as new records; an id the board already has is left out. Pure.
function importHeld(board,source,ids=null,now=new Date().toISOString()){
 const next=structuredClone(board),items=heldItems(next,source),pick=ids?new Set(ids):null,have=new Set(next.assets.map(a=>a.id)),added=[];
 for(const item of items){
  if(pick&&!pick.has(item.id))continue;
  if(!have.has(item.id)){const {firstSeen,...asset}=item;asset.createdAt=now;next.assets.push(asset);added.push(asset);ensureBlock(next,asset.type);}
 }
 setHeld(next,source,items.filter(item=>pick&&!pick.has(item.id)));
 return {board:next,added};
}
// Turns the given held items down: later reads skip them (deletedExternalIds), and 已删除的同步项 can bring them back.
function ignoreHeld(board,source,ids){
 const next=structuredClone(board),items=heldItems(next,source),drop=new Set(ids||[]);
 if(!Array.isArray(next.deletedExternalIds))next.deletedExternalIds=[];
 for(const item of items)if(drop.has(item.id))for(const key of [assetSyncKey(item),item.id])if(key&&!next.deletedExternalIds.includes(key))next.deletedExternalIds.push(key);
 setHeld(next,source,items.filter(item=>!drop.has(item.id)));
 return next;
}
function dropHeld(board,source){const next={...board};setHeld(next,source,[]);return next;}

// ---- MCP 操作记录: what one call changed, record by record, as short text. Bookkeeping fields are left out, images are named, not
// copied, long values are cut, and anything that looks like a token, key or full card number is replaced, so a log row never holds one.
const ACTIVITY_SKIP=new Set(['updatedAt','editedAt','syncedAt','createdAt','branchSeen','branchesFrom','priceHistory','syncMissing','firstSeen','art']);
const ACTIVITY_VALUE_LIMIT=80,ACTIVITY_FIELD_LIMIT=20,ACTIVITY_ASSET_LIMIT=50;
const LONG_SECRET=/[A-Za-z0-9_+/=-]{32,}/g;
function activityScrub(text){
 const v=String(text);if(secretKinds(v).length)return '（已隐去）';
 return v.replace(LONG_SECRET,m=>/[A-Za-z]/.test(m)&&/\d/.test(m)&&!/^data:/.test(m)?'（已隐去）':m);
}
function activityValue(value,key=''){
 if(value==null||value==='')return '';
 if(key==='iconData'||key==='siteIcon')return '图片';
 if(typeof value==='number'||typeof value==='boolean')return String(value);
 const text=typeof value==='string'?value:Array.isArray(value)&&value.every(x=>typeof x!=='object')?value.join(', '):JSON.stringify(value);
 const clean=activityScrub(text.replace(/[\u0000-\u001f\u007f]+/g,' ').trim());
 return clean.length>ACTIVITY_VALUE_LIMIT?clean.slice(0,ACTIVITY_VALUE_LIMIT-1)+'…':clean;
}
function activityFields(before,after){
 const keys=[...new Set([...Object.keys(before||{}),...Object.keys(after||{})])].filter(key=>!ACTIVITY_SKIP.has(key)&&key!=='id');
 const out=[];
 for(const key of keys){
  const from=before?before[key]:undefined,to=after?after[key]:undefined;
  if(JSON.stringify(from??'')===JSON.stringify(to??''))continue;
  out.push({field:key,from:activityValue(from,key),to:activityValue(to,key)});
 }
 return out.slice(0,ACTIVITY_FIELD_LIMIT);
}
// The records one call added, changed or removed, comparing the board's records before and after it.
function assetChanges(beforeAssets,afterAssets){
 const before=new Map((beforeAssets||[]).map(a=>[a.id,a])),after=new Map((afterAssets||[]).map(a=>[a.id,a])),out=[];
 const name=a=>activityValue(a.name),entry=(op,a,fields)=>({op,id:a.id,name:name(a),type:a.type,...(fields.length?{fields}:{})});
 for(const [id,a] of after){const b=before.get(id);if(!b)out.push(entry('add',a,activityFields(null,a).filter(f=>f.to&&f.field!=='type')));else{const fields=activityFields(b,a);if(fields.length)out.push(entry('update',a,fields));}}
 for(const [id,b] of before)if(!after.has(id))out.push(entry('remove',b,[]));
 return out.slice(0,ACTIVITY_ASSET_LIMIT);
}
// Which tool called: from what the MCP client says about itself (initialize's clientInfo), else the programs it runs under (the
// assetboard-cli process's parents, file names only), else environment variable names a client sets; otherwise 未知客户端.
// The CLI is the command line unless one of those says otherwise.
const AGENT_CLIENTS=[
 {id:'claude-code',name:'Claude Code',info:/claude[-_ ]?code/i,process:/^claude(-code)?$/,env:['CLAUDECODE','CLAUDE_CODE_ENTRYPOINT']},
 {id:'claude-desktop',name:'Claude Desktop',info:/^claude-ai$|claude[-_ ]?desktop/i,process:/^Claude$/},
 {id:'codex',name:'Codex',info:/codex/i,process:/^codex/i,env:['CODEX_SANDBOX','CODEX_MANAGED_BY_NPM']},
 {id:'cursor',name:'Cursor',info:/cursor/i,process:/^Cursor/i,env:['CURSOR_TRACE_ID']},
 {id:'windsurf',name:'Windsurf',info:/windsurf|codeium/i,process:/^Windsurf/i},
 {id:'vscode',name:'VS Code',info:/visual studio code|^vscode|copilot/i,process:/^Code( Helper.*)?$/},
 {id:'cline',name:'Cline',info:/^cline/i},
 {id:'zed',name:'Zed',info:/^zed/i,process:/^zed$/i},
 {id:'gemini',name:'Gemini CLI',info:/gemini/i,process:/^gemini$/i,env:['GEMINI_CLI']},
 {id:'grok',name:'Grok',info:/grok/i,process:/^grok/i},
 {id:'goose',name:'Goose',info:/goose/i,process:/^goose/i},
 {id:'opencode',name:'opencode',info:/opencode/i,process:/^opencode$/i},
 {id:'lmstudio',name:'LM Studio',info:/lm[-_ ]?studio/i,process:/^LM Studio/i}
];
function agentClientOf(signals,via='mcp'){
 const s=signals&&typeof signals==='object'?signals:{},clean=v=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,60);
 const info=clean(s.name),title=clean(s.title),version=clean(s.version),processes=(Array.isArray(s.processes)?s.processes:[]).map(clean).filter(Boolean).slice(0,6),env=(Array.isArray(s.env)?s.env:[]).map(clean).filter(Boolean);
 const out=(c,by)=>({id:c.id,name:c.name,by,...(version&&by==='clientInfo'?{version}:{}),...(info?{reported:info}:{})});
 for(const c of AGENT_CLIENTS)if(info&&c.info.test(info)||title&&c.info.test(title))return out(c,'clientInfo');
 for(const p of processes)for(const c of AGENT_CLIENTS)if(c.process&&c.process.test(p))return out(c,'process');
 for(const c of AGENT_CLIENTS)if(c.env&&c.env.some(name=>env.includes(name)))return out(c,'env');
 if(via==='cli')return {id:'cli',name:'assetboard-cli',by:'via'};
 // A client that names itself but is not in the list keeps its own name.
 if(info)return {id:'other:'+info.toLowerCase().replace(/[^a-z0-9._-]+/g,'-').slice(0,40),name:info,by:'clientInfo',...(version?{version}:{}),reported:info};
 return {id:'unknown',name:'未知客户端',by:'none'};
}

if(typeof module!=='undefined')module.exports={CONNECT_PENDING_LIMIT,holdNewAssets,heldItems,heldIsNew,heldSources,heldCount,connectedOnBoard,importHeld,ignoreHeld,dropHeld,activityValue,activityFields,assetChanges,AGENT_CLIENTS,agentClientOf,PROJECT_CURRENCY,evenShares,costKind,cleanRevenue,cleanProjectMeta,setProjectRevenue,checkProjectShares,setProjectShares,pruneProjectShares,projectSharesOf,projectEconomics,PROJECT_META_LIMIT,touchAsset,editedTime,TOMBSTONE_LIMIT,addTombstone,cleanTombstones,BOARD_SETTINGS,backupSettings,mergeBoardSettings,settleLinks,backupCounts,LEGACY_WORDS,LEGACY_STATES,MFA_KINDS,RECOVERY_TYPES,RECOVERY_FIELDS,BACKUP_KINDS,BACKUP_TYPES,IMPORTANCE,looksLikeSecret,recoveryText,recoveryGap,backupText,mailHost,mailDependents,selfRecovery,mailStake,PHONE_STATUSES,DEVICE_KINDS,sameValue,MIX_LIMIT,MIX_PRESETS,cleanMixes,deviceKindOf,phoneTrouble,carrierNote,cardPaysPhone,setCardPays,CREDIT_RULES,creditRule,settleCreditExpiry,PLATFORM_SOURCES,missedReminders,reminderDays,STALE_SYNC_DAYS,staleSyncs,AUTO_RENEW_WORDS,CARD_STATUSES,cardTrouble,sourceTrouble,IMPACT_WORDS,verifyNumbers,phoneReach,phoneStake,syncedLabel,BILLING_TYPES,billingLabels,isFreeCost,billingTypeOf,validPromotion,moneyOn,settlePromotions,noteCostChange,costForecast,PAYMENT_LIMIT,CONFIRM_DAYS,paymentList,paidPayments,lastPayment,recordPayment,removePayment,occurrencesBetween,pendingCharges,pendingRenewals,confirmRenewal,cardOutlook,runsOut,needsConfirm,confirmWords,LIFECYCLE_RULES,lifecycleRule,lifecycleOf,AFTER_DUE_DAYS,monthsBetween,renewBase,canRenew,renewOptions,costFromPayment,renewAsset,confirmCharge,priceChange,paidTotals,ledgerRows,csvCell,ledgerCsv,SLEEP_CHECKED,SLEEP_RULES,KEEPALIVE_TYPES,KEEPALIVE_EVERY,sleepRuleOf,cleanKeepAlive,keepAliveCron,keepAliveWorkflow,cleanProject,PROJECTS_PER_ASSET,projectsOf,projectNameOk,renameProject,parseProjects,setProjects,inProject,projectNames,projectAssets,shutdownPlan,REVIEW_QUIET_DAYS,reviewQueue,icsFold,calendarIcs,escHtml,handoverHtml,rdapFacts,rdapCompare,rdapPhaseLabels,registryPhaseOf,RDAP_HOLDS,rdapHoldLabels,RDAP_MISSING_TLDS,rdapMissing,rdapNameservers,registryHoldOf,registryChangeOf,rdapRemember,registryAlerts,dueLevel,DOMAIN_NAME,domainFromText,domainListText,domainListItems,REGISTRAR_ALIASES,registrarProvider,rdapFormFields,renewalGrace,RENEWAL_GRACE_DAYS,maskName,PROVIDER_PRESETS,providerPresets,MAIN_CURRENCIES,FALLBACK_RATES,costAmount,syncMoney,convertMoney,formatMoney,costTotals,MOUNT_TYPES,relationKind,linkAllowed,LINK_KINDS,LINK_KIND_ORDER,linkKind,linkRisks,linkImpact,serverChain,serverChainCount,linkRelation,linkMetaOf,setLinkMeta,serverTone,peekSet,dropLinkMeta,IP_LIMIT,normalizeIp,parseIps,assetIps,primaryIp,maskIp,validIpList,ACTION_FIELDS,QUICK_LIMIT,validActionField,sshCommand,cloneUrl,quickActions,recencyTime,recentFirst,arrangeAssets,touchedPrefix,bringToFront,DISPLAY_LIMITS,formatCount,ensureBlock,iconHost,iconVendor,iconVendors,vendorForHost,iconPlan,iconSiteHost,iconSiteFor,iconPlatformOf,iconRows,guessAssetType,regionList,regionName,regionFlag,phoneParts,regionFromPhone,maskPhone,maskEmail,cardExpiry,expiryText,looksLikeCardNumber,linkAssets,unlinkAssets,linkedAssets,removeLinksTo,assetFingerprint,removeUntouchedDemo,orderAssets,moveAsset,dateKinds,billingCycles,dayNumber,localDay,isoDay,addMonths,nextOccurrence,assetDateStatus,upcomingEvents,REMINDER_LIMIT,reminderLeads,reminderPlan,syncKey,assetSyncKey,isBlacklisted,findByExternal,findNameCollision,mergeCloudflare,mergeGitHub,REGISTRARS,registrarDate,registrarFlag,REGISTRAR_LIMIT,cleanRegistrarDomains,mergeRegistrar,registrarCredentialProblem,CLOUD_IMPORTS,CLOUD_LIMIT,cleanCloudResources,cloudCredentialProblem,mergeCloudImport,NEW_BRANCH_DAYS,BRANCH_LIMIT,REPO_DETAIL_FIELDS,CI_STATES,CI_BAD,cleanCiRun,repoDetailFields,newBranches,applyRepoDetails,applyCollision,parseSender,registrableDomain,cleanMerchant,findAmounts,findDates,findDomains,evidenceFacts,inferCycle,formatCost,matchAsset,buildCandidates,evidencePayload,parseAiItems,applyAiItem,IMPORT_ROW_LIMIT,parseLooseDate,shiftDate,costParts,formatCostParts,inferTypeFromName,parseRepoUrl,parseQuickLine,AGENT_FIELDS,isAgentImport,parseAgentImport,parseDelimitedText,importHeaderField,rowsToImportItems,isCfsmBackup,parseCfsmBackup,classifyImportPayload,planImport,applyImport,parseBoardBackup,planBoardBackup,applyBoardBackup,demoImportSampleCsv,csvSyncKey,VENDOR_CSV_PRESETS,cloudflareTokenTemplateUrl,githubTokenTemplateUrl,CLOUDFLARE_TOKEN_PERMISSIONS,parseSshConfig,sshGitHosts,mergeSshConfig,parseEml,delimitedRecords,splitDelimitedLine,resolvePresetValue,SECRET_KINDS,secretKinds,rowSecrets,looksLikeEnv,screenText,PASSWORD_EXPORTS,passwordExportOf,importFileKind,importGate,screenBackup,AI_PLANS,AI_PLANS_CHECKED,aiPlanProviders,aiPlansFor,findAiPlan,aiPlanFields,aiPlanPrice,aiPlanPriceIn,AI_PLAN_CHANNELS,AI_STORE_RATES,aiPlanChannels,aiPlanChannelPrice,icsRepeat,MASK_MARK,MASK_SETS,maskValue,maskAsset,maskMail,hasMask,SERVICE_PLANS,SERVICE_PLANS_CHECKED,plansFor,planProviders,findPlan,planType};
