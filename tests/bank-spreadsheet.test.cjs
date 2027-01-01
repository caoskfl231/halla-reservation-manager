const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const XLSX=require('../js/vendor/xlsx.full.min.js');
const {readBankSpreadsheet}=require('../js/bank-spreadsheet-parser.js');

function workbook(rows,format='xlsx',other=[],date1904=false){
 const book=XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'거래내역');
 for(const [name,values] of other)XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(values),name);
 if(date1904)book.Workbook={WBProps:{date1904:true}};
 return XLSX.write(book,{type:'array',bookType:format==='xls'?'biff8':format});
}
const rows=[
 ['국민은행 거래내역 조회'],
 ['조회기간','2026-12-01 ~ 2026-12-21'],
 [],
 ['거래일시','적요','보낸분/받는분','출금액(원)','입금액(원)','잔액(원)'],
 ['2026.12.20 13:02:03','인터넷뱅킹','할라축산','100,000원','-',400000],
 ['2026-12-21 09:06','카드대금','코페이',0,41200,441200],
 ['합계','','',100000,41200,441200],
 ['2026-12-21','전일잔액','',0,400000,400000]
];
for(const format of ['xlsx','xls'])test(format+' bank export: finds headers after metadata, ignores totals and balances',()=>{
 const result=readBankSpreadsheet(XLSX,workbook(rows,format),'거래내역.'+format);
 assert.deepEqual(result.rows,[
  {date:'2026-12-20',time:'13:02:03',name:'할라축산',kind:'out',amount:100000,memo:'인터넷뱅킹'},
  {date:'2026-12-21',time:'09:06:00',timePrecision:'minute',name:'코페이',kind:'in',amount:41200,memo:'카드대금'}
 ]);
 assert.equal(result.skipped,0);
});
test('Excel numeric date, separate time and reversed credit/debit columns',()=>{
 const excelDate=(Date.UTC(2026,11,20)-Date.UTC(1899,11,30))/86400000;
 const result=readBankSpreadsheet(XLSX,workbook([
 ['거래일자','거래시간','입금금액','출금금액','적요','내용','잔액'],
 [excelDate,0.5,120000,0,'전자금융','드림FRC',1234567],
 [excelDate+1+0.25,'',0,4500,'자동이체','관리비',1230067],
 ]),'bank.xlsx');
 assert.deepEqual(result.rows.map(r=>[r.date,r.time,r.kind,r.amount,r.name,r.memo]),[
 ['2026-12-20','12:00:00','in',120000,'드림FRC','전자금융'],
 ['2026-12-21','06:00:00','out',4500,'관리비','자동이체']
 ]);
});
test('1904 workbook date system',()=>{
 const date=(Date.UTC(2026,11,20)-Date.UTC(1904,0,1))/86400000;
 const result=readBankSpreadsheet(XLSX,workbook([['거래일','입금','출금','내용'],[date,20,0,'입금자']],'xlsx',[],true),'bank.xlsx');
 assert.equal(result.rows[0].date,'2026-12-20');
});
test('single amount and direction with Korean date and type, does not guess unsigned amount without a type',()=>{
 const result=readBankSpreadsheet(XLSX,workbook([
 ['거래날짜','거래구분','거래금액','거래처명'],
 ['2026년 12월 20일','입금',5000,'A'],
 [20261221,'출금',-1000,'B'],
 ['2026-12-21','이체',2200,'C'],
 ['2026-12-21','입금',-800,'D'],
 ]),'bank.xlsx');
 assert.deepEqual(result.rows.map(r=>[r.date,r.kind,r.amount]),[
  ['2026-12-20','in',5000],['2026-12-21','out',1000],['2026-12-21','',2200],['2026-12-21','',800]
 ]);
});
test('ambiguous/negative debit-credit columns require review; invalid date is skipped and counted',()=>{
 const result=readBankSpreadsheet(XLSX,workbook([
 ['거래일','입금','출금','내용'],
 ['2026-12-20',100,200,'A'],
 ['2026-12-20',-100,0,'B'],
 ['2026-12-20','abc',100,'C'],
 ['2026-02-30',100,0,'D'],
 ['2026-12-20',0,0,'E'],
 ]),'bank.xlsx');
 assert.equal(result.rows.length,3);assert.equal(result.skipped,1);
 assert.ok(result.rows.every(r=>r.kind===''&&r.amount===''&&r.memo.includes('확인 필요')));
});
test('UTF-8 CSV input and invalid layout rejection',()=>{
 const result=readBankSpreadsheet(XLSX,Buffer.from('거래일,거래처,입금액,출금액,잔액\n2026-12-21,할라축산,0,"10,000",100000'),'bank.csv');
 assert.equal(result.rows[0].name,'할라축산');
 assert.equal(result.rows[0].amount,10000);assert.equal(result.rows[0].kind,'out');
 assert.throws(()=>readBankSpreadsheet(XLSX,workbook([['일자','잔액'],['2026-12-20',1000]]),'bank.xlsx'),/거래내역을 찾지 못했습니다/);
 assert.throws(()=>readBankSpreadsheet(XLSX,Buffer.from('bad'),'bank.pdf'),/엑셀/);
});
test('multiple sheets, repeated header, and unsupported sheet reporting',()=>{
 const head=['거래일','입금','출금','내용'];
 const result=readBankSpreadsheet(XLSX,workbook([head,['2026-12-20',500,0,'A'],head,['2026-12-21',0,20,'B']],'xlsx',[
 ['정리',[['이름','금액'],['합계',520]]],['추가',[head,['2026-12-21',400,0,'C']]]
 ]),'bank.xlsx');
 assert.equal(result.rows.length,3);assert.equal(result.unrecognizedSheets,1);
});
test('limits and integration keep photo OCR and confirmation/duplicate checks in place',()=>{
 const huge=Array.from({length:1001},()=>['2026-12-20',1,0,'A']);
 assert.throws(()=>readBankSpreadsheet(XLSX,workbook([['거래일','입금','출금','내용'],...huge]),'bank.xlsx'),/최대 1000건/);
 const html=fs.readFileSync('restaurant-funds.html','utf8');
 const scan=fs.readFileSync('js/bank-scan.js','utf8');
 assert.match(html,/accept="\.xlsx,\.xls,\.csv/);assert.match(scan,/photo:\{[^}]*accept:\x27image\/\*/);
 assert.match(scan,/await readSpreadsheet\(files\[0\]\)/);
 assert.match(scan,/runOCR\(prepared\)/);
 assert.match(scan,/rows\.forEach\(addRow\)/);
 assert.match(scan,/duplicate\(seen,r,account\)/);
 assert.match(scan,/선택한 거래를 장부에 저장하고 창을 닫을까요/);
});
test('classic Web Worker loads local SheetJS and parses the selected file without network access',async()=>{
 const vm=require('node:vm'),path=require('node:path');
 const context=vm.createContext({ArrayBuffer,Uint8Array,TextDecoder,TextEncoder});
 context.self=context;
 const imports=[];
 context.importScripts=(...urls)=>{
  for(const url of urls){
   imports.push(url);
   assert.ok(!/^https?:/i.test(url));
   const local=path.join(process.cwd(),'js',url.split('?')[0]);
   vm.runInContext(fs.readFileSync(local,'utf8'),context,{filename:local});
  }
 };
 let message;
 context.postMessage=value=>{message=value};
 vm.runInContext(fs.readFileSync('js/bank-spreadsheet-worker.js','utf8'),context);
 const buffer=workbook([['거래일시','입금액','출금액','보낸분'],['2026-12-21',1200,0,'코페이']]);
 await context.onmessage({data:{name:'bank.xlsx',size:buffer.byteLength,arrayBuffer:async()=>buffer}});
 assert.equal(imports.length,2);
 assert.equal(message.error,undefined);
 assert.equal(message.result.rows[0].name,'코페이');
 assert.equal(message.result.rows[0].amount,1200);
 assert.equal(message.result.rows[0].kind,'in');
});

test('reads transaction description and separate source category and item columns from XLSX',()=>{
 const result=readBankSpreadsheet(XLSX,workbook([
 ['거래일','거래처명','입금액','출금액','거래명세','분류','세부항목'],
 ['2026-12-24','테스트 상점',0,10960,'12월 자동이체','소모품','세제']
 ]),'bank.xlsx');
 assert.deepEqual(result.rows,[{date:'2026-12-24',time:'',name:'테스트 상점',kind:'out',amount:10960,memo:'12월 자동이체',sourceCategory:'소모품',sourceItem:'세제'}]);
});

test('card approval export uses distinct headers, only card last four, skips unsafe approval kinds',()=>{
 const head=['승인일','승인시간','카드번호','이용자명','가맹점명','업종명','할부개월수','승인금액','승인구분','승인번호','상태'];
 const data=[head,['2026.12.26','10:38:50','1234-56**-****-0001','테스트','테스트잡화','일반잡화판매점',0,20000,'국내','12345678','정상'],
  ['2026.12.26','11:00:00','1234-56**-****-0002','테스트','테스트주유소','주유소',0,90000,'국내','12345679','정상'],
  ['2026.12.26','11:00:00','1234-56**-****-0002','테스트','테스트주유소','주유소',0,-90000,'국내','12345679','취소'],
  ['2026.12.26','11:00:00','1234-56**-****-0002','테스트','테스트주유소','주유소',3,30000,'국내','12345680','정상'],
  ['2026.12.26','11:00:00','1234-56**-****-0002','테스트','해외','기타',0,30000,'해외','12345681','정상']];
 const result=readBankSpreadsheet(XLSX,workbook(data,'xls'),'approval.xls');
 assert.deepEqual(result.rows.map(r=>[r.source,r.cardLast4,r.kind,r.amount]),[
  ['cardApproval','0001','out',20000],['cardApproval','0002','out',90000],['cardApproval','0002','',90000],['cardApproval','0002','',30000],['cardApproval','0002','',30000]]);
 assert.equal(result.rows[0].cardReference,'12345678');
 assert.ok(!JSON.stringify(result).includes('1234-56'));assert.ok(!Object.hasOwn(result.rows[0],'이용자명'));
});

test('equal-value incoming transfers retain distinct source seconds and minute-only timestamps are marked',()=>{
 const table=[['거래일자','거래시간','적요','출금(원)','입금(원)','내용','잔액(원)','거래점'],
 ['2026-11-19','15:44:02','모바일',0,10000000,'테스트 입금자',20000000,'가상'],
 ['2026-11-19','15:43:35','모바일',0,10000000,'테스트 입금자',10000000,'가상'],
 ['2026-11-19','15:43','모바일',0,10000000,'테스트 입금자',0,'가상'],
 ['2026-11-19','15:43:00','모바일',0,10000000,'테스트 입금자',0,'가상']];
 const {rows}=readBankSpreadsheet(XLSX,workbook(table,'xls'),'bank.xls');
 assert.deepEqual(rows.map(r=>[r.time,r.timePrecision,r.kind,r.amount]),[
 ['15:44:02',undefined,'in',10000000],['15:43:35',undefined,'in',10000000],['15:43:00','minute','in',10000000],['15:43:00',undefined,'in',10000000]]);
});

test('copied bank table reads the actual deposit and withdrawal columns, never the balance',()=>{
 const {readPastedBankTable}=require('../js/bank-spreadsheet-parser.js');
 const result=readPastedBankTable(XLSX,rows.map(r=>r.join('\t')).join('\r\n'));
 assert.deepEqual(result.rows,[
  {date:'2026-12-20',time:'13:02:03',name:'할라축산',kind:'out',amount:100000,memo:'인터넷뱅킹'},
  {date:'2026-12-21',time:'09:06:00',timePrecision:'minute',name:'코페이',kind:'in',amount:41200,memo:'카드대금'}
 ]);
 assert.equal(result.skipped,0);
});

test('copied table respects reversed column order, separate time, and ambiguous rows',()=>{
 const {readPastedBankTable}=require('../js/bank-spreadsheet-parser.js');
 const text=[
  ['거래일자','거래시간','입금금액','출금금액','상대방','잔액'],
  ['2026.12.30','12:34:56','0','299,200','대영주류','300,000'],
  ['2026.12.30','12:35:56','10,000','0','거래처','310,000'],
  ['2026.12.30','12:37:56','200','500','확인필요','309,500']
 ].map(r=>r.join('\t')).join('\n');
 const result=readPastedBankTable(XLSX,text);
 assert.deepEqual(result.rows.map(r=>[r.time,r.kind,r.amount]),[['12:34:56','out',299200],['12:35:56','in',10000],['12:37:56','','']]);
 assert.match(result.rows[2].memo,/확인 필요/);
});

test('copied table without the headings or containing only balance is rejected',()=>{
 const {readPastedBankTable}=require('../js/bank-spreadsheet-parser.js');
 assert.throws(()=>readPastedBankTable(XLSX,'2026.12.30\t대영주류\t299,200\t300,000'),/제목 행/);
 assert.throws(()=>readPastedBankTable(XLSX,'거래일자\t거래처명\t잔액\n2026.12.30\t대영주류\t300,000'),/제목 행/);
 assert.throws(()=>readPastedBankTable(XLSX,'승인일\t가맹점명\t승인금액\t카드번호\t승인번호\t상태\n2026-12-30\t테스트\t50000\t****1234\t12345678\t정상'),/원본 엑셀/);
});
