// Board views beside the list and the grid (2026-11-03): the overview strip on top of 全部资产, the big day count on a grid card,
// the 12-month timeline (layout 'timeline') and the month calendar of 即将到来 (upcomingMode 'calendar'). All of it is drawn from
// state on every render and writes nothing; the chosen view is a per-viewer preference like list/grid (writeViewPrefs in app.js).
// Loaded before app.js; the app.js helpers used here (esc, tr, cats, liveAssets, displayName, …) are called only at render time.

// MARK: Overview strip
// Four answers for the whole board: what is still to pay this month, what falls due within SOON_DAYS, what needs handling (overdue
// dates and servers whose probe says offline) and the yearly total. The two money tiles open the cost panel, the others 即将到来.
function overviewHtml(scope){
 if(!scope.length)return '';
 const cur=totalCurrency(),today=localDay(),end=dayNumber(addMonths(isoDay(today).slice(0,8)+'01',1))-1;
 const totals=costTotals(scope,{currency:cur,rates:fx.rates}),month=costForecast(scope,{from:isoDay(today),to:isoDay(end),currency:cur,rates:fx.rates});
 const levels=dueLevels(scope),next=upcomingEvents(scope,new Date(),SOON_DAYS).find(e=>e.status.days>=0);
 const read=scope.filter(a=>!a.stopped&&probeState(a)),lives=read.map(probeState),down=lives.filter(l=>!l.online).length,tight=lives.filter(l=>l.online&&l.tone==='amber').length,attention=levels.overdue+down;
 if(!totals.items.length&&!month.items.length&&!next&&!attention)return '';
 const tile=(cls,action,id,label,value,note,extra='')=>`<button type="button" class="ov-tile${cls?' '+cls:''}" data-action="${action}"${id?` data-id="${id}"`:''}><span class="ov-label">${label}</span><strong class="ov-value">${value}</strong>${extra}<span class="ov-note">${note}</span></button>`;
 // 实时 as a row of cells, one per read server (up to 12): answering, memory tight, offline.
 const cells=lives.length?`<span class="ov-cells" aria-hidden="true">${lives.slice(0,12).map(l=>`<i class="${!l.online?'off':l.tone==='amber'?'tight':'on'}"></i>`).join('')}</span>`:'';
 const parts=[levels.overdue&&tr('{n} 过期',{n:formatCount(levels.overdue)}),down&&tr('{n} 离线',{n:formatCount(down)})].filter(Boolean).join(' · ');
 return `<div class="overview${lives.length?' five':''}" role="group" aria-label="${tr('概览')}">${[
  tile('','cost-panel','',tr('本月还要付'),esc(formatMoney(month.total,cur)),month.items.length?tr('{n} 笔',{n:formatCount(month.items.length)}):tr('没有扣款')),
  tile(levels.soon?'soon':'','view','upcoming',tr('{n} 天内到期',{n:SOON_DAYS}),formatCount(levels.soon),next?esc(tr('最近：{name} · {when}',{name:displayName(next.asset),when:agendaWhen(next.status)})):tr('没有')),
  tile(attention?'overdue':'','view','upcoming',tr('需要处理'),formatCount(attention),parts||tr('没有')),
  tile('','cost-panel','',tr('每年合计'),esc(formatMoney(totals.yearly,cur)),tr('约 {money} / 月',{money:esc(formatMoney(totals.monthly,cur))})),
  // 实时: only once 实时状态 reads something. How many of the read servers answer, and what is wrong with the others.
  lives.length?tile('ov-live'+(down?' overdue':tight?' soon':''),'view',read.every(a=>a.type==='server')?'server':'all',tr('实时'),`${formatCount(lives.length-down)} / ${formatCount(lives.length)}`,[down&&tr('{n} 离线',{n:formatCount(down)}),tight&&tr('{n} 内存紧张',{n:formatCount(tight)})].filter(Boolean).join(' · ')||tr('都有读数'),cells):''
 ].join('')}</div>`;
}
// A group's recurring cost a month, beside its title; nothing when no record in it has a readable cycle.
function groupCostHtml(list){
 const cur=totalCurrency(),t=costTotals(list,{currency:cur,rates:fx.rates});
 return t.items.length?`<span class="g-cost" title="${tr('周期费用合计，按 {cur} 换算；点开看明细、换币种',{cur})}">${tr('约 {money} / 月',{money:esc(formatMoney(t.monthly,cur))})}</span>`:'';
}

// MARK: Category property strip (`.cat-band`)
// Options handed to categoryFacts / categoryFilterItems so pure category-summary.js can inspect probes, hardware, and device shapes.
function catOpts(v=''){
 if(v==='device'&&typeof hwOn==='function'&&hwOn()&&!demoMode&&nativeStore&&!hwNow&&typeof hwRefresh==='function')hwRefresh(false);
 const hw=typeof hwOn==='function'&&hwOn()&&typeof hwData==='function'?hwData():null;
 let hwSummary=null;
 if(hw){
  const ports=hw.ports||[],displays=hw.displays||[];
  const warn=typeof hwPortTone==='function'?ports.filter(p=>hwPortTone(p,displays)==='amber').length:0;
  const first=ports.find(p=>p.connected)||ports[0];
  const unmatched=typeof hardwareCandidates==='function'?hardwareCandidates(hw,state.assets).unmatched.length:0;
  hwSummary={connected:ports.filter(p=>p.connected).length,total:ports.length,warn,firstPortId:first?.id||'',unmatched};
 }
 return {
  currency:totalCurrency(),rates:fx.rates,paymentsSince:state.paymentsSince||'',
  probe:typeof probeState==='function'?probeState:null,
  serverPlace:typeof serverPlace==='function'?serverPlace:null,
  diskUsed:typeof deviceDiskUsed==='function'?deviceDiskUsed:null,
  deviceKind:typeof deviceKindOf==='function'?deviceKindOf:null,
  hwSummary
 };
}
function catChipLabel(c){
 if(c.kind==='provider')return c.value;
 if(c.kind==='region')return `${regionFlag(c.value)} ${regionName(c.value)}`.trim();
 if(c.kind==='network')return tr(c.value);
 if(c.kind==='cycle')return billingCycles[c.value]?.label||c.value;
 if(c.kind==='deviceKind')return DEVICE_KINDS[c.value]||tr('其他');
 if(c.kind==='repo')return {private:tr('私有'),public:tr('公开'),archived:tr('已归档')}[c.value]||c.value;
 if(c.kind==='flag'){
  const map={
   due:()=>tr('即将或已过期'),autoRenewOff:()=>tr('自动续费关'),icp:()=>tr('有备案'),alert:()=>tr('注册局提醒'),
   unmounted:()=>tr('未挂服务器'),offline:()=>tr('离线'),ssh:()=>tr('有 SSH'),local:()=>tr('本地'),
   diskTight:()=>tr('磁盘紧张'),free:()=>tr('免费'),promo:()=>tr('优惠中'),credit:()=>tr('预付额度'),
   ciFail:()=>tr('CI 失败'),localPath:()=>tr('有本地目录'),recent:()=>tr('近 30 天'),sleep:()=>tr('会休眠'),
   hosted:()=>tr('已挂主机'),stopped:()=>tr('已停用'),oneOff:()=>tr('买断'),recurring:()=>tr('周期付费'),
   trouble:()=>tr('卡/号异常'),unlinked:()=>tr('未关联支出'),sole:()=>tr('唯一验证号'),
   noVerify:()=>tr('缺验证号'),soleVerify:()=>tr('仅单验证号'),recoveryGap:()=>tr('缺找回方式')
  };
  return map[c.value]?map[c.value]():c.value;
 }
 return c.value;
}
function categoryBandHtml(v,list,{activeFilter=''}={}){
 if(!list?.length||typeof categoryFacts!=='function')return '';
 const f=categoryFacts(v,list,state.assets,catOpts(v)),cur=totalCurrency();
 const tile=(cls,action,id,label,value,note)=>{
  const body=`<span class="cat-label">${esc(label)}</span><strong class="cat-value">${value}</strong><span class="cat-note">${esc(note)}</span>`;
  return action?`<button type="button" class="cat-tile${cls?' '+cls:''}" data-action="${action}"${id?` data-id="${esc(id)}"`:''}>${body}</button>`:`<div class="cat-tile${cls?' '+cls:''}">${body}</div>`;
 };
 const dueTile=(label=tr('{n} 天内到期',{n:SOON_DAYS}))=>{
  const cls=f.due.overdue?'overdue':f.due.soon?'soon':'',n=f.due.nearest;
  return tile(cls,n?'detail':'',n?n.asset.id:'',label,formatCount(f.due.attention),n?`${displayName(n.asset)} · ${agendaWhen({days:n.days})}`:tr('都还宽裕'));
 };
 const costTile=()=>{
  const has=f.cost.items.length>0;
  return tile('',has?'cost-panel':'','',tr('每年合计'),has?esc(formatMoney(f.cost.yearly,cur)):'—',has?tr('约 {money} / 月',{money:esc(formatMoney(f.cost.monthly,cur))}):tr('未记费用'));
 };
 const top2=(items,fmt)=>items.slice(0,2).map(fmt).join(' · ');
 let tiles=[];
 if(v==='domain'){
  tiles=[
   tile('','','',tr('域名数量'),formatCount(f.total),f.registrars[0]?tr('主力 {name} ({n})',{name:f.registrars[0].value,n:formatCount(f.registrars[0].count)}):tr('未记注册商')),
   dueTile(),
   tile('','','',tr('解析与托管'),tr('{n} 已挂',{n:formatCount(f.mountedCount)}),[f.dnsCount?tr('{n} DNS 托管',{n:formatCount(f.dnsCount)}):'',f.icpCount?tr('{n} 已备案',{n:formatCount(f.icpCount)}):'',f.autoRenewOff?tr('{n} 自动续费关',{n:formatCount(f.autoRenewOff)}):''].filter(Boolean).join(' · ')||tr('尚未挂载服务器')),
   costTile()
  ];
 }else if(v==='server'){
  tiles=[
   tile('','','',cats.server.name,formatCount(f.total),[f.cloudCount?tr('云上 {n}',{n:formatCount(f.cloudCount)}):'',f.localCount?tr('本地 {n}',{n:formatCount(f.localCount)}):''].filter(Boolean).join(' · ')||tr('暂无位置信息')),
   f.probeRead
    ?tile(f.probeOffline?'overdue':f.probeTight?'soon':'','','',tr('实时在线'),`${formatCount(f.probeOnline)} / ${formatCount(f.probeRead)}`,[f.probeOffline?tr('{n} 离线',{n:formatCount(f.probeOffline)}):'',f.probeTight?tr('{n} 内存紧张',{n:formatCount(f.probeTight)}):''].filter(Boolean).join(' · ')||tr('全部在线'))
    :tile('','','',tr('SSH 接入'),formatCount(f.sshCount),f.providers[0]?tr('主力 {name}',{name:f.providers[0].value}):tr('按地址或别名')),
   tile('','','',tr('承载资产'),formatCount(f.mountedAssets),f.serversWithMounts?tr('分布 {n} 台服务器',{n:formatCount(f.serversWithMounts)}):tr('未挂载资产')),
   costTile()
  ];
 }else if(v==='device'){
  const local=f.localMac,hwOpen=typeof hwOn==='function'&&hwOn();
  tiles=[
   tile('','','',tr('设备数量'),formatCount(f.total),top2(f.kinds,k=>`${DEVICE_KINDS[k.value]||tr('其他')} ${formatCount(k.count)}`)),
   tile(f.localDiskUsed>=90||f.diskTightCount?'soon':'',local?'detail':'',local?local.id:'',tr('本机磁盘'),f.localDiskUsed!=null?`${f.localDiskUsed}%`:'—',local?[local.chip,typeof deviceMemory==='function'?deviceMemory(local.memoryBytes):''].filter(Boolean).join(' · ')||displayName(local):tr('未读到本机')),
   tile(f.hwPortsWarn?'soon':'',f.hwFirstPortId?'hw-port':'',f.hwFirstPortId,tr('本机接口'),f.hwPortsConnected!=null?`${formatCount(f.hwPortsConnected)} / ${formatCount(f.hwPortsTotal)}`:'—',f.hwPortsWarn?tr('{n} 个接口需注意',{n:formatCount(f.hwPortsWarn)}):f.hwPortsTotal?tr('查看端口与引脚图'):tr('仅 Mac App 可读')),
   tile('',hwOpen?'hw-add-open':'','',tr('外设发现'),f.hwPortsTotal!=null?formatCount(f.hwUnmatched):f.due.attention?formatCount(f.due.attention):'—',f.hwPortsTotal!=null?(f.hwUnmatched?tr('可一键记为设备'):tr('已全部登记')):tr('检查外接显示器与外设'))
  ];
 }else if(v==='subscription'){
  tiles=[
   tile('','','',tr('订阅数量'),formatCount(f.total),[f.recurringCount?tr('{n} 周期',{n:formatCount(f.recurringCount)}):'',f.freeCount?tr('{n} 免费',{n:formatCount(f.freeCount)}):''].filter(Boolean).join(' · ')||tr('无周期记录')),
   dueTile(tr('30 天内扣款')),
   tile('','','',tr('计费周期'),f.promoCount?tr('{n} 项优惠中',{n:formatCount(f.promoCount)}):(f.cycles[0]?billingCycles[f.cycles[0].value].label:tr('未设周期')),top2(f.cycles,c=>`${billingCycles[c.value].label} ${formatCount(c.count)}`)||tr('未设周期')),
   costTile()
  ];
 }else if(v==='ai'){
  tiles=[
   tile('','','',cats.ai.name,formatCount(f.total),f.stoppedCount?tr('启用 {on} · 停用 {off}',{on:formatCount(f.activeCount),off:formatCount(f.stoppedCount)}):tr('全部启用')),
   tile('','','',tr('服务平台'),formatCount(f.providers.length),top2(f.providers,p=>`${p.value} ${formatCount(p.count)}`)||tr('未填平台')),
   tile(f.due.overdue?'overdue':f.due.soon?'soon':'',f.due.nearest?'detail':'',f.due.nearest?f.due.nearest.asset.id:'',tr('续费与额度'),f.due.attention?formatCount(f.due.attention):formatCount(f.creditCount),f.due.nearest?`${displayName(f.due.nearest.asset)} · ${agendaWhen({days:f.due.nearest.days})}`:f.creditCount?tr('{n} 项预付额度',{n:formatCount(f.creditCount)}):tr('都还宽裕')),
   costTile()
  ];
 }else if(v==='repository'){
  const ciVal=f.ciFail?tr('{n} 失败',{n:formatCount(f.ciFail)}):f.ciOk?tr('{n} 通过',{n:formatCount(f.ciOk)}):'—';
  tiles=[
   tile('','','',tr('仓库数量'),formatCount(f.total),[f.privateCount?tr('私有 {n}',{n:formatCount(f.privateCount)}):'',f.publicCount?tr('公开 {n}',{n:formatCount(f.publicCount)}):'',f.archivedCount?tr('归档 {n}',{n:formatCount(f.archivedCount)}):''].filter(Boolean).join(' · ')),
   tile('','','',tr('近期活跃'),tr('{n} 个近 30 天',{n:formatCount(f.recent30dCount)}),f.accounts[0]?tr('账号 {name}',{name:veilAccount(f.accounts[0].value)}):tr('按推送时间')),
   tile(f.ciFail?'overdue':'','','',tr('CI 状态'),ciVal,[f.ciRunning?tr('{n} 运行中',{n:formatCount(f.ciRunning)}):'',f.ciOk?tr('{n} 通过',{n:formatCount(f.ciOk)}):''].filter(Boolean).join(' · ')||tr('未读取运行记录')),
   tile('','','',tr('本地与部署'),formatCount(f.localPathCount+f.mountedCount),[f.localPathCount?tr('{n} 本地目录',{n:formatCount(f.localPathCount)}):'',f.mountedCount?tr('{n} 已部署',{n:formatCount(f.mountedCount)}):''].filter(Boolean).join(' · ')||tr('纯远端仓库'))
  ];
 }else if(v==='database'){
  tiles=[
   tile('','','',cats.database.name,formatCount(f.total),top2(f.providers,p=>`${p.value} ${formatCount(p.count)}`)||tr('未填平台')),
   tile('','','',tr('计费构成'),tr('{n} 免费',{n:formatCount(f.freeCount)}),tr('{n} 付费',{n:formatCount(f.paidCount)})),
   tile(f.sleepCount>f.keepAliveCount?'soon':'','','',tr('休眠与保活'),formatCount(f.sleepCount),f.keepAliveCount?tr('{n} 项已设保活',{n:formatCount(f.keepAliveCount)}):f.sleepCount?tr('建议配置保活'):tr('无休眠规则')),
   tile('','','',tr('挂载主机'),formatCount(f.hostedCount),f.hostedCount?tr('挂在服务器或部署服务'):tr('尚未挂载主机'))
  ];
 }else if(v==='deployment'||v==='storage'){
  tiles=[
   tile('','','',cats[v].name,formatCount(f.total),top2(f.providers,p=>`${p.value} ${formatCount(p.count)}`)||tr('未填平台')),
   dueTile(),
   tile('','','',tr('关联绑定'),formatCount(f.linkedCount),f.stoppedCount?tr('{n} 项已停用',{n:formatCount(f.stoppedCount)}):tr('已关联其他资产')),
   costTile()
  ];
 }else if(v==='license'){
  tiles=[
   tile('','','',cats.license.name,formatCount(f.total),top2(f.providers,p=>`${p.value} ${formatCount(p.count)}`)||tr('未填厂商')),
   dueTile(),
   tile('','','',tr('授权类型'),tr('{n} 买断',{n:formatCount(f.oneOffCount)}),tr('{n} 周期续费',{n:formatCount(f.recurringCount)})),
   costTile()
  ];
 }else if(v==='bankcard'){
  const stCls=f.troubleCount||f.due.overdue?'overdue':f.due.soon?'soon':'';
  const stNote=f.troubleCount?tr('{n} 张卡异常',{n:formatCount(f.troubleCount)}):f.due.nearest?`${displayName(f.due.nearest.asset)} · ${agendaWhen({days:f.due.nearest.days})}`:tr('全部正常');
  tiles=[
   tile('','','',cats.bankcard.name,formatCount(f.total),top2(f.networks,n=>`${tr(n.value)} ${formatCount(n.count)}`)||tr('未填卡组织')),
   tile('','','',tr('支付关联'),tr('{n} 项在付',{n:formatCount(f.totalPaying)}),f.unlinkedCount?tr('{n} 张卡未关联支出',{n:formatCount(f.unlinkedCount)}):tr('全部已有挂账')),
   tile(f.missed60d?'overdue':'','','',tr('30 天待扣'),formatCount(f.upcoming30d),f.missed60d?tr('近 60 天 {n} 笔未扣成',{n:formatCount(f.missed60d)}):tr('自动扣款正常')),
   tile(stCls,f.due.nearest?'detail':'',f.due.nearest?f.due.nearest.asset.id:'',tr('卡状态与有效期'),formatCount(f.troubleCount+f.due.attention),stNote)
  ];
 }else if(v==='phone'){
  tiles=[
   tile('','','',cats.phone.name,formatCount(f.total),top2(f.regions,r=>`${regionFlag(r.value)} ${regionName(r.value)} ${formatCount(r.count)}`)||tr('未填地区')),
   dueTile(tr('保号期限')),
   tile(f.soleCount?'soon':'','','',tr('验证码依赖'),tr('{n} 项验证',{n:formatCount(f.totalVerifying)}),f.soleCount?tr('{n} 个号码为唯一验证号',{n:formatCount(f.soleCount)}):tr('均有备用验证')),
   costTile()
  ];
 }else if(v==='appleid'||v==='google'){
  tiles=[
   tile('','','',cats[v].name,formatCount(f.total),top2(f.regions,r=>`${regionFlag(r.value)} ${regionName(r.value)} ${formatCount(r.count)}`)||tr('未填地区')),
   tile('','','',tr('地区分布'),formatCount(f.regions.length),f.regions.slice(0,3).map(r=>regionFlag(r.value)||r.value).join(' ')||tr('未设地区')),
   tile(f.noVerify?'soon':'','','',tr('验证号覆盖'),`${formatCount(f.withVerify)} / ${formatCount(f.total)}`,[f.noVerify?tr('{n} 个缺验证号',{n:formatCount(f.noVerify)}):'',f.soleVerify?tr('{n} 个仅单号',{n:formatCount(f.soleVerify)}):''].filter(Boolean).join(' · ')||tr('验证号码充足')),
   tile(f.recoveryGapCount?'soon':'','','',tr('下游登录与找回'),tr('{n} 项登录',{n:formatCount(f.totalLogins)}),f.recoveryGapCount?tr('{n} 个找回待完善',{n:formatCount(f.recoveryGapCount)}):tr('找回设置完整'))
  ];
 }
 const chipsHtml=f.chips.length?`<div class="cat-chips" role="group" aria-label="${tr('按属性筛选')}">${f.chips.map(c=>{
  const on=activeFilter===c.key;
  return `<button type="button" class="cat-chip${c.tone?' '+c.tone:''}" data-action="cat-filter" data-key="${esc(c.key)}" aria-pressed="${on}"><span>${esc(catChipLabel(c))}</span><span class="cat-chip-n">${formatCount(c.count)}</span></button>`;
 }).join('')}${activeFilter?`<button type="button" class="text-button cat-clear" data-action="cat-filter-clear">${tr('清除筛选')}</button>`:''}</div>`:'';
 return tiles.length?`<section class="cat-band" aria-label="${esc(cats[v].name)}">${`<div class="cat-kpis">${tiles.join('')}</div>`}${chipsHtml}</section>`:'';
}

// MARK: Grid card
// A dated card leads with its day count; the bar is how much of the current cycle has gone. A record whose line is a question or
// a state (续上了吗？, 冻结, 本次未返回) keeps that line and gets no number, so the number never contradicts it.
function cardHero(a,e){
 const s=assetDateStatus(a);
 if(s.level==='none'||e.text!==s.label||a.stopped)return '';
 const months=billingCycles[a.cycle]?.months,tone=s.level==='overdue'?' overdue':s.level==='soon'?' soon':'';
 const n=Math.abs(s.days),number=s.days===0?`<b>${tr('今天',null,'hero')}</b>`:`<b>${n}</b><small>${s.days<0?tr('天前',{n}):tr('天后',{n})}</small>`;
 const gone=s.level==='overdue'?1:months?Math.max(0,Math.min(1,1-s.days/(months*30.44))):null;
 return `<span class="g-hero${tone}">${number}</span>${gone===null?'':`<span class="g-bar${tone}" aria-hidden="true"><i style="width:${Math.round(gone*100)}%"></i></span>`}`;
}
// On a card with a day count the line under it gives the date itself (2026-11-15 到期) instead of repeating the count.
function cardWhen(a,e){const s=assetDateStatus(a);if(!cardHero(a,e))return e;const words=dateStatusWords[s.kind]||dateStatusWords.expire;return {text:words[4](s.date),cls:''};}

// MARK: Timeline
// Twelve months from the first of this month: each dated record one row in its category, a dot on every date it has in that span
// (a monthly charge is a row of small dots), the first one labelled; an overdue date sits at the left edge in red. Undated records
// are counted under the chart, not drawn.
function timelineHtml(groups){
 const today=localDay(),lo=dayNumber(isoDay(today).slice(0,8)+'01'),hi=dayNumber(addMonths(isoDay(lo),12))-1,span=hi-lo+1;
 const at=day=>Math.max(0,Math.min(100,(day-lo)/span*100)).toFixed(2)+'%';
 const months=[...Array(12)].map((_,i)=>{const d=new Date(dayNumber(addMonths(isoDay(lo),i))*DAY_MS);return d.getUTCMonth()===0||i===0?d.toLocaleDateString(trLocale(),{year:'numeric',month:'short',timeZone:'UTC'}):d.toLocaleDateString(trLocale(),{month:'short',timeZone:'UTC'});});
 const cur=totalCurrency();let undated=0,rows=0;
 const body=groups.map(({id,title,list})=>{
  const lines=list.map(a=>{
   if(a.stopped)return '';
   const s=assetDateStatus(a);if(s.level==='none'){undated++;return '';}
   const dates=s.days<0?[s.date]:occurrencesBetween({...a,date:s.date},Math.max(lo,dayNumber(s.date)),hi);if(!dates.length)return '';
   rows++;const tone=s.level==='overdue'?' overdue':s.level==='soon'?' soon':'',cost=costText(a);
   const marks=dates.map((d,i)=>`<i class="tl-mark${i?' later':tone}" style="left:${at(dayNumber(d))}"></i>`).join('');
   const first=(dayNumber(dates[0])-lo)/span,label=`<span class="tl-label${tone}${first>2/3?' before':''}" style="left:${at(dayNumber(dates[0]))}">${esc(s.days<0?s.label:shortDate(dates[0]))}${cost?` · ${esc(cost)}`:''}</span>`;
   return `<div class="tl-row" data-asset="${esc(a.id)}"><button class="item-open tl-name" data-action="detail" data-id="${esc(a.id)}" aria-label="${esc([displayName(a),s.label,cost].filter(Boolean).join(tr('，')))}">${tile(a,'sm')}<span class="r-text">${esc(displayName(a))}</span></button><div class="tl-track">${marks}${label}</div></div>`;
  }).join('');
  return lines?`<section class="tl-group" data-group="${esc(id)}" aria-label="${esc(title)}"><h2 class="tl-cat">${esc(title)}</h2>${lines}</section>`:'';
 }).join('');
 if(!rows)return {html:viewEmpty(ui('clock'),tr('还没有到期或扣款日期')),count:0};
 const head=`<div class="tl-head" aria-hidden="true"><span></span><div class="tl-months">${months.map(m=>`<span>${esc(m)}</span>`).join('')}</div></div>`;
 return {html:`<div class="timeline"><div class="tl-chart" style="--tl-at:${((today-lo)/span).toFixed(4)}">${head}${body}<div class="tl-today" aria-hidden="true"><span>${tr('今天',null,'hero')}</span></div></div></div>${undated?`<p class="tl-note">${tr('另有 {n} 项没有日期，没画在上面',{n:formatCount(undated)})}</p>`:''}`,count:rows};
}
function shortDate(value){return new Date(dayNumber(value)*DAY_MS).toLocaleDateString(trLocale(),{month:'short',day:'numeric',timeZone:'UTC'});}

// MARK: Calendar
// One month of 即将到来, weeks from Monday: every date a record has that month, with the amount when it costs something (the
// forecast prices each charge on its day). The side lists the month in date order with its total. calendarMonth is an offset from
// this month, kept for the session only.
let calendarMonth=0;
function calendarHtml(assets){
 const today=localDay(),first=dayNumber(addMonths(isoDay(today).slice(0,8)+'01',calendarMonth)),last=dayNumber(addMonths(isoDay(first),1))-1;
 const cur=totalCurrency(),forecast=costForecast(assets,{from:isoDay(first),to:isoDay(last),currency:cur,rates:fx.rates});
 const price=new Map(forecast.items.map(i=>[i.id+'|'+i.date,i.converted])),days=new Map();
 for(const a of assets){
  if(a.hiddenAt||a.stopped)continue;const s=assetDateStatus(a);if(s.level==='none')continue;
  const dates=s.days<0?(dayNumber(s.date)>=first&&dayNumber(s.date)<=last?[s.date]:[]):occurrencesBetween({...a,date:s.date},first,last);
  for(const d of dates){const n=dayNumber(d),tone=n<today?' overdue':n-today<=SOON_DAYS&&calendarMonth>=0?' soon':'';(days.get(n)||days.set(n,[]).get(n)).push({a,tone,amount:price.get(a.id+'|'+d)});}
 }
 const title=new Date(first*DAY_MS).toLocaleDateString(trLocale(),{year:'numeric',month:'long',timeZone:'UTC'});
 const lead=(new Date(first*DAY_MS).getUTCDay()+6)%7,cells=Math.ceil((lead+last-first+1)/7)*7;
 const week=[...Array(7)].map((_,i)=>new Date((4+i)*DAY_MS).toLocaleDateString(trLocale(),{weekday:'short',timeZone:'UTC'}));
 let grid=week.map(w=>`<div class="cal-dow">${esc(w)}</div>`).join('');
 for(let i=0;i<cells;i++){
  const n=first-lead+i,inMonth=n>=first&&n<=last,date=new Date(n*DAY_MS).getUTCDate(),list=inMonth?days.get(n)||[]:[];
  grid+=`<div class="cal-day${inMonth?'':' out'}${inMonth&&n===today?' today':''}"><span class="cal-n">${date}</span>${list.map(({a,tone,amount})=>`<button type="button" class="cal-ev${tone}" data-action="detail" data-id="${esc(a.id)}" title="${esc(displayName(a))}">${esc(displayName(a))}${amount?` <span class="cal-amt">${esc(formatMoney(amount,cur))}</span>`:''}</button>`).join('')}</div>`;
 }
 const all=[...days].sort((x,y)=>x[0]-y[0]).flatMap(([n,list])=>list.map(e=>({...e,n})));
 const rest=forecast.items.filter(i=>dayNumber(i.date)>=today).reduce((sum,i)=>sum+i.converted,0);
 const side=`<aside class="cal-side"><h3>${tr('本月合计')}</h3><strong class="cal-total">${esc(formatMoney(forecast.total,cur))}</strong>${calendarMonth===0?`<span class="cal-rest">${tr('还要付 {money}',{money:esc(formatMoney(rest,cur))})}</span>`:''}${all.length?`<ol class="cal-list">${all.map(({a,tone,amount,n})=>`<li><button type="button" class="text-button${tone}" data-action="detail" data-id="${esc(a.id)}"><span class="cal-when">${esc(shortDate(isoDay(n)))}</span><span class="cal-name">${esc(displayName(a))}</span></button><span class="cal-amt">${amount?esc(formatMoney(amount,cur)):''}</span></li>`).join('')}</ol>`:`<p class="form-note">${tr('这个月没有到期或扣款')}</p>`}</aside>`;
 const nav=`<div class="cal-head"><h2 class="cal-title">${esc(title)}</h2><button type="button" class="icon-button" data-action="calendar-month" data-id="-1" aria-label="${tr('上个月')}" title="${tr('上个月')}">${ui('back')}</button><button type="button" class="button" data-action="calendar-month" data-id="0"${calendarMonth===0?' disabled':''}>${tr('本月')}</button><button type="button" class="icon-button cal-next" data-action="calendar-month" data-id="1" aria-label="${tr('下个月')}" title="${tr('下个月')}">${ui('back')}</button></div>`;
 return {html:`<div class="calendar">${nav}<div class="cal-body"><div class="cal-grid">${grid}</div>${side}</div></div>`,count:all.length};
}
function shiftCalendar(step){calendarMonth=step===0?0:Math.max(-12,Math.min(24,calendarMonth+step));render();}
