const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'js/restaurant-period.js'),'utf8');
const modulePromise=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

test('quick monthly ranges cross the year boundary and stop at today',async()=>{
 const {monthShortcutRange,periodRange}=await modulePromise;
 const now='2027-01-01';
 assert.deepEqual(monthShortcutRange(-1,now),['2026-12-01','2026-12-31']);
 assert.deepEqual(monthShortcutRange(0,now),['2027-01-01','2027-01-01']);
 assert.deepEqual(periodRange('month','2026-12-01',1,now),monthShortcutRange(0,now));
 assert.deepEqual(periodRange('month','2027-01-01',-1,now),monthShortcutRange(-1,now));
});
test('quick ranges handle leap years, month ends, and mid-month',async()=>{
 const {monthShortcutRange}=await modulePromise;
 assert.deepEqual(monthShortcutRange(-1,'2028-03-15'),['2028-02-01','2028-02-29']);
 assert.deepEqual(monthShortcutRange(-1,'2027-03-01'),['2027-02-01','2027-02-28']);
 assert.deepEqual(monthShortcutRange(0,'2028-03-15'),['2028-03-01','2028-03-15']);
 assert.deepEqual(monthShortcutRange(-1,'2027-05-31'),['2027-04-01','2027-04-30']);
 assert.deepEqual(monthShortcutRange(0,'2027-05-31'),['2027-05-01','2027-05-31']);
});

test('both shortcuts appear before all-period and submit as monthly ranges',()=>{
 assert.match(source,/data-month-shortcut="-1">지난달<\/button><button type="button" data-month-shortcut="0">이번달<\/button><button type="button" data-all>전체보기/);
 assert.match(source,/for\(const button of monthShortcuts\)button\.onclick=\(\)=>apply\(monthShortcutRange\(Number\(button\.dataset\.monthShortcut\)\),'month'\)/);
 assert.match(source,/function apply\(pair,nextMode\)\{\s*mode=nextMode;\[from\.value,to\.value\]=pair;\s*if\(dialog\.open\)dialog\.close\(\);\s*form\.requestSubmit\(\);sync\(\);/);
 assert.match(source,/mode==='month'&&from\.value===first&&to\.value===last/);
});
test('all common-shell pages load the new period module version',()=>{
 const shell=fs.readFileSync(path.join(root,'js/restaurant-shell.js'),'utf8');
 assert.match(shell,/restaurant-period\.js\?v=period-icons-02-month-shortcuts-01/);
 const pages=fs.readdirSync(root).filter(name=>/^restaurant-.*\.html$/.test(name));
 assert.equal(pages.length,9);
 for(const name of pages)assert.match(fs.readFileSync(path.join(root,name),'utf8'),/restaurant-shell\.js\?v=settlement-01-month-shortcuts-01/,name);
});
