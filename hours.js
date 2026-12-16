// UW Food Services hours: shared requests, fallback sources and retry.
// Only public schedule data is sent through proxies; remote HTML is never inserted.
(() => {
 const source='https://uwaterloo.ca/food-services/locations-and-hours';
 const key=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
 const clean=s=>String(s||'').replace(/\s+/g,' ').trim().replace(/:\s*$/,'');
 function parse(html){
  const doc=new DOMParser().parseFromString(html,'text/html');
  const stores=[...doc.querySelectorAll('.card__food-location')].map(card=>{
   const title=card.querySelector('a')?.textContent.trim()||'';
   const parts=title.split(/\n+/).map(s=>s.trim()).filter(Boolean);
   const code=title.match(/\(([A-Z0-9]+)\)\s*$/)?.[1]||'';
   const regular=[],exceptions=[]; let section=regular;
   for(const el of card.querySelectorAll('h3,.food__hours')){
    if(el.matches('h3')){const h=key(el.textContent);section=h.includes('exception')?exceptions:h.includes('hoursofoperation')?regular:null;continue;}
    if(!section)continue;
    const labels=[...el.querySelectorAll('.food__hours-title')]; const times=[...el.querySelectorAll('.food__hours-time')];
    labels.forEach((label,i)=>{if(times[i])section.push({label:clean(label.textContent),text:clean(times[i].textContent)});});
   }
   return {name:parts[0]||title,buildingCode:code,regular,exceptions};
  }).filter(x=>x.buildingCode&&x.name&&(x.regular.length||x.exceptions.length));
  return applyHolidayExceptions(stores,today());
 }
 function intervals(text){
  if(/^closed$/i.test(text))return [];
  if(/^(open )?24 hours$/i.test(text))return [[0,1440]];
  const re=/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/gi;
  const matches=[...text.matchAll(re)]; if(!matches.length)return null;
  const remaining=text.replace(re,'').replace(/[\s,;]+/g,''); if(remaining)return null;
  const min=(h,m,a)=>(Number(h)%12)*60+Number(m||0)+(a.toLowerCase()==='pm'?720:0);
  const out=[];for(const a of matches){if(+a[1]<1||+a[1]>12||+a[4]<1||+a[4]>12||+(a[2]||0)>59||+(a[5]||0)>59)return null;const start=min(a[1],a[2],a[3]),end=min(a[4],a[5],a[6]);if(start===end)return null;out.push([start,end<start?end+1440:end]);}return out;
 }
 function dayMatch(label,day){
  const found=[...label.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/gi)].map(x=>days.findIndex(d=>d.toLowerCase().startsWith(x[1].toLowerCase())));
  if(!found.length)return null;
  if(found.length===2&&/[-–—]/.test(label)){const [a,b]=found;return a<=b?day>=a&&day<=b:day>=a||day<=b;}return found.includes(day);
 }
 // Published exceptions omit years. Infer the nearest occurrence to retrieval date.
 function exceptionMatch(label,date,reference){
  const a=label.match(/^([a-z]+)\s+(\d{1,2})(?:\s*[-–—]\s*(?:([a-z]+)\s+)?(\d{1,2}))?$/i);if(!a)return null;
  const m=months.indexOf(a[1].slice(0,3).toLowerCase()),n=a[3]?months.indexOf(a[3].slice(0,3).toLowerCase()):m;if(m<0||n<0)return null;
  const y=Number(reference.slice(0,4)),target=Date.parse(date+'T00:00:00Z'),ref=Date.parse(reference+'T00:00:00Z');
  const ranges=[y-1,y,y+1].map(year=>[Date.UTC(year,m,+a[2]),Date.UTC(year+(n<m?1:0),n,+(a[4]||a[2]))]);
  const distance=([s,e])=>Math.max(s-ref,ref-e,0);ranges.sort((x,z)=>distance(x)-distance(z));return target>=ranges[0][0]&&target<=ranges[0][1];
 }
 // UW's Brubakers notice gives SLC Subway shortened hours for Dec 21–22, 2026.
 // https://uwaterloo.ca/food-services/locations-and-hours/brubakers
 // Fill only missing dates in the Subway card; prefer its own published exceptions.
 function applyHolidayExceptions(stores,reference){
  if(reference<'2026-12-01'||reference>'2026-12-22')return stores;
  for(const store of stores){
   if(key(store.buildingCode)!=='slc'||!['subway','subwaystudentlifecentreslc','subwaystudentlifecentre'].includes(key(store.name)))continue;
   const missing=['2026-12-21','2026-12-22'].filter(date=>
    !store.exceptions.some(r=>exceptionMatch(r.label,date,reference)===true));
   if(!missing.length)continue;
   const row={
    label:missing.length===2?'Dec 21 - Dec 22, 2026 (Brubakers notice)':'Dec '+missing[0].slice(-2)+', 2026 (Brubakers notice)',
    text:'10:00 am - 4:00 pm',fixedStart:missing[0],fixedEnd:missing[missing.length-1]
   };
   const next=store.exceptions.findIndex(r=>exceptionMatch(r.label,'2026-12-23',reference)===true);
   store.exceptions.splice(next<0?store.exceptions.length:next,0,row);
  }
  return stores;
 }
 function localTime(){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
  const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,minute:Number(p.hour)*60+Number(p.minute)};
 }
 const today=()=>localTime().date;
 function schedule(store,date,reference){
  const ex=store.exceptions.map(r=>[r,r.fixedStart?date>=r.fixedStart&&date<=r.fixedEnd:exceptionMatch(r.label,date,reference)]);if(ex.some(x=>x[1]===null))return null;
  const special=ex.filter(x=>x[1]).map(x=>x[0]);
  const day=new Date(date+'T00:00:00Z').getUTCDay();
  const regular=store.regular.map(r=>[r,dayMatch(r.label,day)]);
  if(!special.length&&regular.some(x=>x[1]===null))return null;
  const rows=special.length?special:regular.filter(x=>x[1]).map(x=>x[0]);if(!rows.length)return store.regular.length?[]:null;
  const parsed=rows.map(r=>intervals(r.text));return parsed.some(x=>x===null)?null:parsed.flat();
 }
 function status(store,date,minute,reference){
  const current=schedule(store,date,reference);const prev=new Date(date+'T00:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);const prior=schedule(store,prev.toISOString().slice(0,10),reference);
  if(current?.some(([s,e])=>minute>=s&&minute<e))return 'Scheduled open';
  if(prior?.some(([s,e])=>e>1440&&minute<e-1440))return 'Scheduled open';
  return current===null||prior===null?'Hours uncertain':'Scheduled closed';
 }
 // A request is shared by every popup and map marker. Do not fetch per outlet.
 const cacheKey='uw-food-hours-cache-v3';
 const cacheLifetime=12*60*60*1000;
 const refreshLifetime=30*60*1000;
 const retryDelay=60*1000;
 let inFlight=null, lastResult=null, lastAttempt=0;
 const pendingPanels=new Set();
 function readCache(){
  try{
   const value=JSON.parse(localStorage.getItem(cacheKey)||'null');
   if(!value||!Array.isArray(value.stores)||!value.stores.length||!Number.isFinite(value.fetchedAt)||Date.now()-value.fetchedAt>cacheLifetime||value.fetchedAt>Date.now())return null;
   if(!value.stores.every(s=>s.name&&s.buildingCode&&Array.isArray(s.regular)&&Array.isArray(s.exceptions)))return null;
   return {...value,cached:true};
  }catch{return null;}
 }
 function saveCache(data){try{localStorage.setItem(cacheKey,JSON.stringify(data));}catch{}}
 async function fetchText(url,timeout=8000){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout);
  try{
   const response=await fetch(url,{signal:controller.signal,cache:'no-store',credentials:'omit'});
   if(!response.ok)throw Error('HTTP '+response.status);
   return await response.text();
  }finally{clearTimeout(timer);}
 }
 async function fetchSchedules(){
  const encoded=encodeURIComponent(source);
  const sources=[
   {name:'UW Food Services',url:source},
   {name:'AllOrigins raw',url:'https://api.allorigins.win/raw?url='+encoded},
   {name:'AllOrigins JSON',url:'https://api.allorigins.win/get?url='+encoded,json:true},
   {name:'CORS.dev',url:'https://proxy.cors.dev/'+source}
  ];
  // Try the direct page and primary proxy together; then try alternatives.
  async function attempt(item){
   let html=await fetchText(item.url);
   if(item.json){const payload=JSON.parse(html);html=payload.contents;}
   if(typeof html!=='string')throw Error('Missing HTML response');
   const stores=parse(html);
   if(!stores.length)throw Error('No UW schedules found in response');
   return {stores,reference:today(),fetchedAt:Date.now(),provider:item.name,cached:false};
  }
  const errors=[];
  for(const group of [sources.slice(0,2),sources.slice(2)]){
   try{return await Promise.any(group.map(async item=>{
    try{return await attempt(item);}catch(error){errors.push(item.name+': '+String(error));throw error;}
   }));}catch{}
  }
  console.warn('[FoodHours] All retrieval methods failed:',errors);
  const cached=readCache();
  if(cached)return cached;
  return {error:errors.join(' | ')||'Hours unavailable'};
 }
 function notifyPanels(data){
  for(const update of pendingPanels){try{update(data);}catch(error){console.warn('[FoodHours] Popup update:',error);}}
  window.dispatchEvent(new Event('food-hours-update'));
  window.dispatchEvent(new Event('food-simulation-change'));
 }
 function load(force=false){
  if(inFlight)return inFlight;
  const now=Date.now();
  if(!force&&lastResult){
   if(!lastResult.error&&!lastResult.cached&&now-lastResult.fetchedAt<refreshLifetime)return Promise.resolve(lastResult);
   if(now-lastAttempt<retryDelay)return Promise.resolve(lastResult);
  }
  lastAttempt=now;
  inFlight=fetchSchedules().catch(error=>({error:String(error)})).then(data=>{
   lastResult=data;
   if(!data.error&&!data.cached)saveCache(data);
   return data;
  }).finally(()=>{inFlight=null;});
  // Preserve the existing FoodHours.ready API while also refreshing all popups.
  const request=inFlight;
  request.then(notifyPanels);
  return request;
 }
 function node(tag,text,cls){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el;}
 function render(panel,properties,type){
  panel.replaceChildren(node('p','Loading operating hours…'));
  if(type!=='foodServices'){
   panel.replaceChildren(node('p','Operating hours are not available for this vendor yet.'));
   return;
  }
  function draw(data){
   panel.replaceChildren();
   panel.foodHoursRefresh=()=>draw(data);
   const link=node('a','UW Food Services — published hours');
   link.href=source;link.target='_blank';link.rel='noopener noreferrer';
   if(data.error){
    panel.append(node('p','Operating hours are temporarily unavailable.'));
    const retry=node('button','Retry loading hours');retry.type='button';
    retry.addEventListener('click',async()=>{
     retry.disabled=true;
     panel.replaceChildren(node('p','Retrying operating hours…'));
     await load(true);
    });
    panel.append(retry,link);
    return;
   }
   const stores=data.stores.filter(s=>key(s.buildingCode)===key(properties.BuildingCode));
   const t=window.FoodSimulation?.getTime?.()||localTime();
   if(!stores.length)panel.append(node('p','No published hours matched this building.'));
   for(const s of stores){
    const box=node('section','','hours-store');
    box.append(node('h3',s.name),node('p',status(s,t.date,t.minute,data.reference),'hours-status'));
    for(const [heading,rows] of [['Regular hours',s.regular],['Exceptions',s.exceptions]]){
     if(!rows.length)continue;
     box.append(node('h4',heading));
     for(const r of rows){const line=node('div','','hours-row');line.append(node('span',r.label),node('span',r.text));box.append(line);}
    }
    panel.append(box);
   }
   panel.append(link,node('p',(data.cached?'Saved schedule from ':'Retrieved ')+data.reference+' via '+(data.provider||'UW Food Services')+'. '+(data.cached?'Live retrieval failed; hours may have changed. ':'')+'Times are scheduled, not live confirmation.','hours-note'));
  }
  pendingPanels.add(draw);
  // Popups are created before they are attached to the map. Retain their callbacks
  // so that a successful retry updates the existing popup nodes as well.
  return load().then(draw);
 }
 window.addEventListener('food-simulation-change',()=>document.querySelectorAll('.food-popup-panel').forEach(p=>p.foodHoursRefresh?.()));
 window.addEventListener('online',()=>load(true));
 // Refresh while the page is visible; failed requests are eligible for another try.
 setInterval(()=>{if(!document.hidden)load();},60*1000);
 window.FoodHours={get ready(){return load();},render,parse,status,intervals,schedule,refresh:()=>load(true),findStore:(stores,building,name)=>stores.find(s=>key(s.buildingCode)===key(building)&&key(s.name)===key(name))};
 window.FoodHours.buildingStatus = function(data, buildingCode, date, minute) {
  if (!data?.stores?.length) return 'unknown';
  const normalize = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const stores = data.stores.filter(s => normalize(s.buildingCode) === normalize(buildingCode));
  if (!stores.length) return 'unknown';

  const now = stores.map(s => status(s, date, minute, data.reference));
  if (now.includes('Scheduled open')) {
   let nextDate = date, nextMinute = minute + 60;
   if (nextMinute >= 1440) {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    nextDate = d.toISOString().slice(0, 10);
    nextMinute -= 1440;
   }
   const later = stores.map(s => status(s, nextDate, nextMinute, data.reference));
   return later.every(v => v === 'Scheduled closed') ? 'closing' : 'open';
  }
  return now.includes('Hours uncertain') ? 'unknown' : 'closed';
 };
 load();
})();
