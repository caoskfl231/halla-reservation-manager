/* Parse bank exports locally. Do not infer an inflow/outflow from a balance
   column or from an unsigned amount with no transaction type. */
(() => {
 'use strict';
 const MAX_ROWS=1000, MAX_FILE_BYTES=15*1024*1024, SHEET_ROWS=10001, MAX_COLUMNS=256;
 const aliases={
  date:['거래일시','거래일자','거래일','일시','일자','날짜','거래날짜','입출금일시','입출금일자','입출금일','처리일시','처리일자','기표일자','거래일자시간','date','datetime','transactiondate'],
  time:['거래시간','거래시각','시간','거래시분초','처리시간','time'],
  in:['입금','입금액','입금금액','입금금','맡기신금액','맡기신돈','받으신금액','예입금액','수입','수입금액','입금합계','입금액원화','deposit','credit','moneyin'],
  out:['출금','출금액','출금금액','출금금','찾으신금액','찾으신돈','지급금액','지급액','인출금액','인출액','지출','지출금액','출금합계','출금액원화','withdrawal','debit','moneyout'],
  amount:['거래금액','거래액','입출금액','입출금금액','입지급금액','금액','원화금액','amount','transactionamount'],
  kind:['입출금구분','입출구분','입출금','입지급구분','입지급','거래구분','구분','거래종류','거래유형','수입지출구분','수입지출','type','direction','transactiontype'],
  name:['거래처명','거래처','상대방명','상대방','상대예금주','상대방예금주','상대계좌명','상대방계좌명','송금인','입금자명','입금자','수취인명','수취인','보낸분받는분','받는분보낸분','보낸사람받는사람','받는사람보낸사람','보낸분','받는분','보낸사람','받는사람','의뢰인','예금주','기재내용','통장기재내용','통장표시내용','내통장표시','거래처상호','상호명','상호','name','counterparty','payee'],
  sourceCategory:['거래분류','분류','지출구분','회계분류','계정과목','카테고리','category'],
  sourceItem:['세부항목','지출항목','거래항목','항목','품목','item'],
  detail:['거래명세','거래명세서','상세내용','거래상세','거래설명','거래내용','내용','거래내역','적요','거래적요','메모','비고','거래메모','통장메모','description','memo','remarks']
 };
 const normalize=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').replace(/\((?:krw|원|원화)\)|\[(?:krw|원|원화)\]/g,'').replace(/[^a-z0-9가-힣]/g,'');
 const labels=Object.fromEntries(Object.entries(aliases).map(([k,v])=>[k,v.map(normalize)]));
 function header(row){
  const map={},ranks={},details=[],names=[];
  row.forEach((value,i)=>{
   const key=normalize(value);
   for(const [type,choices] of Object.entries(labels)){
    const rank=choices.indexOf(key);
    if(rank<0)continue;
    if(type==='detail')details.push([i,rank]);
    if(type==='name')names.push([i,rank]);
    if(ranks[type]===undefined||rank<ranks[type]){map[type]=i;ranks[type]=rank}
   }
  });
  map.details=details.sort((a,b)=>a[1]-b[1]).map(v=>v[0]);
  map.names=names.sort((a,b)=>a[1]-b[1]).map(v=>v[0]);
  // A card-approval export is not a bank withdrawal statement. Require its own
  // distinctive headings before interpreting an unsigned approval amount.
  const cardColumns={date:'승인일',time:'승인시간',name:'가맹점명',amount:'승인금액',card:'카드번호',reference:'승인번호',status:'상태',industry:'업종명',region:'승인구분',installment:'할부개월수'};
  const card=Object.fromEntries(Object.entries(cardColumns).map(([k,v])=>[k,row.findIndex(c=>normalize(c)===normalize(v))]));
  if(['date','name','amount','card','reference','status'].every(k=>card[k]>=0))return {...card,cardApproval:true};
  const separate=map.in!==undefined&&map.out!==undefined;
  // A single amount column without an explicit direction can still be reviewed,
  // but never auto-classified. Require a transaction-name/detail column in that case.
  const single=map.amount!==undefined&&(map.kind!==undefined||map.name!==undefined||map.detail!==undefined);
  return map.date!==undefined&&(separate||single)?map:null;
 }
 const isSummary=v=>/^(합계|총계|소계|잔액|기초잔액|기말잔액|전일잔액|이월잔액|시작잔액|종료잔액|total|subtotal)$/.test(normalize(v));
 const blank=v=>v==null||String(v).trim()==='';
 const pad=n=>String(n).padStart(2,'0');
 function validDate(y,m,d){
  y=Number(y);m=Number(m);d=Number(d);
  if(!Number.isInteger(y)||y<1900||y>2199||!Number.isInteger(m)||!Number.isInteger(d))return '';
  const date=new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?[y,pad(m),pad(d)].join('-'):'';
 }
 function validTime(h,m,s=0){
  h=Number(h);m=Number(m);s=Number(s);
  return Number.isInteger(h)&&Number.isInteger(m)&&Number.isInteger(s)&&h>=0&&h<24&&m>=0&&m<60&&s>=0&&s<60?[pad(h),pad(m),pad(s)].join(':'):'';
 }
 function parseDate(value,XLSX,date1904){
  if(blank(value))return {};
  const str=String(value).trim().normalize('NFKC');
  let m=str.match(/^(\d{4})\s*(?:년|[.\/-])\s*(\d{1,2})\s*(?:월|[.\/-])\s*(\d{1,2})(?:\s*일|\.)?(?=$|\s|T)(?:[\sT]+(?:(오전|오후|AM|PM)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/i);
  if(!m)m=str.match(/^(\d{4})(\d{2})(\d{2})(?:[\sT]+(?:(오전|오후|AM|PM)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/i);
  if(m){
   let hour=Number(m[5]);const period=m[4]?.toLowerCase();
   if(period&&hour>=1&&hour<=12)hour=hour%12+(['오후','pm'].includes(period)?12:0);
   return {date:validDate(m[1],m[2],m[3]),time:m[5]?validTime(hour,m[6],m[7]||0):'',...(m[5]&&!m[7]?{timePrecision:'minute'}:{})};
  }
  if(typeof value==='number'&&Number.isFinite(value)&&value>=1&&value<110000){
   const code=XLSX.SSF.parse_date_code(value,{date1904});
   if(code)return {date:validDate(code.y,code.m,code.d),time:value%1?validTime(code.H,code.M,code.S):'',...(value%1&&!code.S?{timePrecision:'minute'}:{})};
  }
  return {};
 }
 function parseTime(value){
  if(blank(value))return '';
  if(typeof value==='number'&&value>=0&&value<1){
   const sec=Math.min(86399,Math.round(value*86400));
   return validTime(Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60);
  }
  const m=String(value).trim().match(/^(?:(오전|오후|AM|PM)\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?$/i);
  if(!m)return '';
  let h=Number(m[2]);if(m[1]&&h>=1&&h<=12)h=h%12+(['오후','pm'].includes(m[1].toLowerCase())?12:0);
  return validTime(h,m[3],m[4]||0);
 }

 function minuteOnly(value){
  if(blank(value))return false;
  if(typeof value==='number'&&value>=0&&value<1)return Math.round(value*86400)%60===0;
  return /^(?:(?:오전|오후|AM|PM)\s*)?\d{1,2}:\d{2}$/i.test(String(value).trim());
 }
 function parseMoney(value){
  if(blank(value))return 0;
  if(typeof value==='number')return Number.isSafeInteger(value)&&Math.abs(value)<=999999999999?value:NaN;
  let str=String(value).trim().normalize('NFKC').replace(/\s/g,'').replace(/^[₩￦]/,'').replace(/(?:원|KRW)$/i,'').replace(/−/g,'-');
  if(/^[-–—]$/.test(str))return 0;
  if(/^\(.+\)$/.test(str))str='-'+str.slice(1,-1);
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(str))return NaN;
  const n=Number(str.replaceAll(',',''));
  return Number.isSafeInteger(n)&&Math.abs(n)<=999999999999?n:NaN;
 }
 function parseKind(value){
  const s=normalize(value);
  if(['입금','입','입금거래','입금이체','입금입금','수입','예입','받음','credit','deposit','in'].includes(s))return 'in';
  if(['출금','출','출금거래','출금이체','지급','지출','인출','보냄','debit','withdrawal','out'].includes(s))return 'out';
  return '';
 }
 function cleanText(value){return String(value??'').replace(/\s+/g,' ').trim();}
 function parseSheet(XLSX,sheet,date1904,result){
  if(!sheet['!ref'])return false;
  const range=XLSX.utils.decode_range(sheet['!ref']);
  const full=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref']);
  if(full.e.r-range.s.r+1>SHEET_ROWS||range.e.c-range.s.c+1>MAX_COLUMNS)throw Error('엑셀 표의 크기가 너무 큽니다. 필요한 거래내역만 복사해서 다시 저장해 주세요.');
  const table=XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:'',blankrows:true});
  let map=null, found=false;
  for(let i=0;i<table.length;i++){
   const cells=table[i];
   const candidate=header(cells);
   if(candidate){map=candidate;found=true;continue}
   if(!map||!cells.some(v=>!blank(v)))continue;
   const cell=key=>map[key]===undefined||map[key]<0?'':cells[map[key]];
   if(map.cardApproval){
    const {date,time}=parseDate(cell('date'),XLSX,date1904);
    const amount=parseMoney(cell('amount')),name=cleanText(cell('name')).slice(0,160);
    if(!date||!name||!Number.isFinite(amount)||!amount){if(name&&!isSummary(name))result.skipped++;continue}
    // Retain only the last four digits, never the card number, owner or address.
    const cardLast4=String(cell('card')).trim().match(/(\d{4})$/)?.[1]||'';
    const rawRef=cleanText(cell('reference')).replace(/^'/,'');
    const cardReference=/^\d{4,20}$/.test(rawRef)?rawRef:'';
    const cardStatus=cleanText(cell('status')).slice(0,30);
    const region=cleanText(cell('region'));
    const installment=Number(cell('installment')||0);
    const eligible=amount>0&&cardStatus==='정상'&&(!region||region==='국내')&&Number.isInteger(installment)&&installment===0&&!!cardLast4&&!!cardReference;
    result.rows.push({date,time:time||parseTime(cell('time')),name,amount:Math.abs(amount),kind:eligible?'out':'',source:'cardApproval',cardLast4,cardReference,cardStatus,
     sourceCategory:cleanText(cell('industry')).slice(0,120),memo:[cleanText(cell('industry')),cardStatus,region].filter(Boolean).join(' · ').slice(0,300)});
    if(result.rows.length>MAX_ROWS)throw Error('한 번에 최대 '+MAX_ROWS+'건을 인식할 수 있습니다. 엑셀 파일을 나누어 선택해 주세요.');
    continue;
   }
   const {date,time,timePrecision}=parseDate(cell('date'),XLSX,date1904);
   const values=[cell('in'),cell('out'),cell('amount')];
   if(!date){
    // Do not treat totals, opening balances or ending balances as transactions.
    if(![cell('date'),cell('name'),cell('detail')].some(isSummary)&&values.some(v=>!blank(v)&&parseMoney(v)!==0))result.skipped++;
    continue;
   }
   if([cell('name'),cell('detail')].some(isSummary)||values.every(v=>blank(v)||parseMoney(v)===0))continue;
   let kind='',amount='';
   const notes=[];
   if(map.in!==undefined&&map.out!==undefined){
    const inc=parseMoney(cell('in')),out=parseMoney(cell('out'));
    if(inc>0&&out===0){kind='in';amount=inc}
    else if(out>0&&inc===0){kind='out';amount=out}
    else notes.push('원본 입금: '+cleanText(cell('in'))+' / 출금: '+cleanText(cell('out'))+' (확인 필요)');
   }else{
    const n=parseMoney(cell('amount')),direction=parseKind(cell('kind'));
    if(Number.isFinite(n)&&n!==0){
     amount=Math.abs(n);
     if(direction&&!(direction==='in'&&n<0))kind=direction;
     else if(!direction&&n<0)kind='out';
     else if(!direction&&/^\+/.test(cleanText(cell('amount'))))kind='in';
    }
    if(!kind)notes.push('원본 구분: '+cleanText(cell('kind'))+' / 금액: '+cleanText(cell('amount'))+' (확인 필요)');
   }
   const nameParts=map.names.map(i=>cleanText(cells[i])).filter(Boolean);
   const detailParts=map.details.map(i=>cleanText(cells[i])).filter(Boolean);
   const name=nameParts[0]||detailParts[0]||'';
   notes.unshift(...[...new Set([...nameParts,...detailParts])].filter(v=>v!==name));
   const sourceCategory=cleanText(cell('sourceCategory')).slice(0,120);
   const sourceItem=cleanText(cell('sourceItem')).slice(0,120);
   const bankTime=time||parseTime(cell('time'));
   const minutePrecision=time?timePrecision==='minute':!!bankTime&&minuteOnly(cell('time'));
   result.rows.push({date,time:bankTime,...(minutePrecision?{timePrecision:'minute'}:{}),name:name.slice(0,160),kind,amount,memo:notes.join(' · ').slice(0,300),
    ...(sourceCategory?{sourceCategory}:{}),...(sourceItem?{sourceItem}:{})});
   if(result.rows.length>MAX_ROWS)throw Error('한 번에 최대 '+MAX_ROWS+'건을 인식할 수 있습니다. 엑셀 파일을 나누어 선택해 주세요.');
  }
  return found;
 }
 function readBankSpreadsheet(XLSX,buffer,filename){
  if(buffer.byteLength>MAX_FILE_BYTES)throw Error('엑셀 파일은 최대 15MB까지 선택할 수 있습니다.');
  const extension=String(filename).toLowerCase().split('.').pop();
  if(!['xlsx','xls','csv'].includes(extension))throw Error('엑셀(.xlsx, .xls) 또는 CSV(.csv) 파일을 선택해 주세요.');
  let workbook;
  const options={type:'array',raw:true,cellHTML:false,cellFormula:false,cellStyles:false,bookVBA:false,sheetRows:SHEET_ROWS};
  try{
   if(extension==='csv'){
    let content;
    try{content=new TextDecoder('utf-8',{fatal:true}).decode(buffer)}
    catch{content=new TextDecoder('euc-kr',{fatal:true}).decode(buffer)}
    workbook=XLSX.read(content,{...options,type:'string'});
   }else workbook=XLSX.read(buffer,options);
  }catch{throw Error('엑셀 파일을 열 수 없습니다. 암호를 해제한 엑셀 파일(.xlsx, .xls)이나 CSV로 다시 저장해 주세요.')}
  const result={rows:[],skipped:0,unrecognizedSheets:0};
  const date1904=!!workbook.Workbook?.WBProps?.date1904;
  for(const [index,name] of workbook.SheetNames.entries()){
   if(workbook.Workbook?.Sheets?.[index]?.Hidden)continue;
   const sheet=workbook.Sheets[name];
   if(sheet&&!parseSheet(XLSX,sheet,date1904,result)&&sheet['!ref'])result.unrecognizedSheets++;
  }
  if(!result.rows.length)throw Error('엑셀에서 거래내역을 찾지 못했습니다. 거래일자와 입금액·출금액(또는 거래금액·구분)이 있는 표를 선택해 주세요.');
  return result;
 }
 // Bank web tables are normally copied as tab-separated text. Read headers
 // exactly as for a spreadsheet; never guess a transaction from the balance.
 function readPastedBankTable(XLSX,text){
  if(typeof text!=='string'||!text.includes('\t')||text.length>1000000)throw Error('표의 제목을 포함한 거래내역을 복사해 주세요. 한 번에 최대 100만 글자를 붙여넣을 수 있습니다.');
  const table=XLSX.read(text,{type:'string',raw:true,FS:'\t',cellHTML:false,cellFormula:false,cellStyles:false,sheetRows:SHEET_ROWS});
  const result={rows:[],skipped:0,unrecognizedSheets:0};
  for(const name of table.SheetNames){
   const sheet=table.Sheets[name];
   if(sheet&&!parseSheet(XLSX,sheet,false,result)&&sheet['!ref'])result.unrecognizedSheets++;
  }
  if(result.rows.some(r=>r.source==='cardApproval'))throw Error('카드 승인내역은 파일 선택에서 원본 엑셀을 사용해 주세요.');
  if(!result.rows.length)throw Error('붙여넣은 표에서 거래내역을 찾지 못했습니다. 거래일자와 입금액·출금액(또는 거래금액·구분)이 있는 제목 행까지 복사해 주세요.');
  return result;
 }
 const api={readBankSpreadsheet,readPastedBankTable,MAX_ROWS,MAX_FILE_BYTES};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else globalThis.HallaBankSpreadsheet=api;
})();
