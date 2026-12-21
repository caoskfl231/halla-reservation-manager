const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {classifyBankRow,codesForKind,summarizeBankRows,bankScanTypes}=require('../js/bank-scan-categories.js');
const XLSX=require('../js/vendor/xlsx.full.min.js');
const {readBankSpreadsheet}=require('../js/bank-spreadsheet-parser.js');
const code=(row,parties)=>classifyBankRow(row,parties).code;

test('bank settlement, interest and fee suggestions preserve fund direction without creating revenue',()=>{
 const inRow=(name,memo='')=>({kind:'in',name,memo});
 assert.equal(code(inRow('코페이','전자금융')),'cardReceipt');
 assert.equal(code(inRow('신한12345','전자금융')),'cardReceipt');
 assert.equal(code(inRow('BC-12345','전자금융')),'cardReceipt');
 assert.equal(code(inRow('롯데카드12345','전자금융')),'cardReceipt');
 assert.equal(code(inRow('상대방','가맹입금')),'cardReceipt');
 assert.equal(code(inRow('신한12345','스마트입금')),'in');
 assert.equal(code(inRow('은행','결산이자')),'interest');
 assert.equal(code({kind:'out',name:'은행',memo:'수수료'}),'fee');
 assert.equal(code({kind:'out',name:'삼성12345',memo:'스마트출금'}),'out');
 assert.equal(code({kind:'',name:'코페이',memo:'가맹입금'}),'');
 assert.equal(bankScanTypes.cardReceipt,'카드매출 입금');
 assert.ok(!codesForKind('out').includes('cardReceipt'));
 assert.ok(!codesForKind('in').includes('expense'));
});

test('use exact registered party names, never guess purchase/expense or internal transfer from generic bank labels',()=>{
 const parties=[{name:'드림 FRC',category:'purchase'},{name:'관리 회사',category:'expense'},{name:'단체 고객',category:'sales'}];
 assert.equal(code({kind:'out',name:'드림FRC',memo:'스마트출금'},parties),'purchase');
 assert.equal(code({kind:'out',name:'관리회사',memo:'전자금융'},parties),'expense');
 assert.equal(code({kind:'in',name:'단체고객',memo:'스마트입금'},parties),'sales');
 assert.equal(code({kind:'out',name:'단체고객',memo:'스마트출금'},parties),'out');
 assert.equal(code({kind:'out',name:'할라축산',memo:'스마트출금'},parties),'purchase');
 assert.equal(code({kind:'out',name:'알 수 없는 거래처',memo:'스마트출금'},parties),'out');
 assert.equal(code({kind:'in',name:'알 수 없는 입금처',memo:'전자금융'},parties),'in');
 assert.equal(code({kind:'out',name:'드림FRC',memo:'스마트출금'},[...parties,{name:'드림FRC',category:'expense'}]),'out');
});

test('recognition matches a synthetic legacy bank export with the same column layout',()=>{
 const table=[
  ['은행 거래내역'],[],[],[],[],[],
  ['No','거래일시','보낸분/받는분','출금액(원)','입금액(원)','잔액(원)','내 통장 표시','메모','적요','처리점','구분'],
  [1,'2026.12.20 09:20:30','코페이',0,41000,100000,'','','전자금융','은행',''],
  [2,'2026.12.20 10:20:30','신한12345',0,42000,142000,'','','전자금융','은행',''],
  [3,'2026.12.20 11:20:30','은행',0,40,142040,'','','결산이자','은행',''],
  [4,'2026.12.20 12:20:30','거래처 A',10000,0,132040,'','','스마트출금','은행',''],
  [5,'2026.12.20 13:20:30','은행',500,0,131540,'','','수수료','은행',''],
  [6,'2026.12.20 14:20:30','잔액',0,0,131540,'','','','은행',''],
  [7,'2026.12.20 15:20:30','임의 입금',0,7000,138540,'','','전자금융','은행','']
 ];
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(table),'거래내역');
 const rows=readBankSpreadsheet(XLSX,XLSX.write(book,{bookType:'biff8',type:'array'}),'bank.xls').rows;
 assert.deepEqual(rows.map(r=>code(r)),['cardReceipt','cardReceipt','interest','out','fee','in']);
 assert.equal(rows.length,6);
 const data=rows.map(r=>({...r,ready:true,selected:false,confirmCategory:['in','out'].includes(code(r))}));
 assert.deepEqual(summarizeBankRows(data),{total:6,in:4,out:2,review:2,inAmount:90040,outAmount:10500,selected:0});
});

test('summary includes selections from other tabs; saved rows are not selected again or counted as awaiting review',()=>{
 const sample=[
  {kind:'in',amount:2000,ready:true,selected:true},
  {kind:'out',amount:3000,ready:false,selected:false},
  {kind:'out',amount:200,ready:false,selected:false,saved:true},
  {kind:'in',amount:100,ready:true,selected:true,confirmCategory:true},
  {kind:'',amount:900,ready:false,selected:false}
 ];
 assert.deepEqual(summarizeBankRows(sample),{total:5,in:2,out:2,review:3,inAmount:2100,outAmount:3200,selected:2});
});

test('review UI has direction filters, safe bulk selection and final confirmation; card receipt posts a normal deposit',()=>{
 const html=fs.readFileSync('restaurant-funds.html','utf8'),src=fs.readFileSync('js/bank-scan.js','utf8');
 for(const flow of ['all','in','out','review'])assert.match(html,new RegExp('data-flow="'+flow+'"'));
 assert.match(src,/eligible=Array.from\(list.children,row=>\(\{row,\.\.\.row.review\(\)\}\)\).filter\(r=>matchesFilter\(r\)&&r.ready&&!r.saved\)/);
 assert.match(src,/ready:valid&&!same/);
 assert.match(src,/confirm\(message\)/);
 assert.match(src,/kind:move\?'transfer':r.kind/);
 assert.match(src,/r.code==='expense'\?await expense\(r,a,data\):await fundWrite\('post',data\)/);
 assert.match(src,/용도를 확인하지 않은 기타 입출금/);
});
