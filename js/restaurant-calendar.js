const weekdays='일월화수목금토';
const shortWon=new Intl.NumberFormat('ko-KR',{notation:'compact',maximumFractionDigits:1});
const won=value=>value.toLocaleString('ko-KR')+'원';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
function node(tag,text,cls){
 const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;
}
function monthDate(month,offset,day){
 const [year,m]=month.split('-').map(Number);
 return new Date(Date.UTC(year,m-1+offset,day)).toISOString().slice(0,10);
}
export function drawMonthGrid(grid,{month,selected,now,values,onDay,allows=()=>true}){
 grid.replaceChildren();
 for(const label of weekdays)grid.append(node('span',label));
 const offset=new Date(month+'-01T00:00:00Z').getUTCDay();
 const days=Number(monthDate(month,1,0).slice(-2));
 for(let i=0;i<Math.ceil((offset+days)/7)*7;i++){
  const key=monthDate(month,0,i-offset+1),num=Number(key.slice(-2));
  if(!key.startsWith(month)){grid.append(node('span',num,'outside'));continue}
  const cell=node('button',null,'cal-cell');cell.type='button';
  cell.append(node('span',num));cell.disabled=!allows(key);
  const items=values(key);
  cell.setAttribute('aria-label',[key,...items.map(v=>v.label+' '+won(v.amount))].join(' '));
  cell.setAttribute('aria-pressed',String(key===selected));
  if(key===now)cell.setAttribute('aria-current','date');
  for(const item of items)if(item.count){
   const text=Math.abs(item.amount)<10000?String(item.amount):shortWon.format(item.amount);
   cell.append(node('small',text,item.color+(text.length>5?' cal-long':'')));
  }
  cell.onclick=()=>onDay(key);grid.append(cell);
 }
}
let detail;
export function selectedLedgerDate(){return detail?.day||''}
export function renderLedgerCalendar(rows,scope,label){
 const get=id=>document.getElementById(id),list=get('rows'),from=get('from'),to=get('to');
 if(!detail){
  const panel=node('section',null,'ledger-calendar'),toolbar=node('div',null,'ledger-calendar-toolbar');
  const button=(text,name)=>{const b=node('button',text);b.type='button';b.setAttribute('aria-label',name);return b};
  const prev=button('‹','이전 달'),next=button('›','다음 달'),monthLabel=node('strong'),toggle=button('목록','목록 보기');
  const controls=node('div');controls.append(prev,monthLabel,next);toolbar.append(controls,toggle);
  const summary=node('div',null,'ledger-calendar-summary'),grid=node('div',null,'ledger-calendar-grid'),notice=node('p');
  panel.append(toolbar,summary,grid,notice);list.before(panel);
  detail={panel,prev,next,monthLabel,toggle,grid,notice,summary};
 }
 const d=detail;
 if(d.scope!==scope||d.from!==from.value||d.to!==to.value){
  Object.assign(d,{scope,from:from.value,to:to.value,month:to.value.slice(0,7),day:'',listMode:false});
 }
 function draw(){
  const now=today(),month=d.month,byDay=new Map();
  let count=0,total=0;
  for(const row of rows){
   if(!row.date.startsWith(month+'-'))continue;
   const item=byDay.get(row.date)||{amount:0,count:0,label,color:label==='매출'?'flow-in':'flow-out'};
   item.amount+=Number(row.amount)||0;item.count++;byDay.set(row.date,item);
   count++;total+=Number(row.amount)||0;
  }
  d.monthLabel.textContent=month.replace('-','. ');
  d.summary.replaceChildren(node('span',label+' 합계 ('+count+'건)'),node('strong',won(total)));
  d.next.disabled=month>=now.slice(0,7);
  for(const [b,step] of [[d.prev,-1],[d.next,1]])b.onclick=()=>{
   const first=monthDate(month,step,1),last=monthDate(first.slice(0,7),1,0);
   from.value=first;to.value=last>now?now:last;
   const form=get('filters');form.dispatchEvent(new Event('period-month'));form.requestSubmit();
  };
  d.toggle.textContent=d.listMode?'달력':'목록';
  d.toggle.setAttribute('aria-label',d.toggle.textContent+' 보기');
  d.toggle.onclick=()=>{d.day='';d.listMode=!d.listMode;draw()};
  d.grid.hidden=d.listMode;
  drawMonthGrid(d.grid,{month,selected:d.day,now,values:key=>byDay.has(key)?[byDay.get(key)]:[],
   allows:key=>key>=from.value&&key<=to.value&&key<=now,onDay:key=>{d.day=key;draw()}});
  list.hidden=!d.listMode&&!d.day;
  for(const row of list.querySelectorAll('details[data-date]')){
   row.hidden=Boolean(d.day&&row.dataset.date!==d.day);
   if(d.day===row.dataset.date)row.open=true;
  }
  d.notice.hidden=!d.day;
  if(d.day)d.notice.textContent=d.day+' · '+(byDay.get(d.day)?.count||0)+'건';
 }
 draw();
}
