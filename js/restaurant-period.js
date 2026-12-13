const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
const iso=d=>d.toISOString().slice(0,10);
export const today=()=>dayFormat.format(new Date());
export function shiftDay(day,delta){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return iso(d)}
export function shiftMonth(day,delta){const d=new Date(day.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);return iso(d)}
export function presetRange(key,end=today()){
 const first=end.slice(0,7)+'-01';
 switch(key){case 'today':return [end,end];case 'yesterday':return [shiftDay(end,-1),shiftDay(end,-1)];case 'week':return [shiftDay(end,-((new Date(end+'T00:00:00Z').getUTCDay()+6)%7)),end];case 'month':return [first,end];case 'recent':return [shiftDay(end,-29),end];default:throw Error('invalid period')}
}
export function monthRange(day,delta){const first=shiftMonth(day,delta);return [first,shiftDay(shiftMonth(first,1),-1)]}
const calendar='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18"/></svg>';
export function installRestaurantPeriod(){
 const form=document.getElementById('filters'),from=document.getElementById('from'),to=document.getElementById('to'),refresh=document.getElementById('refresh');
 if(!form||!from||!to||form.dataset.periodInstalled)return;
 form.dataset.periodInstalled='1';
 const fromLabel=from.closest('label'),toLabel=to.closest('label'),submit=form.querySelector('button:not([type]),button[type=submit]');
 if(fromLabel)fromLabel.hidden=true;if(toLabel)toLabel.hidden=true;if(submit)submit.hidden=true;if(refresh)refresh.hidden=true;
 form.classList.add('shared-period-filters');
 const controls=document.createElement('div');controls.className='restaurant-period-controls';
 controls.innerHTML='<button type="button" class="restaurant-period-trigger" aria-haspopup="dialog">'+calendar+' 기간 선택</button><span class="restaurant-period-range" aria-live="polite"></span>';
 const title=document.querySelector('main h1');
 if(title){
  const heading=document.createElement('div');heading.className='period-heading';
  title.before(heading);heading.append(title,controls);
 }else form.before(controls);
 const dialog=document.createElement('dialog');dialog.className='restaurant-period-dialog';dialog.setAttribute('aria-label','기간 선택');
 dialog.innerHTML='<header><h2>기간 선택</h2><button type="button" data-close aria-label="닫기">×</button></header><div class="view-content"><div class="period-presets"><button type="button" data-period="today">오늘</button><button type="button" data-period="yesterday">어제</button><button type="button" data-period="week">이번 주</button><button type="button" data-period="month">이번 달</button><button type="button" data-period="recent">최근 30일</button><button type="button" data-all>전체보기</button></div><div class="period-months"><button type="button" data-month="-1">‹ 이전 달</button><button type="button" data-month="1">다음 달 ›</button></div><form class="period-custom"><label>시작일<input type="date" required name="start"></label><label>종료일<input type="date" required name="end"></label><button type="submit">조회하기</button><p role="alert"></p></form></div>';
 document.body.append(dialog);
 const trigger=controls.querySelector('button'),label=controls.querySelector('span'),custom=dialog.querySelector('form'),start=custom.elements.start,end=custom.elements.end,all=dialog.querySelector('[data-all]');
 const sync=()=>{const value=from.value&&to.value?[from.value,to.value].map(v=>v.replaceAll('-','.')).join(' ~ '):'';if(label.textContent!==value)label.textContent=value;const disabled=!refresh||refresh.disabled;if(all.disabled!==disabled)all.disabled=disabled};
 function apply(pair){from.value=pair[0];to.value=pair[1];dialog.close();form.requestSubmit();sync()}
 trigger.onclick=()=>{start.value=from.value||today();end.value=to.value||today();custom.querySelector('[role=alert]').textContent='';sync();dialog.showModal()};
 dialog.querySelector('[data-close]').onclick=()=>dialog.close();
 dialog.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>apply(presetRange(b.dataset.period)));
 dialog.querySelectorAll('[data-month]').forEach(b=>b.onclick=()=>apply(monthRange(from.value||today(),Number(b.dataset.month))));
 all.onclick=()=>{if(!refresh||refresh.disabled)return;refresh.click();dialog.close();sync()};
 custom.onsubmit=e=>{e.preventDefault();if(!start.value||!end.value||start.value>end.value){custom.querySelector('[role=alert]').textContent='시작일과 종료일을 확인해 주세요.';return}apply([start.value,end.value])};
 form.addEventListener('submit',()=>queueMicrotask(sync));document.addEventListener('click',()=>queueMicrotask(sync));new MutationObserver(sync).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','hidden']});sync();
}
