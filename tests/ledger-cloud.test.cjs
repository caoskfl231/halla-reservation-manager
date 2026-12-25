const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/db-cloud.js','utf8');
const exportedNames = [...source.matchAll(/export const (\w+)/g)].map(m=>m[1]);
const snapshot = () => ({meta:{dbName:'hallapa_db',dbVersion:13,exportedAt:new Date().toISOString(),app:'hallapa'},stores:{transactions:[],items:[],customers:[]}});
const copy = x=>structuredClone(x);
let remote={snapshot:snapshot(),revision:1,role:'owner',updated_at:new Date().toISOString()}, loseResponse=false;
let nextId=1000000000000, nextVersion=1, recordVersions=new Map();
let fullExports=0, batchReservations=0;
function withVersions(){return copy({...remote,cursor:Math.max(0,...recordVersions.values()),row_versions:[...recordVersions].map(([token,version])=>{const [store,key]=JSON.parse(token);return {store,key,version};})});}
async function client(options = {}){
 let local;
 const elements = new Map();
 function el(){return {style:{},remove(){},after(){},prepend(){},querySelector(){return el();},innerHTML:'',textContent:'',addEventListener(){}};}
 const context=vm.createContext({console,Set,Map,Date,JSON,Promise,Error,Object,Array,String,Number,setInterval(){},document:{visibilityState:'visible',body:el(),createElement:el,getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id);}},window:{confirm(){return true;}},location:{reload(){}},indexedDB:{},structuredClone});
 const cacheFns=Object.fromEntries(exportedNames.map(name=>[name,async(...args)=>{
  if(name==='restoreHallapaDbSnapshot'){if(options.restoreGate)await options.restoreGate;if(options.restoreError)throw options.restoreError;local=copy(args[0]);return;}
  options.onCacheCall?.(name);
  if(options.readGate && name.startsWith('get'))await options.readGate;
  if(name==='exportHallapaDbSnapshot'){fullExports++;return copy(local);}
  if(name==='getTransactions')return copy(local.stores.transactions||[]);
  if(name==='getTransactionById')return copy(local.stores.transactions.find(row=>row.id===args[0])||null);
  if(name==='getItems')return copy(local.stores.items||[]);
  if(name==='getCustomers')return copy(local.stores.customers||[]);
  if(name==='addTransaction'){let row=copy(args[0]);row.id=row.id||local.stores.transactions.length+1;local.stores.transactions.push(row);return;}
  if(name==='saveTransactionBatch'){local.stores.transactions=local.stores.transactions.filter(x=>!(args[0].remove||[]).includes(x.id));local.stores.transactions.push(...copy(args[0].add||[]));local.stores.customers.push(...copy(args[0].customers||[]));local.stores.ledger_tx=(local.stores.ledger_tx||[]).filter(x=>!(args[0].removeLedger||[]).map(String).includes(String(x.id)));for(const row of args[0].ledger||[]){local.stores.ledger_tx=local.stores.ledger_tx.filter(x=>JSON.stringify(x.id)!==JSON.stringify(row.id));local.stores.ledger_tx.push(copy(row));}return;}
  if(name==='updateTransaction'){let row=copy(args[0]);local.stores.transactions=local.stores.transactions.map(x=>x.id===row.id?row:x);return;}
  if(name==='deleteTransaction'){local.stores.transactions=local.stores.transactions.filter(x=>x.id!==args[0]);return;}
  if(name==='getLedgerTxById')return copy((local.stores.ledger_tx||[]).find(row=>row.id===args[0])||null);
  if(name==='getAllLedgerTx')return copy(local.stores.ledger_tx||[]);
  if(name==='putLedgerTx'){local.stores.ledger_tx=(local.stores.ledger_tx||[]).filter(row=>row.id!==args[0].id);local.stores.ledger_tx.push(copy(args[0]));return;}
  if(name==='deleteLedgerTxById'){local.stores.ledger_tx=(local.stores.ledger_tx||[]).filter(row=>String(row.id)!==String(args[0]));return;}
  const master={updateItem:['items','id'],addItemMaster:['items','id'],deleteItem:['items','id'],updateCustomer:['customers','id'],addCustomer:['customers','id'],deleteCustomer:['customers','id'],updateCashflowType:['cashflow_types','code'],addCashflowType:['cashflow_types','code'],deleteCashflowType:['cashflow_types','code']};
  const getters={getCashflowTypes:'cashflow_types'};
  if(getters[name])return copy(local.stores[getters[name]]||[]);
  if(master[name]){const[store,key]=master[name];const value=args[0];local.stores[store]=(local.stores[store]||[]).filter(x=>JSON.stringify(x[key])!==JSON.stringify(name.startsWith('delete')?value:value[key]));if(!name.startsWith('delete'))local.stores[store].push(copy(value));return;}
  if(name.startsWith('get'))return [];
 }]));
 cacheFns.closeCloudCache=()=>{};
 cacheFns.confirmCloudCache=(state,user)=>options.onConfirm?.(copy(state),user);
 const sessionFns={sessionIdentity:()=>'owner',sessionRejected:()=>false,requireLedgerSession:async()=>withVersions(),friendlyError:e=>e.message,signOut:async()=>{},rpc:async(name,body)=>{
  if(name==='halla_ledger_read')return withVersions();
  if(name==='halla_ledger_reserve_transaction_id')return nextId++;
  if(name==='halla_ledger_reserve_transaction_ids'){batchReservations++;return Array.from({length:body.p_count},()=>nextId++);}
  const previousRevision=remote.revision;
  if(name==='halla_ledger_patch_compact'){
   for(const change of body.p_changes){const token=JSON.stringify([change.store,change.key]);if((recordVersions.get(token)||0)!==change.expected_version)throw Error('LEDGER_RECORD_CONFLICT');}
   for(const change of body.p_changes){
    const keyField=['customer_types','customer_groups','item_groups','cashflow_items','cashflow_types','cashflow_groups'].includes(change.store)?'code':'id';
    const rows=remote.snapshot.stores[change.store]||[];
    const filtered=rows.filter(row=>JSON.stringify(row[keyField])!==JSON.stringify(change.key));
    if(change.data!==null)filtered.push(copy(change.data));
    remote.snapshot.stores[change.store]=filtered;
    recordVersions.set(JSON.stringify([change.store,change.key]),nextVersion++);
   }
   remote.revision++;
  }else{
   if(body.p_revision!==remote.revision)throw Error('LEDGER_CONFLICT');
   remote={...remote,snapshot:copy(body.p_snapshot),revision:remote.revision+1};
   recordVersions.clear();
   for(const [store,rows] of Object.entries(remote.snapshot.stores)){const keyField=['customer_types','customer_groups','item_groups','cashflow_items','cashflow_types','cashflow_groups'].includes(store)?'code':'id';for(const row of rows)recordVersions.set(JSON.stringify([store,row[keyField]]),nextVersion++);}
  }
  if(loseResponse){loseResponse=false;throw Error('network response lost');}
  if(name==='halla_ledger_patch_compact')return {revision:remote.revision,role:remote.role,updated_at:remote.updated_at,row_versions:withVersions().row_versions.filter(row=>body.p_changes.some(c=>c.store===row.store && c.key===row.key)),previous_revision:previousRevision};
  return withVersions();
 }};
 function moduleOf(values){return new vm.SyntheticModule(Object.keys(values),function(){for(const [key,value]of Object.entries(values))this.setExport(key,value);},{context});}
 const modules={'./business-context.js':moduleOf({business:'butcher',businessName:'테스트',installBusinessSwitch(){}}),'./ledger-backups.js':moduleOf({installBackupPanel(){}}),'./db-cloud-cache.js':moduleOf(cacheFns),'./cloud-session.js':moduleOf(sessionFns),'./common/app-events.js':moduleOf({emitAppEvent(){}}), './cloud-records.js':new vm.SourceTextModule(fs.readFileSync('js/cloud-records.js','utf8'),{context})};
 modules['./cloud-import.js']=moduleOf({uploadSnapshot:async(snap,revision,action,rpc)=>rpc('halla_ledger_save',{p_snapshot:snap,p_revision:revision,p_action:action})});
 modules['./ledger-read-cache.js']=moduleOf({loadSyncedLedger:async()=>withVersions(),clearReadCache:async()=>{},saveConfirmedLedger:async(state,user)=>{options.onPersist?.(copy(state),user);return options.persistSuccess!==false;}});
 const m=new vm.SourceTextModule(source,{context});await m.link(name=>modules[name.split('?')[0]]);await m.evaluate();return m.namespace;
}
(async()=>{
 // Successful saves carry a complete baseline into the next page.
 const persisted=[],confirmed=[];
 const fast=await client({onPersist:s=>persisted.push(s),onConfirm:s=>confirmed.push(s)});
 await fast.addTransaction({amount:10});
 await fast.addTransaction({amount:20});
 assert.equal(persisted.length,2);assert.equal(confirmed.length,2);
 assert.equal(persisted[1].snapshot.stores.transactions.length,2);
 assert.equal(persisted[1].row_versions.length,2,'compact response retains untouched versions');
 assert.equal(persisted[1].cursor,Math.max(...persisted[1].row_versions.map(r=>r.version)));
 const stale=await client({onPersist:s=>persisted.push(s),onConfirm:s=>confirmed.push(s)});
 await fast.addTransaction({amount:30});const count=persisted.length;
 await stale.addTransaction({amount:40});assert.equal(persisted.length,count,'unseen remote change cannot advance download cache');
 assert.equal(confirmed.length,count);
 const noDisk=await client({persistSuccess:false,onConfirm:s=>confirmed.push(s)});
 await noDisk.addTransaction({amount:50});assert.equal(confirmed.length,count,'disk failure leaves dirty marker for next-page recovery');
 const lost=await client({onPersist:s=>persisted.push(s)});loseResponse=true;
 await assert.rejects(lost.addTransaction({amount:60}),/lost/);assert.equal(persisted.length,count);
 remote={snapshot:snapshot(),revision:1,role:'owner',updated_at:new Date().toISOString()};recordVersions.clear();
 const a=await client(),b=await client();
 await a.addTransaction({date:'2026-10-10',totalAmount:1000});
 await b.addTransaction({date:'2026-10-10',totalAmount:2000});
 assert.equal(remote.snapshot.stores.transactions.length,2,'distinct concurrent inserts both save');
 assert.equal(new Set(remote.snapshot.stores.transactions.map(row=>row.id)).size,2,'IDs unique on shared login');
 const batchClient=await client(),oldRevision=remote.revision;
 await batchClient.saveTransactionBatch({add:[{amount:307580},{amount:127325},{amount:42960},{amount:46920}]});
 assert.equal(remote.revision,oldRevision+1,'four rows commit once');
 assert.equal(remote.snapshot.stores.transactions.slice(-4).reduce((n,r)=>n+r.amount,0),524785,'four amounts all retained');
 assert.equal(batchReservations,1,'one ID reservation request for all invoice rows');
 assert.equal(fullExports,0,'transaction save never exports or diffs the full ledger');
 const batchIds=remote.snapshot.stores.transactions.slice(-4).map(r=>r.id);
 await batchClient.saveTransactionBatch({remove:batchIds});
 assert.equal(remote.snapshot.stores.transactions.length,2,'batch cleanup atomic');
 let c=await client(),d=await client();
 const [first,second]=copy(remote.snapshot.stores.transactions);
 await c.updateTransaction({...first,totalAmount:1500});
 await d.updateTransaction({...second,totalAmount:2500});
 assert.equal(remote.snapshot.stores.transactions.find(row=>row.id===first.id).totalAmount,1500);
 assert.equal(remote.snapshot.stores.transactions.find(row=>row.id===second.id).totalAmount,2500,'unrelated edit merges');
 // d must retain the first row baseline even after saving its unrelated second row.
 await assert.rejects(d.updateTransaction({...first,totalAmount:9999}),/LEDGER_RECORD_CONFLICT/);
 assert.equal(remote.snapshot.stores.transactions.find(row=>row.id===first.id).totalAmount,1500,'stale same-row edit cannot overwrite');
 assert.equal((await d.getTransactions()).find(row=>row.id===first.id).totalAmount,1000,'conflict rolls local data back');
 // A record conflict does not block a different record.
 await d.updateTransaction({...second,totalAmount:2600});
 c=await client();d=await client();
 await c.deleteTransaction(first.id);
 await assert.rejects(d.updateTransaction({...first,totalAmount:9000}),/LEDGER_RECORD_CONFLICT/);
 assert(!remote.snapshot.stores.transactions.some(row=>row.id===first.id),'tombstone prevents resurrection');
 const e=await client();loseResponse=true;
 await assert.rejects(e.addTransaction({totalAmount:3000}),/network/);
 assert.equal(remote.snapshot.stores.transactions.length,2,'response lost after committed insert');
 await assert.rejects(e.addTransaction({totalAmount:3000}),/최신/);
 assert.equal(remote.snapshot.stores.transactions.length,2,'no automatic duplicate retry');
 assert.equal(fullExports,0,'insert/edit/delete and conflicts all avoid full exports');
 const g=await client(),countBeforeBatch=remote.snapshot.stores.transactions.length;
 loseResponse=true;
 await assert.rejects(g.saveTransactionBatch({add:[{amount:1},{amount:2},{amount:3},{amount:4}]}),/network/);
 assert.equal(remote.snapshot.stores.transactions.length,countBeforeBatch+4,'lost batch response still leaves all four or none');
 await assert.rejects(g.saveTransactionBatch({add:[{amount:1}]}),/최신/);
 assert.equal(remote.snapshot.stores.transactions.length,countBeforeBatch+4,'uncertain batch cannot be replayed');
 const ledgerClient=await client();
 await ledgerClient.putLedgerTx({id:'ledger-test',amount:100});
 await ledgerClient.putLedgerTx({id:7,amount:200});
 await ledgerClient.putLedgerTx({id:'7',amount:300});
 assert.equal(fullExports,0,'ledger save does not export 17000 unrelated rows');
 const staleLedger=await client();
 await ledgerClient.putLedgerTx({id:'ledger-test',amount:150});
 await assert.rejects(staleLedger.putLedgerTx({id:'ledger-test',amount:999}),/LEDGER_RECORD_CONFLICT/);
 assert.equal((await staleLedger.getLedgerTxById('ledger-test')).amount,100,'ledger conflict restores its prior baseline');
 await ledgerClient.deleteLedgerTxById('7');
 assert(!remote.snapshot.stores.ledger_tx.some(row=>String(row.id)==='7'),'numeric and string ledger keys both deleted');
 const transactionId=remote.snapshot.stores.transactions[0].id;
 const revisionBeforeMixed=remote.revision;
 await ledgerClient.saveTransactionBatch({remove:[transactionId],removeLedger:['ledger-test']});
 assert.equal(remote.revision,revisionBeforeMixed+1,'both stores deleted in one server commit');
 assert(!remote.snapshot.stores.transactions.some(row=>row.id===transactionId));
 assert(!remote.snapshot.stores.ledger_tx.some(row=>row.id==='ledger-test'));
 await assert.rejects(staleLedger.putLedgerTx({id:'ledger-test',amount:555}),/LEDGER_RECORD_CONFLICT/,'ledger tombstone blocks resurrection');
 assert.equal(fullExports,0,'ledger saves and grouped deletes never scan the full snapshot');
 // Master saves skip unrelated history and retain record-version conflict protection.
 const masterA=await client(),masterB=await client();
 const exportsBefore=fullExports;
 await masterA.addItemMaster({id:'item-fast',price:100});
 assert.equal(fullExports,exportsBefore);
 assert.equal(remote.snapshot.stores.items.find(x=>x.id==='item-fast').price,100);
 await assert.rejects(masterB.updateItem({id:'item-fast',price:999}),/LEDGER_RECORD_CONFLICT/);
 const masterC=await client(), masterD=await client();
 await masterC.updateItem({id:'item-fast',price:150});
 await assert.rejects(masterD.updateItem({id:'item-fast',price:200}),/LEDGER_RECORD_CONFLICT/);
 await masterC.addCustomer({id:'cust-fast',name:'customer'});
 await masterC.addCashflowType({code:'A99',name:'new type'});
 assert.equal(remote.snapshot.stores.cashflow_types.find(x=>x.code==='A99').name,'new type');
 assert.equal(fullExports,exportsBefore,'masters never export all history');
 // Read reuse must not share mutable row objects or outlive a write.
 let actualReads=0;const memo=await client({onCacheCall:name=>{if(name==='getItems')actualReads++;}});
 const read1=await memo.getItems();read1[0].price=9999;
 const read2=await memo.getItems();assert.equal(read2[0].price,150);assert.equal(actualReads,1);
 await memo.updateItem({id:'item-fast',price:160});
 assert.equal((await memo.getItems())[0].price,160);assert.equal(actualReads,3,'target-store write read plus invalidated reader');
 const mix=await client(),beforeMixedSave=remote.revision;
 await mix.saveTransactionBatch({ledger:[{id:'atomic-out',amount:10},{id:'atomic-in',amount:10}],add:[{amount:10,ledgerTxId:'atomic-out'}]});
 assert.equal(remote.revision,beforeMixedSave+1);
 assert(remote.snapshot.stores.ledger_tx.some(x=>x.id==='atomic-in'));
 assert(remote.snapshot.stores.transactions.some(x=>x.ledgerTxId==='atomic-out'));
 const staleMix=await client();await mix.putLedgerTx({id:'atomic-out',amount:20});
 const beforeConflict=remote.snapshot.stores.transactions.length;
 await assert.rejects(staleMix.saveTransactionBatch({ledger:[{id:'atomic-out',amount:999},{id:'conflict-pair',amount:999}],add:[{amount:999}]}),/LEDGER_RECORD_CONFLICT/);
 assert.equal(remote.snapshot.stores.transactions.length,beforeConflict);
 assert(!remote.snapshot.stores.ledger_tx.some(x=>x.id==='conflict-pair'),'mixed conflict leaves no partial records');
 assert.equal(fullExports,exportsBefore);
 const newMaster=await client(),staleMaster=await client(),customer={id:'evidence-supplier',name:'가상유통',type:'매입처'};
 const beforeSupplier=remote.revision;
 await newMaster.saveTransactionBatch({customers:[customer],add:[{supplierId:customer.id,supplierName:customer.name,amount:71100}]});
 assert.equal(remote.revision,beforeSupplier+1);
 assert(remote.snapshot.stores.customers.some(x=>x.id===customer.id));
 assert(remote.snapshot.stores.transactions.some(x=>x.supplierId===customer.id));
 const beforeSupplierConflict=remote.snapshot.stores.transactions.length;
 await assert.rejects(staleMaster.saveTransactionBatch({customers:[customer],add:[{supplierId:customer.id,amount:1}]}),/LEDGER_RECORD_CONFLICT/);
 assert.equal(remote.snapshot.stores.transactions.length,beforeSupplierConflict);
 assert.equal(remote.snapshot.stores.customers.filter(x=>x.id===customer.id).length,1);
 remote={snapshot:snapshot(),revision:0,role:'owner',updated_at:new Date().toISOString()};recordVersions.clear();
 const f=await client();await assert.rejects(f.addTransaction({totalAmount:1}),/먼저/);
 const bad=snapshot();bad.stores.transactions=[{id:1},{id:1}];
 await assert.rejects(f.restoreHallapaDbSnapshot(bad),/중복/);assert.equal(remote.revision,0);
 const valid=snapshot();valid.stores.transactions=[{id:7,totalAmount:1234}];valid.stores.sales_quotes=[{id:'quote-test',name:'keep'}];
 await f.restoreHallapaDbSnapshot(valid);assert.equal(remote.revision,1);assert.equal(remote.snapshot.stores.transactions[0].id,7);
 await f.addTransaction({totalAmount:200});
 assert.equal(remote.snapshot.stores.sales_quotes[0].id,'quote-test','sales quotes survive import and later trade saves');
 // Module evaluation is not blocked by initial restoration; reads and writes still are.
 let releaseRestore;
 const restoreGate=new Promise(resolve=>{releaseRestore=resolve;});
 const calls=[];
 const deferred=await client({restoreGate,onCacheCall:name=>calls.push(name)});
 const initialRead=deferred.getTransactions(),initialWrite=deferred.addTransaction({amount:321});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,0,'no cache read or write before restore completes');
 releaseRestore();await Promise.all([initialRead,initialWrite]);
 const failed=await client({restoreError:Error('disk restore failed')});
 await assert.rejects(failed.getTransactions(),/disk restore failed/);
 await assert.rejects(failed.addTransaction({amount:1}),/disk restore failed/);
 // Parallel reads both start, but a subsequent write waits for both.
 let releaseReads;
 const readGate=new Promise(resolve=>{releaseReads=resolve;});
 const readCalls=[];
 const concurrent=await client({readGate,onCacheCall:name=>readCalls.push(name)});
 const readA=concurrent.getTransactions(),readB=concurrent.getItems();
 const write=concurrent.addTransaction({amount:456});
 await new Promise(resolve=>setImmediate(resolve));
 assert(readCalls.includes('getTransactions') && readCalls.includes('getItems'),'independent reads run concurrently');
 assert(!readCalls.includes('addTransaction'),'write waits for active reads');
 releaseReads();await Promise.all([readA,readB,write]);
 assert(readCalls.includes('addTransaction'));
 console.log('PASS: distinct-device inserts/edits, unique IDs, same-row conflicts, stale baseline after unrelated save, tombstones, lost-response retry prevention, initial import');
})().catch(error=>{console.error(error);process.exitCode=1;});

