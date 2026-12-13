import {summarizeRestaurant,salesRatio} from './restaurant-statistics-calc.js?v=statistics-01';
const $=id=>document.getElementById(id);
const from=$('from'),to=$('to');const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());from.value=today.slice(0,7)+'-01';to.value=today;
let rows=null;
function render(){
 if(!rows||!from.value||!to.value||from.value>to.value)return;
 const s=summarizeRestaurant(rows,[],[],from.value,to.value);
 const money=n=>n.toLocaleString('ko-KR')+'원';
 for(const k of ['gross','purchase','expense'])$('home-'+k).textContent=money(s[k]);
 const ratio=salesRatio(s.remaining,s.gross);
 $('home-remaining').textContent=money(s.remaining)+' · '+(ratio===null?'—':ratio.toLocaleString('ko-KR',{maximumFractionDigits:1})+'%');
 $('home-remaining').classList.toggle('negative',s.remaining<0);
 $('home-status').textContent='';$('home-status').hidden=true;
}
$('filters').onsubmit=e=>{e.preventDefault();render()};$('refresh').onclick=()=>{if(!rows)return;const dates=rows.map(r=>r.date).filter(Boolean).sort();from.value=dates[0]||today;to.value=dates.at(-1)||today;render()};
try{const db=await import('./db.js?v=app-20261018-working-mobile-02');rows=await db.getTransactions();$('refresh').disabled=false;render();}
catch(error){$('home-status').textContent='자료를 불러오지 못했습니다. 전체메뉴에서 최신 자료를 불러와 주세요.';}
