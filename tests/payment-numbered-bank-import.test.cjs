const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const parser=require('../js/payment-manage/numbered-bank-import.js');
const {hasNumberedBankPrefix,numberedBankColumnOrder,parseNumberedBankPayment}=parser;

const source=fs.readFileSync(require.resolve('../js/payment-manage.js'),'utf8');
const parseFunction=source.slice(source.indexOf('function parsePaymentImportRaw()'),source.indexOf('/* =========================\n   좌측 입출금 분류 요약 박스',source.indexOf('function parsePaymentImportRaw()')));
function recognize(raw){
 const env={
  ...parser,console,paymentImportTextarea:{value:raw},importRecords:[],
  paymentImportResultBody:{innerHTML:''},paymentImportCountSpan:{textContent:''},paymentImportStatus:{textContent:''},
  importSuppliers:[],importCustomers:[],importVendorPrefs:{},cashflowItems:[],IMPORT_MODE_TRANSFER:'transfer',
  parseMoney:value=>Number(String(value).replace(/[^\d.-]/g,''))||0,
  findSupplierForVendor:()=>null,findCustomerForVendor:()=>null,
  guessImportCategory:()=> '기타',normalizeVendorName:v=>v.trim(),renderPaymentImportTable:()=>{}
 };
 vm.runInNewContext(parseFunction+'\nparsePaymentImportRaw()',env);
 return {records:JSON.parse(JSON.stringify(env.importRecords)),status:env.paymentImportStatus.textContent};
}

test('numbered KB five-column clipboard rows are recognized through actual import function',()=>{
 const rows=[
  '1    2026.12.25 05:27:27    가상입금  0    150,000',
  '2    2026.12.24 17:29:18    인터넷거래    810,000  0',
  '3    2026.12.24 12:52:19    테스트(가상상사)    0    9,000',
  '4    2026.12.24 10:49:09    740000000B    0    25,400',
  '5    2026.12.24 10:38:49    급여당행급여1건    3,000,000    0'
 ];
 const {records}=recognize(rows.join('\n'));
 assert.equal(records.length,5);
 assert.deepEqual(records.map(r=>r.flow),['in','out','in','in','out']);
 assert.equal(records.reduce((sum,r)=>sum+r.inn,0),184400);
 assert.equal(records.reduce((sum,r)=>sum+r.out,0),3810000);
 assert.equal(records[0].dateTime,'2026.12.25 05:27:27');
 assert.equal(records[3].vendor,'740000000B');
});
test('TSV retains combined or separate date/time, spaces in payee, blank amount, balance and memo',()=>{
 const rows=[
  '1\t2026.12.25 05:27:27\t가상 거래처\t\t150,000\t200,000\t입금 메모',
  '2\t2026-12-24\t17:29:18\t테스트 업체\t810,000\t',
 ];
 const {records}=recognize(rows.join('\n'));
 assert.equal(records.length,2);
 assert.deepEqual(records.map(r=>[r.vendor,r.out,r.inn,r.balance,r.memo]),[
  ['가상 거래처',0,150000,200000,'입금 메모'],['테스트 업체',810000,0,0,'']
 ]);
 assert.ok(records.every(r=>!r.approvalNo&&!r.cardNo));
});
test('explicit reversed bank header is respected, and bank counterparty labels do not flip direction',()=>{
 const raw='순번 거래일시 입금자명 입금액 출금액\n1\t2026.12.25 05:27:27\t가상업체\t150,000\t0';
 assert.equal(recognize(raw).records[0].flow,'in');
 assert.equal(numberedBankColumnOrder(['거래일시 입금자명 출금액 입금액']),'out-in');
});
test('bad numbered rows are excluded with visible warning; no guessing on ambiguous or zero amounts',()=>{
 const {records,status}=recognize([
  '1 2026.12.25 05:27:27 업체 0 12,000',
  '2 2026.12.25 05:27:27 업체 10,000 5,000',
  '3 2026.02.30 05:27:27 업체 0 12,000',
  '4 2026.12.25 25:27:27 업체 0 12,000',
  '5 2026.12.25 05:27:27 업체 오류 12,000',
  '6 2026.12.25 05:27:27 업체 0 0',
  '7 2026.12.25 05:27:27 업체 0 1,2,3'
 ].join('\n'));
 assert.equal(records.length,1);assert.match(status,/6건은 제외/);
 assert.equal(parseNumberedBankPayment('8 2026.12.25 05:27:27 업체 0 10,000 30,000'),null);
 assert.equal(parseNumberedBankPayment('9 2026.12.25 05:27:27 123456 0 10,000').vendor,'123456');
});
test('existing unnumbered bank and explicit card approval imports still work; sequence is not a date',()=>{
 assert.equal(hasNumberedBankPrefix('2026.12.25 05:27:27 업체 0 12,000'),false);
 const {records}=recognize('2026.12.25 05:27:27 업체 0 12,000\n2026.12.24 05:27:27\t업체\t12,000\t0');
 assert.deepEqual(records.map(r=>r.flow),['in','out']);
 const card=recognize('승인일\t승인시간\t부서번호\t부서명\t카드번호\t이용자명\t가맹점명\t업종명\t결제방법\t할부개월수\t승인금액\t승인번호\n2026.12.25\t05:27:27\tABC\t테스트\t****\t가상\t테스트마트\t소매\t일시불\t0\t12,000\tT00001').records;
 assert.equal(card.length,1);assert.equal(card[0].approvalNo,'T00001');assert.equal(card[0].out,12000);
});
test('payment page requests the revised import module',()=>{
 assert.match(fs.readFileSync(require.resolve('../payment-manage.html'),'utf8'),/payment-manage\.js\?v=kb-numbered-01/);
 assert.match(source,/numbered-bank-import\.js\?v=kb-numbered-01/);
});
