// Share the selected home date range with the three ledger pages.
const validDay=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+'T00:00:00Z');
 return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===value;
};
export function ledgerRange(search,today){
 const params=new URLSearchParams(search),from=params.get('from'),to=params.get('to');
 return validDay(from)&&validDay(to)&&from<=to?[from,to]:[today.slice(0,7)+'-01',today];
}
export function ledgerHref(file,from,to){
 const q=new URLSearchParams({business:'restaurant',v:'home-clean-01',from,to});
 return file+'?'+q.toString();
}
export function monthHeading(from,to,today){
 if(!validDay(from)||!validDay(to)||from.slice(0,7)!==to.slice(0,7)||!from.endsWith('-01'))return '기간별 영업현황';
 const next=new Date(from+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0);
 return to===next.toISOString().slice(0,10)||(from.slice(0,7)===today.slice(0,7)&&to===today)?'월별 영업현황':'기간별 영업현황';
}
