// Optional simulation; use Waterloo local time when inactive.
(() => {
 const slider=document.getElementById('simulation-time'), output=document.getElementById('simulation-clock');
 const button=document.getElementById('simulation-toggle'), controls=document.getElementById('simulation-controls');
 let active=false, date='';
 function now(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return {date:`${p.year}-${p.month}-${p.day}`,minute:+p.hour*60 + +p.minute};}
 function update(){const m=+slider.value;const light=m<330||m>=1230?0:m<480?(m-330)/150:m<=1050?1:(1230-m)/180;
 output.textContent=`${Math.floor(m/60)%12||12}:${String(m%60).padStart(2,'0')} ${m>=720?'PM':'AM'}`;
 slider.setAttribute('aria-valuetext',output.textContent);
 document.documentElement.style.setProperty('--map-night',active?String((1-light)*.55):'0');
 document.documentElement.style.setProperty('--map-warm',active?String(Math.sin(light*Math.PI)*.12):'0');
 window.dispatchEvent(new Event('food-simulation-change'));}
 window.FoodSimulation={isActive:()=>active,getTime:()=>active?{date,minute:+slider.value}:now()};
 button.addEventListener('click',()=>{active=!active;if(active){const t=now();date=t.date;slider.value=Math.floor(t.minute/30)*30;}controls.hidden=!active;button.textContent=active?'Stop Simulation':'Start Simulation';button.setAttribute('aria-expanded',String(active));update();});
 slider.addEventListener('input',update);update();
})();
