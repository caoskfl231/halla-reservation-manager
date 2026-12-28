const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const bank=fs.readFileSync('js/bank-scan.js','utf8'),expenses=fs.readFileSync('js/restaurant-expenses.js','utf8'),funds=fs.readFileSync('js/restaurant-funds.js','utf8');
const historicalScanNote=vm.runInNewContext(bank.slice(bank.indexOf('export function historicalScanNote'),bank.indexOf('const numberOf')).replace('export ','')+';historicalScanNote');
test('past bank and card transactions are allowed, future-date and duplicate checks remain',()=>{
 assert.doesNotMatch(bank,/date\.min\s*=.*opening_date|r\.date>=\(account\?\.opening_date/);
 assert.match(bank,/date.max=today\(\)/);
 assert.match(bank,/r\.date<=today\(\)/);
 assert.match(bank,/duplicate\(scanEntries/);
 assert.match(bank,/duplicateNow\(\)/);
 assert.doesNotMatch(expenses,/date\.min\s*=.*opening_date/);
 assert.match(expenses,/date\.value<opening/);
});
test('historical rows warn rather than block; each transfer side uses its own opening date',()=>{
 const a={name:'통장 A',opening_date:'2026-12-12'}, b={name:'통장 B',opening_date:'2026-12-01'};
 assert.match(historicalScanNote('2026-12-09',a),/등록 가능.*잔액에서 제외/);
 assert.equal(historicalScanNote('2026-12-12',a),'');
 assert.match(historicalScanNote('2026-12-09',a,b),/통장 A 잔액에서만 제외/);
 assert.match(historicalScanNote('2026-11-30',a,b),/현재 잔액에서 제외/);
 assert.equal(historicalScanNote('',a),'');
 assert.match(funds,/to_before_opening===true/);
});
test('fund snapshot uses each account opening date, while allocation and paid expense stay linked',()=>{
 const sql=fs.readFileSync('docs/restaurant-historical-funds.sql','utf8');
 assert.match(sql,/e\.date>=a\.opening_date and \(e\.account_id=a\.id or e\.to_account_id=a\.id\)/);
 assert.match(sql,/\(date>=acc\.opening_date\) is distinct from \(date>=dt\)/);
 assert.match(sql,/Unexpected function version/);
});
