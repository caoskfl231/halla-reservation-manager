const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
const iso=d=>d.toISOString().slice(0,10);
export const today=()=>dayFormat.format(new Date());
export function shiftDay(day,delta){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return iso(d)}
export function shiftMonth(day,delta){const d=new Date(day.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);return iso(d)}
export function periodRange(mode,anchor,step=0,limit=today()){
 const [first,last]=calendarRange(mode,anchor,step);
 if(first>limit)return periodRange(mode,limit,0,limit);
 return [first,last>limit?limit:last];
}
export function monthShortcutRange(offset,limit=today()){return periodRange('month',limit,offset,limit)}
function calendarRange(mode,anchor,step){
 if(mode==='day'){const day=shiftDay(anchor,step);return [day,day]}
 if(mode==='week'){
  const weekday=new Date(anchor+'T00:00:00Z').getUTCDay();
  const first=shiftDay(anchor,7*step-(weekday+6)%7);
  return [first,shiftDay(first,6)];
 }
 const months=mode==='year'?12:1;
 const first=shiftMonth(months===12?anchor.slice(0,4)+'-01-01':anchor,months*step);
 return [first,shiftDay(shiftMonth(first,months),-1)];
}
const periodNames={day:'일별',week:'주별',month:'월별',year:'년별',custom:'직접 선택'};
function periodCaption(mode,from,to){
 if(mode==='all')return ['', '전체 기간'];
 if(!from||!to)return ['', ''];
 const year=from.slice(0,4),lastYear=to.slice(0,4);
 const years=year===lastYear?year+'년':year+'년 ~ '+lastYear+'년';
 function shortDate(value){
  const weekday=new Date(value+'T00:00:00Z').getUTCDay();
  return value.slice(5).replace('-','.')+'('+'일월화수목금토'[weekday]+')';
 }
 return [years+' · '+periodNames[mode],from===to?shortDate(from):shortDate(from)+' ~ '+shortDate(to)];
}
const calendar='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18"/></svg>';
export function installRestaurantPeriod(){
 const funds=document.getElementById('fund-filter');
 const form=funds||document.getElementById('filters'), get=id=>document.getElementById((funds?'fund-':'')+id);
 const from=get('from'),to=get('to'),refresh=get('refresh');
 if(!form||!from||!to||form.dataset.periodInstalled)return;
 form.dataset.periodInstalled='1';
 const fromLabel=from.closest('label'),toLabel=to.closest('label'),submit=form.querySelector('button:not([type]),button[type=submit]');
 if(fromLabel)fromLabel.hidden=true;if(toLabel)toLabel.hidden=true;if(submit)submit.hidden=true;if(refresh)refresh.hidden=true;
 form.classList.add('shared-period-filters');
 const controls=document.createElement('div');controls.className='restaurant-period-controls';
 controls.innerHTML='<button type="button" class="restaurant-period-trigger" aria-haspopup="dialog">'+calendar+' 기간 선택</button><div class="period-navigation"><button type="button" data-step="-1" aria-label="이전 기간"><svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button><span class="restaurant-period-range" aria-live="polite"><small></small><strong></strong></span><button type="button" data-step="1" aria-label="다음 기간"><svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button></div>';
 const title=document.querySelector('main h1');
 if(funds)document.querySelector('#history-panel .history-controls').append(controls);
 else if(title){
  const heading=document.createElement('div');heading.className='period-heading';
  title.before(heading);heading.append(title,controls);
 }else form.before(controls);
 const dialog=document.createElement('dialog');dialog.className='restaurant-period-dialog';dialog.setAttribute('aria-label','기간 선택');
 dialog.innerHTML='<header><h2>기간 선택</h2><button type="button" data-period-close aria-label="닫기">×</button></header><div class="view-content"><div class="period-presets"><button type="button" data-period="day">일별</button><button type="button" data-period="week">주별</button><button type="button" data-period="month">월별</button><button type="button" data-period="year">년별</button><button type="button" data-month-shortcut="-1">지난달</button><button type="button" data-month-shortcut="0">이번달</button><button type="button" data-all>전체보기</button></div><form class="period-custom"><label>시작일<input type="date" required name="start"></label><label>종료일<input type="date" required name="end"></label><button type="submit">조회하기</button><p role="alert"></p></form></div>';
 document.body.append(dialog);
 const trigger=controls.querySelector('button'),caption=controls.querySelector('.restaurant-period-range small'),dates=controls.querySelector('.restaurant-period-range strong'),custom=dialog.querySelector('form'),start=custom.elements.start,end=custom.elements.end,all=dialog.querySelector('[data-all]');
 let mode='month';
 const steps=controls.querySelectorAll('[data-step]'),presets=dialog.querySelectorAll('[data-period]'),monthShortcuts=dialog.querySelectorAll('[data-month-shortcut]');
 const navigation=controls.querySelector('.period-navigation');
 if(!funds)document.querySelector('.app-header').append(navigation);
 function sync(){
  const [context,value]=periodCaption(mode,from.value,to.value);
  if(caption.textContent!==context)caption.textContent=context;
  if(dates.textContent!==value)dates.textContent=value;
  for(const button of steps){
   const hidden=mode==='all'||mode==='custom'||!from.value;
   if(button.hidden!==hidden)button.hidden=hidden;
   const atLimit=button.dataset.step==='1'&&to.value>=today();
   if(button.disabled!==atLimit)button.disabled=atLimit;
  }
  for(const button of presets)button.setAttribute('aria-pressed',String(button.dataset.period===mode));
  const now=today();
  for(const button of monthShortcuts){
   const [first,last]=monthShortcutRange(Number(button.dataset.monthShortcut),now);
   button.setAttribute('aria-pressed',String(mode==='month'&&from.value===first&&to.value===last));
  }
  all.setAttribute('aria-pressed',String(mode==='all'));
  const disabled=!refresh||refresh.disabled;
  if(all.disabled!==disabled)all.disabled=disabled;
 }
 function apply(pair,nextMode){
  mode=nextMode;[from.value,to.value]=pair;
  if(dialog.open)dialog.close();
  form.requestSubmit();sync();
 }
 trigger.onclick=()=>{start.value=from.value||today();end.value=to.value||today();custom.querySelector('[role=alert]').textContent='';sync();dialog.showModal()};
 dialog.querySelector('[data-period-close]').onclick=()=>dialog.close();
 for(const button of presets)button.onclick=()=>apply(periodRange(button.dataset.period,today()),button.dataset.period);
 for(const button of monthShortcuts)button.onclick=()=>apply(monthShortcutRange(Number(button.dataset.monthShortcut)),'month');
 for(const button of steps)button.onclick=()=>apply(periodRange(mode,from.value,Number(button.dataset.step)),mode);
 all.onclick=()=>{if(!all.disabled){mode='all';refresh.click();dialog.close();sync()}};
 custom.onsubmit=e=>{
  e.preventDefault();
  if(start.value>end.value){custom.querySelector('[role=alert]').textContent='조회 기간을 확인해 주세요.';return}
  apply([start.value,end.value],'custom');
 };
 form.addEventListener('period-month',()=>{mode='month';sync()});
 form.addEventListener('submit',()=>queueMicrotask(sync));
 new MutationObserver(sync).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','hidden']});sync();
}
