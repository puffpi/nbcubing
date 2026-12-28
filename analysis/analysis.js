/* Independent local tools. No writes to NB Timer, accounts, forum or monthly data. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DiscoveryCore=api;})(typeof self!=='undefined'?self:globalThis,function(){
 'use strict';
 const finite=Number.isFinite,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function effective(record){return record.penalty==='DNF'||record.penalty==='DNS'||record.smartAborted?Infinity:record.rawMs+(record.penalty==='+2'?2000:0);}
 function record(value){if(!value||typeof value!=='object')return null;const penalty=['DNF','DNS','+2'].includes(value.penalty)?value.penalty:'';let rawMs=Number(value.rawMs);if(!finite(rawMs)&&['DNF','DNS'].includes(penalty))rawMs=0;if(!finite(rawMs)||rawMs<0||rawMs>86400000||(!rawMs&&!['DNF','DNS'].includes(penalty)))return null;return{rawMs,penalty,smartAborted:!!value.smartAborted,cube:typeof value.cube==='string'&&value.cube||typeof value.cubeName==='string'&&value.cubeName||'',timestamp:typeof value.timestamp==='string'?value.timestamp.slice(0,40):''};}
 function parseTimes(text){
  if(typeof text!=='string'||text.length>1500000)throw Error('输入内容过长，请分批导入。');text=text.trim();if(!text)return[];
  if(/^(?:\ufeff)?["']?(?:序号|原始秒数|成绩秒数|rawMs|seconds|time)(?=["',\s])/i.test(text)&&text.includes(','))return parseCSV(text);
  if(text[0]==='['||text[0]==='{'){let data;try{data=JSON.parse(text);}catch{throw Error('JSON 格式无法读取。');}const rows=Array.isArray(data)?data:data.records;if(!Array.isArray(rows))throw Error('请选择成绩数组，或本页面导出的 JSON。');if(rows.length>20000)throw Error('每份复盘最多 20000 条，请分批导入。');const parsed=rows.map(record);if(parsed.some(r=>!r))throw Error('JSON 内有无效成绩，请检查 rawMs 和 penalty。');return parsed;}
  const tokens=text.split(/[\s,，;；]+/).filter(Boolean);if(tokens.length>20000)throw Error('每份复盘最多 20000 条。');
  return tokens.map((token,index)=>{const dnf=token.match(/^(DNF|DNS)(?:\(([^)]+)\))?$/i);if(dnf)return{rawMs:0,penalty:dnf[1].toUpperCase(),timestamp:''};const match=token.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)(\+)?$/);if(!match)throw Error('第 '+(index+1)+' 项无法识别：'+token.slice(0,24));const seconds=Number(match[2]);if(match[1]&&seconds>=60)throw Error('第 '+(index+1)+' 项的秒数应小于 60。');const rawMs=Math.round((Number(match[1]||0)*60+seconds)*1000);if(rawMs<=0||rawMs>86400000)throw Error('第 '+(index+1)+' 项超出有效范围。');return{rawMs,penalty:match[3]?'+2':'',timestamp:''};});
 }
 function parseCSV(text){
  const rows=[];let row=[],field='',quoted=false;text=text.replace(/^\ufeff/,'');
  for(let i=0;i<=text.length;i++){const ch=text[i];if(quoted){if(ch==='"'&&text[i+1]==='"'){field+='"';i++;}else if(ch==='"')quoted=false;else if(ch!==undefined)field+=ch;else throw Error('CSV 引号没有闭合。');}else if(ch==='"'&&!field){quoted=true;}else if(ch===','||ch==='\n'||ch==='\r'||ch===undefined){row.push(field);field='';if(ch!==','){if(row.some(v=>v.trim()))rows.push(row);row=[];if(ch==='\r'&&text[i+1]==='\n')i++;}}else field+=ch;}
  const header=(rows.shift()||[]).map(v=>v.trim().toLowerCase()),at=names=>header.findIndex(v=>names.includes(v)),valueIndex=at(['原始秒数','成绩秒数','rawms','seconds','time']),penaltyIndex=at(['判罚','penalty']),stampIndex=at(['时间','timestamp']);
  if(valueIndex<0)throw Error('CSV 需要原始秒数、rawMs、seconds 或 time 列。');if(rows.length>20000)throw Error('每份复盘最多 20000 条。');
  return rows.map((cells,i)=>{let penalty=(cells[penaltyIndex]||'').trim().replace(/^'/,''),value=(cells[valueIndex]||'').trim();if(/^(DNF|DNS)$/i.test(value)){penalty=value.toUpperCase();value='0';}if(penalty&&!['DNF','DNS','+2'].includes(penalty))throw Error('CSV 第 '+(i+2)+' 行判罚无效。');const ms=Number(value)*(header[valueIndex]==='rawms'?1:1000);if(!Number.isFinite(ms))throw Error('CSV 第 '+(i+2)+' 行成绩不是数字。');const r=record({rawMs:ms,penalty,timestamp:cells[stampIndex]||''});if(!r)throw Error('CSV 第 '+(i+2)+' 行成绩无效。');return r;});
 }
 function quantile(sorted,p){if(!sorted.length)return null;const pos=(sorted.length-1)*p,lo=Math.floor(pos),hi=Math.ceil(pos);return sorted[lo]+(sorted[hi]-sorted[lo])*(pos-lo);}
 function average(records,n){if(records.length<n)return null;const values=records.slice(-n).map(effective).sort((a,b)=>a-b),trim=Math.ceil(n*.05),kept=values.slice(trim,n-trim);return kept.some(v=>!finite(v))?Infinity:kept.reduce((a,b)=>a+b,0)/kept.length;}
 function summarize(records){
  const values=records.map(effective),sorted=values.filter(finite).sort((a,b)=>a-b),count=records.length,valid=sorted.length,mean=valid?sorted.reduce((a,b)=>a+b,0)/valid:null,q1=quantile(sorted,.25),median=quantile(sorted,.5),q3=quantile(sorted,.75);
  let best5=null,best12=null,best5Index=null,best12Index=null;for(let i=0;i<records.length;i++){if(i>=4){const a=average(records.slice(i-4,i+1),5);if(best5===null||a<best5){best5=a;best5Index=i;}}if(i>=11){const a=average(records.slice(i-11,i+1),12);if(best12===null||a<best12){best12=a;best12Index=i;}}}
  const half=Math.floor(count/2),first=values.slice(0,half).filter(finite).sort((a,b)=>a-b),second=values.slice(count-half).filter(finite).sort((a,b)=>a-b),firstMedian=quantile(first,.5),secondMedian=quantile(second,.5),change=firstMedian&&secondMedian!==null?(secondMedian-firstMedian)/firstMedian*100:null;
  const fence=q3===null?Infinity:q3+1.5*(q3-q1),outliers=values.map((v,i)=>finite(v)&&v>fence?i:-1).filter(i=>i>=0);let best=Infinity;const pbs=[];values.forEach((v,i)=>{if(v<best){best=v;pbs.push(i);}});
  return{count,valid,dnf:count-valid,mean,median,q1,q3,iqr:valid?q3-q1:null,best:sorted[0]??null,worst:sorted.at(-1)??null,best5,best12,best5Index,best12Index,last5:average(records,5),last12:average(records,12),change,firstMedian,secondMedian,outliers,pbs,values};
 }
 function histogram(values){const valid=values.filter(x=>finite(x)&&x>0);if(!valid.length)return[];let lo=Infinity,hi=-Infinity;for(const x of valid){lo=Math.min(lo,x);hi=Math.max(hi,x);}const range=hi-lo,steps=[100,200,500,1000,2000,5000,10000,15000,20000,30000,60000],step=range===0?500:(steps.find(v=>range/v<=12)||60000),first=Math.floor(lo/step)*step,last=Math.floor(hi/step)*step,bins=Array.from({length:Math.round((last-first)/step)+1},(_,i)=>({lo:first+i*step,hi:first+(i+1)*step,count:0}));for(const x of valid)bins[Math.floor((x-first)/step)].count++;return bins;}
 function sampleIndices(values,buckets=300){if(values.length<=buckets*2)return values.map((_,i)=>i);const found=new Set([0,values.length-1]);const step=values.length/buckets;for(let b=0;b<buckets;b++){let min=Infinity,max=-Infinity,low=-1,high=-1,gap=-1;for(let i=Math.floor(b*step);i<Math.min(values.length,Math.floor((b+1)*step));i++){if(finite(values[i])){if(values[i]<min){min=values[i];low=i;}if(values[i]>max){max=values[i];high=i;}}else if(gap<0)gap=i;}if(gap>=0)found.add(gap);if(low>=0)found.add(low);if(high>=0)found.add(high);}return [...found].sort((a,b)=>a-b);}

 function rolling(records,setting){
  const n=setting.count,trim=setting.type==='ao'?Math.ceil(n*.05):0,values=records.map(effective),axis=[...new Set(values.filter(finite))].sort((a,b)=>a-b),counts=new Float64Array(axis.length+1),sums=new Float64Array(axis.length+1),indices=new Map(axis.map((v,i)=>[v,i+1]));let sum=0,dnf=0;
  const update=(v,delta)=>{if(!finite(v)){dnf+=delta;return;}sum+=v*delta;for(let i=indices.get(v);i<counts.length;i+=i&-i){counts[i]+=delta;sums[i]+=v*delta;}};
  const smallest=k=>{if(k<=0)return 0;let idx=0,total=0;for(let step=2**Math.floor(Math.log2(Math.max(1,axis.length)));step;step=Math.floor(step/2)){const next=idx+step;if(next<counts.length&&counts[next]<k){idx=next;k-=counts[next];total+=sums[next];}}return total+k*axis[idx];};
  return values.map((v,i)=>{update(v,1);if(i>=n)update(values[i-n],-1);if(i<n-1)return null;if(dnf>trim)return Infinity;const finiteCount=n-dnf,upper=Math.max(0,trim-dnf);return (smallest(finiteCount-upper)-smallest(trim))/(n-2*trim);});
 }
 function parseDate(raw){const match=typeof raw==='string'&&raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);const date=match?new Date(+match[1],+match[2]-1,+match[3],+(match[4]||0),+(match[5]||0),+(match[6]||0)):raw?new Date(raw):new Date(NaN);if(!finite(+date)||(match&&(date.getFullYear()!==+match[1]||date.getMonth()!==+match[2]-1||date.getDate()!==+match[3])))return null;return date;}
 function periods(records,period='day',now=new Date()){
  if(!['day','week','month'].includes(period))period='day';
  const start=d=>{const x=new Date(d.getFullYear(),d.getMonth(),period==='month'?1:d.getDate());if(period==='week')x.setDate(x.getDate()-(x.getDay()+6)%7);return x;};
  const shift=(d,n)=>{const x=new Date(d);if(period==='month')x.setMonth(x.getMonth()+n);else x.setDate(x.getDate()+n*(period==='week'?7:1));return x;};
  const size=period==='week'?8:period==='month'?6:7;
  const end=start(now),bins=Array.from({length:size},(_,i)=>{const date=shift(end,i-size+1);return{start:+date,end:+shift(date,1),label:period==='month'?(date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')):(date.getMonth()+1)+'/'+date.getDate(),sum:0,valid:0,count:0,mean:null};});let undated=0;
  for(const record of records){const raw=record.timestamp,match=typeof raw==='string'&&raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);let date=match?new Date(+match[1],+match[2]-1,+match[3],+(match[4]||0),+(match[5]||0),+(match[6]||0)):raw?new Date(raw):new Date(NaN);if(!Number.isFinite(+date)||(match&&(date.getFullYear()!==+match[1]||date.getMonth()!==+match[2]-1||date.getDate()!==+match[3]))){undated++;continue;}const bin=bins.find(b=>+date>=b.start&&+date<b.end);if(!bin)continue;bin.count++;const value=effective(record);if(Number.isFinite(value)){bin.sum+=value;bin.valid++;}}
  for(const bin of bins)bin.mean=bin.valid?bin.sum/bin.valid:null;return{bins,undated};
 }
 function placeLabels(labels,segments,points,width,height,measure=text=>text.length*7){
  const placed=[],padding=3,overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
  const crosses=(a,b,r)=>{let lo=0,hi=1;const dx=b.x-a.x,dy=b.y-a.y;for(const [p,q]of [[-dx,a.x-r.x],[dx,r.x+r.w-a.x],[-dy,a.y-r.y],[dy,r.y+r.h-a.y]]){if(p===0){if(q<0)return false;continue;}const t=q/p;if(p<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);if(lo>hi)return false;}return true;};
  for(const label of labels){const w=measure(label.text)+padding*2,h=18,candidates=[],preferred=label.kind==='count'?-19:-22;
   for(const dy of [preferred,8,preferred-12,20,preferred-24,32])for(const dx of [0,-10,10,-w/2-4,w/2+4]){
    const box={x:Math.max(46,Math.min(width-w-5,label.x-w/2+dx)),y:Math.max(2,Math.min(height-h-32,label.y+dy)),w,h};
    const expanded={x:box.x-2,y:box.y-2,w:w+4,h:h+4};let cost=Math.abs(dx)*.2+Math.abs(dy-preferred)*.25;
    for(const old of placed)if(overlap(expanded,old.box))cost+=10000;
    
    
    candidates.push({box,cost});
   }
   candidates.sort((a,b)=>a.cost-b.cost);const chosen=candidates[0];placed.push({...label,box:chosen.box,masked:chosen.cost>=1000});
  }return placed;
 }
 return{effective,record,parseTimes,parseCSV,quantile,average,summarize,histogram,sampleIndices,periods,rolling,parseDate,placeLabels};
});
if(typeof window!=='undefined'&&typeof document!=='undefined'){
(function(){
 'use strict';
 const C=window.DiscoveryCore,$=id=>document.getElementById(id),KEY='nbDiscoveryInsightV1';
 const colors=['#f59e0b','#3b82f6','#10b981'],names=['单次','ao5','ao12'];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const time=v=>v==null?'—':!Number.isFinite(v)?'DNF':v>=60000?Math.floor(v/60000)+':'+((v%60000)/1000).toFixed(2).padStart(5,'0'):(v/1000).toFixed(2);
 const lab={records:[],source:'尚未载入成绩',key:'',page:0,selection:0,compareMode:'all',compareDate:new Date(),averages:[{type:'ao',count:5},{type:'ao',count:12}],period:'day',visible:[true,true,true],series:[],stats:null,active:false};
 let dataset=null, draft=null, readRevision=0, pendingRead=false, lastLocalKey='';
 try {
  const old=JSON.parse(localStorage.getItem(KEY)||'null');
  draft=old?.draft;
  if(Array.isArray(old?.averages)&&old.averages.length===2&&old.averages.every(v=>['ao','mo'].includes(v.type)&&Number.isInteger(v.count)&&v.count>=(v.type==='ao'?3:1)&&v.count<=10000))lab.averages=old.averages;
 }catch{}
 function save(){
  try {
   // Store a pointer for local data, never a second copy of the whole timer.
   // Keep small uploaded drafts intact. A partial draft would produce a partial PB workbook.
   let saved=null;
   if(dataset?.local)saved={local:true,key:lab.key};
   else if(dataset&&dataset.groups.reduce((n,g)=>n+g.records.length,0)<=20000)saved={...dataset,key:lab.key};
   localStorage.setItem(KEY,JSON.stringify({version:2,averages:lab.averages,draft:saved}));
  }catch{notice('浏览器空间不足，本次读取仍可分析，但暂未保存。',true);}
 }
 function restoreDraft(){
  const saved=draft;
  draft=null;
  if(!saved)return false;
  if(saved.local||saved.key&&Array.isArray(saved.records)){
   lab.key=saved.key;
   readSource(saved.key);
   return true;
  }
  try{
   // Older drafts saved a single unnamed set of records.
   const data=Array.isArray(saved.records)?window.AnalysisSources.single(saved.records):saved;
   if(saved.source?.startsWith('文件 · '))data.filename=saved.source.slice(5);
   if(!Array.isArray(data.groups)||!data.groups.length)return false;
   const groups=data.groups.map(({key,records})=>{
    if(typeof key!=='string'||!records.length||records.length>20000)throw Error();
    return {key,records:records.map(C.record).filter(Boolean)};
   });
   lab.key=saved.key||'';
   activate({...data,groups},lab.key);
   return true;
  }catch{return false;}
 }
 function notice(text,error=false){$('d-lab-notice').textContent=text;$('d-lab-notice').classList.toggle('is-error',error);}
 function timerSources(fresh=false){
  const live=typeof timerHistoryData!=='undefined'?timerHistoryData:{};
  // A pending asynchronous save may have newer solves than localStorage.
  if(!fresh||(typeof timerStoragePending!=='undefined'&&timerStoragePending))return live;
  const config=JSON.parse(localStorage.getItem('nbTimerConfig')||'null');
  if(config?.historyCompressed)return JSON.parse(LZString.decompressFromUTF16(config.historyCompressed));
  return config?.history||live;
 }
 function eventName(key){
  if(!key)return '未指定项目';
  const practice=window.getFtoPracticeProject?.(key);
  if(practice)return practice.name;
  const id=key.replace(/^smart-/,'');
  const found=[...eventDict,...timerOtherEvents].find(e=>e.id===id);
  return (key.startsWith('smart-')?'智能 · ':'')+(found?.name||id);
 }
 function sourceIcon(key){
  const id=window.getFtoPracticeProject?.(key)?.id||key.replace(/^smart-/,'');
  const other=timerOtherEvents.find(e=>e.id===id);
  // Mini GC shares the timer navigation glyph. The full challenge has no icon.
  let glyph=other?.iconClass;
  if(!glyph&&id==='mini-guildford')glyph='unofficial-miniguild';
  if(!glyph&&eventDict.some(e=>e.id===id))glyph='event-'+(id==='mbf'?'333mbo':id);
  if(!glyph&&!other?.icon)return null;
  const icon=document.createElement('span');
  icon.className=glyph?'cubing-icon '+glyph:'d-source-symbol';
  if(!glyph)icon.textContent=other.icon;
  icon.setAttribute('aria-hidden','true');
  return icon;
 }
 function ordered(groups){
  const order=new Map(timerClearProjects().map((p,i)=>[p.key,i]));
  return groups.map(g=>({...g,name:eventName(g.key)})).sort((a,b)=>(order.get(a.key)??order.size)-(order.get(b.key)??order.size));
 }
 function sourceEntries(){
  if(dataset)return dataset.groups;
  return ordered(Object.entries(timerSources()).filter(([,rows])=>Array.isArray(rows)&&rows.length)
   .map(([key,records])=>({key,records})));
 }
 function chooseSource(key){
  if(!dataset)return readSource(key);
  // A file without an event is relabeled only in the analysis snapshot.
  if(dataset.assignable)dataset.groups[0].key=key;
  activate(dataset,key);
 }
 function cancelRead(){
  ++readRevision;
  if(pendingRead){
   pendingRead=false;
   page.querySelector('[data-action="pb"]').disabled=false;
   notice('');
  }
 }
 function activate(data,wanted){
  cancelRead();
  setInlinePickerOpen($('d-lab-source'),false);
  data.groups=ordered(data.groups);
  dataset=data;
  const group=data.groups.find(g=>g.key===wanted)||data.groups[0];
  const key=group?.key||'';
  if(data.local)lastLocalKey=key;
  $('d-lab-title').textContent=data.filename?'载入数据 · '+data.filename:'载入数据';
  const origin=data.local?'NB Timer':data.filename?'文件':'历史草稿';
  sources(group?.key);
  load(group?.records||[],origin+(group?' · '+group.name:''),key);
  if($('d-lab-notice').classList.contains('is-error'))return;
  if(!group||!group.records.length)notice(group?'当前项目暂无成绩。':'暂无本地计时成绩。');
  else if(data.assignable&&!key)notice('未提供项目名称，可在上方选择项目。');
  else if(data.skipped)notice('已读取 '+data.groups.length+' 个项目，跳过 '+data.skipped+' 个不支持的分组。');
  else if(data.groups.length>1)notice('已读取 '+data.groups.length+' 个项目，可切换项目查看分析。');
  else notice('已读取 '+group.records.length+' 次，原计时记录没有改变。');
 }
 function readSource(key,explicit=false){
  cancelRead();
  try{
   const groups=window.AnalysisSources.fromHistory(timerSources(true),C);
   if(explicit&&!groups.some(g=>g.key===key))groups.push({key,records:[]});
   activate({local:true,groups},key);
  }catch(e){notice('读取本地数据失败。'+e.message,true);}
 }

 function defaultAverages(key){const id=key.replace(/^smart-/,'');return[{type:['666','777','333bf','444bf','555bf','333fm'].includes(id)?'mo':'ao',count:['666','777','333bf','444bf','555bf','333fm'].includes(id)?3:5},{type:'ao',count:12}];}
 function sourceLabel(button,group){
  const name=document.createElement('span');
  name.className='d-source-name';
  name.textContent=group.name;
  const icon=sourceIcon(group.key);
  if(icon)button.append(icon);
  button.append(name);
  if(group.records){
   const count=document.createElement('small');
   count.textContent=group.records.length+' 次';
   button.append(count);
  }
 }
 function sources(wanted=lab.key){
  const button=$('d-lab-source'),entries=sourceEntries();
  const entry=entries.find(g=>g.key===wanted)||entries[0];
  button.replaceChildren();
  button.value=entry?.key||'';
  button.disabled=!entry;
  if(!entry){
   button.textContent='暂无本地计时成绩';
   return;
  }
  sourceLabel(button,entry);
  const arrow=document.createElement('span');
  arrow.className='setting-chevron-wrap';
  arrow.setAttribute('aria-hidden','true');
  arrow.innerHTML='<svg class="setting-chevron" viewBox="0 0 20 20" width="16" height="16"><path d="m8 5 5 5-5 5"/></svg>';
  button.append(arrow);
 }
 function openSources(){
  const trigger=$('d-lab-source'),list=$('d-source-list');
  if(!list.hidden)return setInlinePickerOpen(trigger,false);
  list.replaceChildren();
  const options=dataset?.assignable?timerClearProjects().map(({key})=>({key,name:eventName(key)})):sourceEntries();
  for(const group of options){
   const button=document.createElement('button');
   button.type='button';
   button.className='d-source-option';
   button.setAttribute('aria-pressed',String(trigger.value===group.key));
   sourceLabel(button,group);
   button.onclick=()=>{
    setInlinePickerOpen(trigger,false);
    chooseSource(group.key);
    trigger.focus();
   };
   list.append(button);
  }
  if(!list.children.length){
   const empty=document.createElement('p');
   empty.className='d-muted';
   empty.textContent='暂无本地计时成绩';
   list.append(empty);
  }
  setInlinePickerOpen(trigger,true);
 }

 const page=document.createElement('div');page.id='insight-page';page.className='page-container discovery-page';page.innerHTML=`<div class="d-shell">

 <div class="d-grid d-lab-top"><section class="d-card"><div class="d-heading"><h3 id="d-lab-title">载入数据</h3></div><div class="d-input-row"><div class="inline-picker event-inline-picker"><button type="button" id="d-lab-source" class="d-source-picker inline-picker-trigger" data-action="choose-source" aria-expanded="false" aria-label="选择成绩分析项目"></button><div id="d-source-list" class="inline-picker-menu" hidden></div></div></div><div class="d-actions d-source-tools"><button type="button" class="d-btn pk-cancel-btn" data-action="timer">读取本地数据</button><button type="button" class="d-btn pk-start-btn" data-action="file">上传文件</button><input id="d-lab-file" type="file" accept=".txt,.db,.sqlite,.sqlite3,.csv,.json" hidden><button class="d-btn pk-start-btn" data-action="pb" title="导出当前数据源全部项目的个人最好成绩和历史记录">PB Generater</button></div><p id="d-lab-origin" class="d-muted"></p><div id="d-lab-notice" role="status" aria-live="polite"></div></section>
 <section class="d-card d-summary"><div class="d-heading"><h3>成绩概览</h3></div><div id="d-lab-metrics" class="d-metrics"></div></section></div>
 <div class="d-grid d-lab-charts"><section class="d-card"><div class="d-heading"><h3>练习轨迹</h3><div id="d-lab-legend" class="d-legend">${names.map((n,i)=>`<button type="button" data-line="${i}" aria-pressed="true" style="--series:${colors[i]}"><i></i>${n}</button>`).join('')}</div></div><div id="d-lab-trend" class="d-chart"></div><div class="d-probe-row"><label for="d-lab-probe">查看单次</label><input id="d-lab-probe" type="range" min="0" max="0" value="0"></div><div id="d-lab-readout" class="d-readout"></div><p id="d-lab-time" class="d-muted"></p></section>
 <section class="d-card"><div class="d-heading"><h3>成绩分布</h3></div><div id="d-lab-hist" class="d-chart"></div><p id="d-lab-dnf" class="d-muted"></p></section></div>
 <div class="d-grid d-lab-bottom"><section class="d-card"><div class="d-heading"><h3>前后半程</h3><div class="d-segment d-segment-two" id="d-compare-switch" role="group" aria-label="前后半程范围"><span class="d-segment-thumb"></span><button data-compare="all" aria-pressed="true">全部</button><button data-compare="day" aria-pressed="false">按日</button></div></div><div id="d-lab-compare"></div></section>
 <section class="d-card d-changes-card"><div class="d-heading"><h3>成绩变化</h3><div class="d-segment" role="group" aria-label="统计周期"><span class="d-segment-thumb"></span><button data-period="day" aria-pressed="true">按日</button><button data-period="week" aria-pressed="false">按周</button><button data-period="month" aria-pressed="false">按月</button></div></div><div id="d-lab-change" class="d-chart"></div><p id="d-lab-change-note" class="d-muted"></p></section></div>
 <section class="d-card"><div class="d-heading"><h3>逐次明细</h3></div><div class="d-table-wrap"><table class="d-table"><thead><tr><th>序号</th><th>成绩</th><th id="d-table-stat1">ao5</th><th id="d-table-stat2">ao12</th><th>备注</th></tr></thead><tbody id="d-lab-rows"></tbody></table></div></section><div class="pagination-controls"><button class="d-text" data-action="prev">上一页</button><span id="d-lab-page" class="d-muted" role="button" tabindex="0" aria-label="选择逐次明细页码"></span><button class="d-text" data-action="next">下一页</button></div>
 <dialog id="d-average-dialog" class="d-dialog d-average-dialog"><div class="d-heading"><h3>平均成绩设置</h3><button class="d-icon" data-action="average-close" aria-label="关闭平均设置">×</button></div><section class="d-average-section"><div class="d-average-label">平均类型-1</div><div class="d-average-row"><div id="d-average-type" data-type="ao" class="d-segment d-segment-two" role="group" aria-label="平均类型-1"><span class="d-segment-thumb"></span><button type="button" data-average-type="ao" aria-pressed="true">Average</button><button type="button" data-average-type="mo" aria-pressed="false">Mean</button></div><input id="d-average-count" type="number" min="3" max="10000" step="1" aria-label="平均次数-1"></div></section><section class="d-average-section"><div class="d-average-label">平均类型-2</div><div class="d-average-row"><div id="d-average-type-2" data-type="ao" class="d-segment d-segment-two" role="group" aria-label="平均类型-2"><span class="d-segment-thumb"></span><button type="button" data-average-type="ao" aria-pressed="true">Average</button><button type="button" data-average-type="mo" aria-pressed="false">Mean</button></div><input id="d-average-count-2" type="number" min="3" max="10000" step="1" aria-label="平均次数-2"></div></section><p id="d-average-error" class="d-muted" role="alert"></p></dialog></div>`;
 document.body.append(page);
 function load(records,source,key=''){if(key!==lab.key)lab.averages=defaultAverages(key);lab.records=records;lab.source=source;lab.key=key;lab.page=0;lab.compareMode='all';lab.compareDate=new Date();page.querySelectorAll('[data-compare]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.compare==='all'));$('d-compare-switch').style.setProperty('--index',0);lab.selection=0;notice('');save();render();}
 function render(){const rows=lab.records;lab.stats=C.summarize(rows);lab.series=[rows.map(C.effective),...lab.averages.map(setting=>C.rolling(rows,setting))];names[1]=lab.averages[0].type+lab.averages[0].count;names[2]=lab.averages[1].type+lab.averages[1].count;page.querySelectorAll('[data-line]').forEach((b,i)=>{b.innerHTML='<i></i>'+names[i];});$('d-table-stat1').textContent=names[1];$('d-table-stat2').textContent=names[2];
  $('d-lab-origin').textContent=lab.source+' · '+rows.length+' 次，按时间顺序排列';const s=lab.stats;
  lab.pbs=lab.series.map(values=>{let best=Infinity;const indices=new Set();values.forEach((v,i)=>{if(Number.isFinite(v)&&v<best){best=v;indices.add(i);}});return indices;});
  const best=values=>values.reduce((best,v)=>v!==null&&(best===null||v<best)?v:best,null);
  $('d-lab-metrics').innerHTML=[['有效 / 全部',s.valid+' / '+s.count],['最快单次',time(s.best)],['中位数',time(s.median)],['有效均值',time(s.mean)],['最佳 '+names[1],time(best(lab.series[1]))],['最佳 '+names[2],time(best(lab.series[2]))]].map(([a,b],i)=>i<4?`<div class="d-metric"><span>${a}</span><strong>${b}</strong></div>`:`<button class="d-metric d-average-metric" data-average="${i-4}" aria-label="设置${a}"><span>${a}</span><strong>${b}</strong></button>`).join('');
  trend();histogram();compare();changes();table();$('d-lab-probe').max=Math.max(0,rows.length-1);$('d-lab-probe').disabled=!rows.length;probe(Math.min(lab.selection,Math.max(0,rows.length-1)));
 }
 function plot(series,n,width=720,height=230,inset=0){let lo=Infinity,hi=-Infinity;for(const values of series)for(const v of values){if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}}if(!Number.isFinite(lo))return null;const pad=Math.max((hi-lo)*.1,500);lo=Math.max(0,lo-pad);hi+=pad;const x=i=>48+inset+i/Math.max(1,n-1)*(width-66-2*inset),y=v=>18+(hi-v)/(hi-lo)*(height-48);let grid='';for(let i=0;i<4;i++){const v=lo+(hi-lo)*i/3;grid+=`<line class="d-gridline" x1="48" x2="${width-18}" y1="${y(v)}" y2="${y(v)}"/><text x="40" y="${y(v)+4}" text-anchor="end">${time(v)}</text>`;}return{x,y,grid};}
 function line(values,coords,bridge=false){let d='',open=false;for(const i of C.sampleIndices(values)){const v=values[i];if(!Number.isFinite(v)){if(!bridge)open=false;continue;}d+=(open?'L':'M')+coords.x(i).toFixed(2)+','+coords.y(v).toFixed(2)+' ';open=true;}return d;}
 function trend(){const n=lab.records.length,coords=plot(lab.series,n);lab.coords=coords;if(!coords){$('d-lab-trend').innerHTML='<div class="d-empty">载入有效成绩后展示练习轨迹。</div>';return;}
  $('d-lab-trend').innerHTML=`<svg viewBox="0 0 720 230" role="img" aria-label="单次、ao5、ao12 折线图">${coords.grid}${lab.series.map((values,i)=>`<path data-series="${i}" d="${line(values,coords)}" fill="none" stroke="${colors[i]}" stroke-width="1.6" vector-effect="non-scaling-stroke" style="display:${lab.visible[i]?'':'none'}"/>`).join('')}${colors.map((color,i)=>`<circle id="d-cursor-${i}" r="4" fill="${color}" stroke="var(--d-surface)" stroke-width="1.5"/>`).join('')}<text x="48" y="226">#1</text><text x="702" y="226" text-anchor="end">#${n}</text></svg>`;
 }
 function probe(index){lab.selection=index;$('d-lab-probe').value=index;globalThis.syncRangeTrack?.($('d-lab-probe'));const r=lab.records[index];if(!r){$('d-lab-readout').textContent='读取本地数据或上传文件后开始分析。';$('d-lab-time').textContent='';return;}
  $('d-lab-readout').innerHTML=`<span>#${index+1}</span>${names.map((name,i)=>`<span class="d-score" style="color:${colors[i]}">${i?name+' ':''}${i===0&&r.penalty==='DNS'?'DNS':time(lab.series[i][index])}</span>`).join('')}`;
  $('d-lab-time').textContent=(r.penalty==='+2'?'单次已计入 +2。 ':'')+(r.timestamp||'');
  colors.forEach((_,i)=>{const node=$('d-cursor-'+i),v=lab.series[i][index];if(!node)return;node.style.display=lab.visible[i]&&Number.isFinite(v)?'':'none';if(Number.isFinite(v)){node.setAttribute('cx',lab.coords.x(index));node.setAttribute('cy',lab.coords.y(v));}});
 }
 function histogram(){const bins=C.histogram(lab.stats.values),target=$('d-lab-hist');$('d-lab-dnf').textContent='分布仅统计有效单次，+2 已计入。DNF / DNS '+lab.stats.dnf+' 次。';if(!bins.length){target.innerHTML='<div class="d-empty">暂无有效成绩。</div>';return;}const max=Math.max(...bins.map(b=>b.count)),unit=360/bins.length,tick=v=>v>=60000?Math.floor(v/60000)+':'+((v%60000)/1000).toFixed(v%1000?1:0).padStart(v%1000?4:2,'0'):(v/1000).toFixed(v%1000?1:0);target.innerHTML='<svg viewBox="0 0 450 280" role="img" aria-label="成绩分布">'+bins.map((b,i)=>{const h=b.count/max*166,x=24+i*unit;return '<g><rect x="'+(x+3)+'" y="'+(193-h)+'" width="'+Math.max(1,unit-6)+'" height="'+h+'" rx="3" class="d-hist-bar"/><text x="'+(x+unit/2)+'" y="'+(184-h)+'" text-anchor="middle">'+(b.count||'')+'</text><title>'+time(b.lo)+'–'+time(b.hi)+'：'+b.count+' 次</title></g>';}).join('')+[...bins.map(b=>b.lo),bins.at(-1).hi].map((v,i)=>'<text class="d-bin-label" transform="translate('+(24+i*unit)+' 208) rotate(45)" text-anchor="start">'+tick(v)+'</text>').join('')+'</svg>';}

 function compare(){
  const now=lab.compareDate,records=lab.compareMode==='day'?lab.records.filter(r=>{const d=C.parseDate(r.timestamp);return d&&d.toDateString()===now.toDateString();}):lab.records,n=records.length,split=Math.floor(n/2),a=C.summarize(records.slice(0,split)),b=C.summarize(records.slice(split));
  const range=(start,end)=>end>=start?'#'+start+'–'+end:'—',pair=(name,left,right,format=time,better='low')=>{const good=left!=null&&right!=null&&left!==right;return '<div><span>'+name+'</span><span class="'+(good&&(better==='low'?left<right:left>right)?'d-good':'')+'">'+format(left)+'</span><span class="'+(good&&(better==='low'?right<left:right>left)?'d-good':'')+'">'+format(right)+'</span></div>';};
  const valid=(stat)=>stat.count?stat.valid+' / '+stat.count:'—',ratio=stat=>stat.count?stat.valid/stat.count:null,ra=ratio(a),rb=ratio(b);
  $('d-lab-compare').innerHTML='<div class="d-half-table"><div><span>'+ (lab.compareMode==='day'?'<span class="d-compare-date"><button type="button" data-action="compare-prev" aria-label="前一天">&lt;</button><span>'+now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0')+'</span><button type="button" data-action="compare-next" aria-label="后一天" '+(now.toDateString()===new Date().toDateString()?'disabled':'')+'>&gt;</button></span>':'')+'</span><strong>前半程</strong><strong>后半程</strong></div><div><span>范围</span><span>'+range(1,split)+'</span><span>'+range(split+1,n)+'</span></div><div><span>有效 / 全部</span><span class="'+(ra!==null&&rb!==null&&ra>rb?'d-good':'')+'">'+valid(a)+'</span><span class="'+(ra!==null&&rb!==null&&rb>ra?'d-good':'')+'">'+valid(b)+'</span></div>'+pair('中位数',a.median,b.median)+pair('有效均值',a.mean,b.mean)+pair('最快单次',a.best,b.best)+pair('四分位距',a.iqr,b.iqr)+pair('DNF / DNS',a.count?a.dnf:null,b.count?b.dnf:null,v=>v==null?'—':v)+'</div>';
  const delta=a.median&&b.median!=null?(b.median-a.median)/a.median*100:null;
  const text=!n?(lab.compareMode==='day'?'所选日期暂无练习成绩。':'尚未载入成绩。'):delta==null?'前后两段均有有效成绩后展示变化。':Math.abs(delta)<.05?'前后半程中位数基本持平。':'后半程中位数'+(delta<0?'降低':'提高')+' '+Math.abs(delta).toFixed(1)+'%。';
  $('d-lab-compare').innerHTML+='<p class="d-compare-summary">'+text+'</p><p class="d-muted">所选范围按时间均分，奇数时后半程多一次；绿色表示该项表现更好。有效占比越高越好，耗时、四分位距及 DNF 次数越低越好。</p>';
 }

 function changes(){
  const result=C.periods(lab.records,lab.period),data=result.bins,values=data.map(b=>b.mean),width=Math.max(280,$('d-lab-change').clientWidth),height=Math.max(260,$('d-lab-change').clientHeight-24),coords=plot([values],data.length,width,height,22)||{x:i=>70+i/Math.max(1,data.length-1)*(width-110),y:()=>height-30,grid:''},base=height-30,max=Math.max(1,...data.map(b=>b.count)),barHeight=(height-60)*.55;
  $('d-lab-change-note').textContent='过去 '+data.length+' '+({day:'天',week:'周',month:'月'}[lab.period])+'：折线为有效均值，柱形为练习次数（含 DNF / DNS）。'+(result.undated?'无日期 '+result.undated+' 次未计入。':'')+'空缺日期连接相邻有效点。';
  const points=data.flatMap((b,i)=>b.mean==null?[]:[{x:coords.x(i),y:coords.y(b.mean),text:time(b.mean),kind:'mean'}]),segments=points.slice(1).map((p,i)=>[points[i],p]);
  const bars=data.map((b,i)=>{const h=b.count/max*barHeight,x=coords.x(i);return '<rect class="d-change-bar-rect" x="'+(x-14)+'" y="'+(base-h)+'" width="28" height="'+h+'" rx="3"/>';}).join('');
  const labels=[...points,...data.map((b,i)=>({x:coords.x(i),y:base-b.count/max*barHeight,text:String(b.count),kind:'count'}))];
  const canvas=changes.canvas||(changes.canvas=document.createElement('canvas')),ctx=canvas.getContext('2d');ctx.font='600 12px Segoe UI,sans-serif';
  const placed=C.placeLabels(labels,segments,points,width,height,text=>ctx.measureText(text).width);
  const annotations=placed.map(label=>{const r=label.box,tx=r.x+3,ty=r.y+12,shift=Math.abs(r.x+r.w/2-label.x)>20||Math.abs(r.y+r.h/2-label.y)>38;return (shift?'<line class="d-label-leader" x1="'+label.x+'" y1="'+label.y+'" x2="'+(r.x+r.w/2)+'" y2="'+(r.y+r.h/2)+'"/>':'')+'<text class="'+(label.kind==='mean'?'d-mean-label':'d-count-label')+'" x="'+tx+'" y="'+ty+'">'+label.text+'</text>';}).join('');
  const dates=data.map((b,i)=>'<text class="d-period-label" x="'+coords.x(i)+'" y="'+(height-5)+'" text-anchor="middle">'+esc(b.label)+'</text>').join('');
  $('d-lab-change').innerHTML='<div class="d-change-key"><span><i class="d-line-key"></i>有效均值</span><span><i class="d-bar-key"></i>练习次数</span></div><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+data.length+'个周期的有效均值折线和练习次数柱状图">'+coords.grid+bars+'<path class="d-change-line" d="'+line(values,coords,true)+'"/>'+points.map(p=>'<circle class="d-change-point" cx="'+p.x+'" cy="'+p.y+'" r="4"/>').join('')+annotations+dates+'</svg>';
 }

 const openDetailPagePicker=()=>openSharedPagePicker(Math.max(1,Math.ceil(lab.records.length/20)),lab.page+1,n=>{lab.page=n-1;table();});
 $('d-lab-page').onclick=openDetailPagePicker;
 $('d-lab-page').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetailPagePicker();}};
 function table(){const total=Math.max(1,Math.ceil(lab.records.length/20));lab.page=Math.max(0,Math.min(total-1,lab.page));$('d-lab-page').textContent=(lab.page+1)+' / '+total;page.querySelector('[data-action="prev"]').disabled=lab.page===0;page.querySelector('[data-action="next"]').disabled=lab.page===total-1;const pb=new Set(lab.stats.pbs),slow=new Set(lab.stats.outliers);$('d-lab-rows').innerHTML=lab.records.slice(lab.page*20,lab.page*20+20).map((r,k)=>{const i=lab.page*20+k,marks=names.filter((_,j)=>lab.pbs[j].has(i)).map((name,j)=>name==='单次'?'PB':name+' PB');return `<tr><td>#${i+1}</td><td class="${pb.has(i)?'d-pb':''}">${r.penalty==='DNS'?'DNS':time(lab.series[0][i])}</td><td class="${lab.pbs[1].has(i)?'d-pb':''}">${time(lab.series[1][i])}</td><td class="${lab.pbs[2].has(i)?'d-pb':''}">${time(lab.series[2][i])}</td><td class="${marks.length?'d-pb':''}">${marks.length?marks.map(mark=>'<span class="d-pb-note">'+mark+'</span>').join(''):slow.has(i)?'较慢单次':r.penalty==='+2'?'+2':''}</td></tr>`;}).join('')||'<tr><td colspan="5">暂无成绩</td></tr>';}
 page.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;try{
  if(button.dataset.average!==undefined){openAverage(+button.dataset.average);return;}
  if(button.dataset.compare){lab.compareMode=button.dataset.compare;page.querySelectorAll('[data-compare]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.compare===lab.compareMode));$('d-compare-switch').style.setProperty('--index',lab.compareMode==='day'?1:0);compare();return;}
  if(button.dataset.line!==undefined){const i=+button.dataset.line;lab.visible[i]=!lab.visible[i];button.setAttribute('aria-pressed',lab.visible[i]);button.classList.toggle('off',!lab.visible[i]);trend();probe(lab.selection);return;}
  if(button.dataset.period){lab.period=button.dataset.period;page.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.period===lab.period));page.querySelector('[aria-label="统计周期"]').style.setProperty('--index',['day','week','month'].indexOf(lab.period));changes();return;}
  const action=button.dataset.action;
  if(action==='file')$('d-lab-file').click();
  if(action==='compare-prev'||action==='compare-next'){const next=new Date(lab.compareDate);next.setDate(next.getDate()+(action==='compare-prev'?-1:1));if(next<=new Date()){lab.compareDate=next;compare();}return;}
  if(action==='timer')readSource(lastLocalKey||$('d-lab-source').value);
  if(action==='choose-source')openSources();
  if(action==='pb'){
   // A first export can use local data directly. Keep imported data separate from timer history.
   if(!dataset)readSource($('d-lab-source').value);
   if(dataset)window.PersonalBest.exportFile(window.Discovery.getGroups(),notice);
  }
  if(action==='average-close'){if(applyAverage())$('d-average-dialog').close();}
  if(action==='prev'||action==='next'){lab.page+=action==='next'?1:-1;table();}

 }catch(e){notice(e.message,true);}});

 const averageId=(base,index)=>base+(index?'-2':'');
 function openAverage(){lab.averages.forEach((setting,i)=>{setAverageType(setting.type,i);$(averageId('d-average-count',i)).value=setting.count;});$('d-average-error').textContent='';$('d-average-dialog').showModal();}
 function applyAverage(){const next=[];for(let i=0;i<2;i++){const type=$(averageId('d-average-type',i)).dataset.type,input=$(averageId('d-average-count',i)),count=Number(input.value),min=type==='ao'?3:1;if(!Number.isInteger(count)||count<min||count>10000){$('d-average-error').textContent='平均类型-'+(i+1)+'：请输入 '+min+'–10000 之间的整数。';input.focus();return false;}next.push({type,count});}lab.averages=next;save();render();return true;}
 function setAverageType(type,index){const control=$(averageId('d-average-type',index));control.dataset.type=type;control.style.setProperty('--index',type==='mo'?1:0);control.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.averageType===type)));$(averageId('d-average-count',index)).min=type==='ao'?3:1;}
 for(let i=0;i<2;i++)$(averageId('d-average-type',i)).onclick=event=>{const type=event.target.closest('button')?.dataset.averageType;if(type)setAverageType(type,i);};
 $('d-average-dialog').addEventListener('cancel',event=>{event.preventDefault();if(applyAverage())$('d-average-dialog').close();});
 $('d-average-dialog').addEventListener('click',event=>{if(event.target===$('d-average-dialog')&&applyAverage())$('d-average-dialog').close();});
 let changeFrame=0;if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{cancelAnimationFrame(changeFrame);changeFrame=requestAnimationFrame(()=>{if(lab.active)changes();});}).observe($('d-lab-change'));
 $('d-lab-probe').oninput=()=>probe(+$('d-lab-probe').value);

 $('d-lab-file').onchange=async event=>{
  const input=event.target,file=input.files[0];
  if(!file)return;
  input.value='';
  const revision=++readRevision,isCancelled=()=>revision!==readRevision;
  const pb=page.querySelector('[data-action="pb"]');
  pendingRead=true;
  pb.disabled=true;
  notice('正在读取文件…');
  try{
   const data=await window.AnalysisSources.readFile(file,C,window.DcTimerImport,isCancelled);
   if(!isCancelled())activate(data);
  }catch(e){if(!isCancelled())notice(e.message,true);}
  finally{if(!isCancelled()){pendingRead=false;pb.disabled=false;}}
 };
 let requestedKey=null;
 function enter(id){
  if(id!=='insight-page')return;
  lab.active=true;
  if(requestedKey!==null){
   const key=requestedKey;
   draft=null;
   requestedKey=null;
   readSource(key,true);
  }else if(dataset||!restoreDraft()){
   sources();
   render();
  }
 }

 function leave(){lab.active=false;cancelRead();if($('d-average-dialog').open){applyAverage();$('d-average-dialog').close();}setInlinePickerOpen($('d-lab-source'),false);}
 window.Discovery={open(kind,options={}){if(kind!=='insight')return;requestedKey=typeof options.historyKey==='string'?options.historyKey:null;navigateTo('insight-page',true);if(requestedKey!==null&&lab.active)enter('insight-page');},enter,leave,getGroups:()=>dataset?.groups.filter(g=>g.records.length)||[],inspect:()=>({count:lab.records.length,selection:lab.selection,compareMode:lab.compareMode,averages:lab.averages.map(v=>({...v})),period:lab.period,visible:lab.visible.slice(),source:lab.source})};
})();
}
