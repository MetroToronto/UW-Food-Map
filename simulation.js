// Shared simulated local time (Waterloo, Ontario).
(() => {
 const slider = document.getElementById('simulation-time');
 const output = document.getElementById('simulation-clock');
 const dateParts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
 const p = Object.fromEntries(dateParts.map(x=>[x.type,x.value]));
 const date = `${p.year}-${p.month}-${p.day}`;
 slider.value = Math.floor((Number(p.hour)*60+Number(p.minute))/30)*30;
 function update(){
  const m=Number(slider.value); const light=m<330||m>=1230?0:m<480?(m-330)/150:m<=1050?1:(1230-m)/180;
  output.textContent=`${Math.floor(m/60)%12||12}:${String(m%60).padStart(2,'0')} ${m>=720?'PM':'AM'}`;
  slider.setAttribute('aria-valuetext',output.textContent);
  document.documentElement.style.setProperty('--map-night',String((1-light)*0.55));
  document.documentElement.style.setProperty('--map-warm',String(Math.sin(light*Math.PI)*0.12));
  window.dispatchEvent(new Event('food-simulation-change'));
 }
 window.FoodSimulation={getTime:()=>({date,minute:Number(slider.value)})};
 slider.addEventListener('input',update); update();
})();
