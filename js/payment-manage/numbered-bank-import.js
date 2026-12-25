// The KB clipboard export can include a row number before its transaction date.
// Keep this path separate from card slips and existing unnumbered bank imports.
const prefix=/^\s*\d{1,9}[.)]?[ \t]+(?=\d{4}[./-]\d{2}[./-]\d{2}(?:[ \t]|$))/;
export const hasNumberedBankPrefix=line=>prefix.test(String(line??'').normalize('NFKC'));

export function numberedBankColumnOrder(lines){
 // The existing KB no-header format is withdrawal then deposit. Honor an
 // explicit header when the bank export presents the opposite order.
 for(const line of lines){
  if(!/거래\s*(?:일시|일자|일)|입출금\s*일시/.test(line))continue;
  const out=line.search(/출금\s*(?:금액|액)|(?:^|[\t ])출금(?=[\t ]|$)/),inn=line.search(/입금\s*(?:금액|액)|(?:^|[\t ])입금(?=[\t ]|$)/);
  if(out>=0&&inn>=0)return inn<out?'in-out':'out-in';
 }
 return 'out-in';
}

const moneyPattern='(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
const money=(raw,{blank=false,signed=false}={})=>{
 const s=String(raw??'').trim();
 if(blank&&(s===''||s==='-'||s==='–'))return 0;
 if(!new RegExp('^'+(signed?'[-−]?':'')+'(?:₩\\s*)?'+moneyPattern+'\\s*원?$').test(s))return null;
 const n=Number(s.replace(/[,₩원\s]/g,'').replace('−','-'));
 return Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER?n:null;
};

function columnsToRow(cols,order){
 if(cols.length<3)return null;
 const vendor=cols[0].trim();
 if(!vendor)return null;
 const first=money(cols[1],{blank:true}),second=money(cols[2],{blank:true});
 if(first===null||second===null)return null;
 // Do not invent a direction when both sides are positive or both are zero.
 if((first>0)===(second>0))return null;
 const out=order==='in-out'?second:first,inn=order==='in-out'?first:second;
 const balance=cols.length>=4?money(cols[3],{blank:true,signed:true}):0;
 if(balance===null)return null;
 return {vendor,out,inn,balance,memo:cols.slice(4).join(' ').trim(),flow:out>0?'out':'in',amount:out||inn};
}

export function parseNumberedBankPayment(line,order='out-in'){
 const text=String(line??'').normalize('NFKC');
 if(!hasNumberedBankPrefix(text))return null;
 const body=text.replace(prefix,'');
 const m=body.match(/^(\d{4})[./-](\d{2})[./-](\d{2})[ \t]+(\d{2}):(\d{2}):(\d{2})[ \t]+(.*)$/);
 if(!m)return null;
 const [,y,mo,da,hh,mi,ss,tail]=m;
 const date=y+'-'+mo+'-'+da,dt=new Date(date+'T00:00:00Z');
 if(!Number.isFinite(+dt)||dt.toISOString().slice(0,10)!==date||+hh>23||+mi>59||+ss>59)return null;
 let row=null;
 if(tail.includes('\t')){
  // Empty debit/credit cells must keep their original positions.
  row=columnsToRow(tail.split('\t').map(s=>s.trim()),order);
 }else{
  // HTML bank tables are often pasted as padded text instead of TSV.
  const aligned=tail.trim().split(/ {2,}/);
  if(aligned.length>=3)row=columnsToRow(aligned,order);
  if(!row){
   const m=tail.trim().match(new RegExp('^(.+?)\\s+('+moneyPattern+'\\s*원?|[-–])\\s+('+moneyPattern+'\\s*원?|[-–])$'));
   if(m){
    // In space-only copies, do not interpret an ambiguous third numeric
    // column as an amount if a non-numeric vendor precedes it.
    const vendor=m[1].trim();
    const ambiguous=/\s\d[\d,.]*$/.test(vendor);
    if(!ambiguous)row=columnsToRow([vendor,m[2],m[3]],order);
   }
  }
 }
 if(!row)return null;
 return {...row,date,dateTime:y+'.'+mo+'.'+da+' '+hh+':'+mi+':'+ss};
}
