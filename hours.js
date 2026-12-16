// Public UW schedules via AllOrigins. Never insert remote HTML into the map.
(() => {
 const source='https://uwaterloo.ca/food-services/locations-and-hours';
 const key=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
 const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
 const clean=s=>String(s||'').trim().replace(/:\s*$/,'');
 function parse(html){
  const doc=new DOMParser().parseFromString(html,'text/html');
  return [...doc.querySelectorAll('.card__food-location')].map(card=>{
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
  }).filter(x=>x.buildingCode&&x.name);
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
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 function schedule(store,date,reference){
  const ex=store.exceptions.map(r=>[r,exceptionMatch(r.label,date,reference)]);if(ex.some(x=>x[1]===null))return null;
  const special=ex.filter(x=>x[1]).map(x=>x[0]);
  const day=new Date(date+'T00:00:00Z').getUTCDay();
  const regular=store.regular.map(r=>[r,dayMatch(r.label,day)]);
  if(!special.length&&regular.some(x=>x[1]===null))return null;
  const rows=special.length?special:regular.filter(x=>x[1]).map(x=>x[0]);if(!rows.length)return null;
  const parsed=rows.map(r=>intervals(r.text));return parsed.some(x=>x===null)?null:parsed.flat();
 }
 function status(store,date,minute,reference){
  const current=schedule(store,date,reference);const prev=new Date(date+'T00:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);const prior=schedule(store,prev.toISOString().slice(0,10),reference);
  if(current?.some(([s,e])=>minute>=s&&minute<e))return 'Scheduled open';
  if(prior?.some(([s,e])=>e>1440&&minute<e-1440))return 'Scheduled open';
  return current===null||prior===null?'Hours uncertain':'Scheduled closed';
 }
 const ready=(async()=>{const response=await fetch('https://api.allorigins.win/raw?url='+encodeURIComponent(source),{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Proxy HTTP '+response.status);const stores=parse(await response.text());if(!stores.length)throw Error('No UW schedules found');return {stores,reference:today()};})().catch(error=>({error:String(error)}));
 function node(tag,text,cls){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el;}
 async function render(panel,properties,type){
  panel.replaceChildren(node('p','Loading operating hours…'));if(type!=='foodServices'){panel.replaceChildren(node('p','Operating hours are not available for this vendor yet.'));return;}
  const data=await ready;if(data.error){panel.replaceChildren(node('p','Operating hours unavailable. Please refresh or visit UW Food Services.'));return;}
  const stores=data.stores.filter(s=>key(s.buildingCode)===key(properties.BuildingCode));
  function draw(){const t=window.FoodSimulation.getTime();panel.replaceChildren();if(!stores.length)panel.append(node('p','No published hours matched this building.'));
   for(const s of stores){const box=node('section','','hours-store');box.append(node('h3',s.name),node('p',status(s,t.date,t.minute,data.reference),'hours-status'));for(const [heading,rows] of [['Regular hours',s.regular],['Exceptions',s.exceptions]]){if(!rows.length)continue;box.append(node('h4',heading));for(const r of rows){const line=node('div','','hours-row');line.append(node('span',r.label),node('span',r.text));box.append(line);}}panel.append(box);}
   const link=node('a','UW Food Services — published hours');link.href=source;link.target='_blank';link.rel='noopener noreferrer';panel.append(link,node('p','Retrieved '+data.reference+' via AllOrigins; source may be cached. Times are scheduled, not live confirmation.','hours-note'));
  }
  draw();panel.foodHoursRefresh=draw;
 }
 window.addEventListener('food-simulation-change',()=>document.querySelectorAll('.food-popup-panel').forEach(p=>p.foodHoursRefresh?.()));
 function buildingStatus(data,building,date,minute){
  if(!data||data.error)return 'unknown';
  const stores=data.stores.filter(s=>key(s.buildingCode)===key(building));if(!stores.length)return 'unknown';
  function at(offset){const total=minute+offset;const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+Math.floor(total/1440));const states=stores.map(s=>status(s,d.toISOString().slice(0,10),total%1440,data.reference));return states.includes('Scheduled open')?'open':states.every(x=>x==='Scheduled closed')?'closed':'unknown';}
  const current=at(0);if(current!=='open')return current;
  for(let i=1;i<=60;i++){const next=at(i);if(next==='closed')return 'closing';if(next==='unknown')return 'open';}return 'open';
 }
 window.FoodHours={ready,render,parse,status,intervals,buildingStatus,findStore:(stores,building,name)=>stores.find(s=>key(s.buildingCode)===key(building)&&key(s.name)===key(name))};
})();
