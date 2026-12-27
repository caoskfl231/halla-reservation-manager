// Bank receipt classification and unpaid balance previews; server revalidates all writes.
export const hallaSupplier='halla-butcher';
export const isHallaSupplier=name=>/^(?:주식회사)?할라(?:축산(?:발산점)?|정육점(?:발산점)?|정육)$/.test(String(name||'').normalize('NFKC').replace(/\s|\(주\)|㈜/g,''));
export function purchaseChoices(customers,records){
 const map=new Map([[hallaSupplier,{id:hallaSupplier,name:'할라축산',category:'purchase'}]]);
 for(const c of customers){
  if(!c.id||!c.name||c.archived||c.status==='inactive'||isHallaSupplier(c.name)||String(c.id)===hallaSupplier)continue;
  if(c.source==='restaurant-purchase-supplier'||/매입/.test(c.type||''))map.set(String(c.id),{id:String(c.id),name:c.name,category:'purchase'});
 }
 for(const r of records){
  if(r.category!=='purchase'||r.source!=='restaurant-manual-purchase'||!r.supplierId||!r.supplierName||isHallaSupplier(r.supplierName)||String(r.supplierId)===hallaSupplier)continue;
  if(!map.has(String(r.supplierId)))map.set(String(r.supplierId),{id:String(r.supplierId),name:r.supplierName,category:'purchase'});
 }
 return [...map.values()];
}
export function purchaseDue(state,records,supplier,date){
 if(!state||!supplier||!date)return 0;
 if(supplier===hallaSupplier){
  const later=records.filter(r=>r.source==='butcher-sales'&&r.date>date).reduce((sum,r)=>sum+Number(r.amount||0),0);
  return Math.max(0,Number(state.butcher_receivable||0)-later);
 }
 const paid=new Map();
 for(const a of state.allocations||[])paid.set(String(a.purchase_id),(paid.get(String(a.purchase_id))||0)+Number(a.amount||0));
 return records.filter(r=>r.source==='restaurant-manual-purchase'&&r.category==='purchase'&&String(r.supplierId)===supplier&&r.date<=date&&Number(r.id)>0)
  .reduce((sum,r)=>sum+Math.max(0,Number(r.amount||0)-Number(r.payment||0)-Number(r.paymentDiscount||0)-(paid.get(String(r.id))||0)),0);
}
export function purchasePayload(row,base){
 if(!row.partyId)throw Error('매입처를 선택해 주세요.');
 const butcher=row.partyId===hallaSupplier;
 if(butcher&&!row.butcherAccount)throw Error('정육점 입금 장부를 선택해 주세요.');
 const result={...base,kind:'purchase',purchaseMode:butcher?'butcher':'external',supplier_id:row.partyId,butcher_account:butcher?row.butcherAccount:null};
 if(row.purchaseRegistration==='new'){
  if(butcher)throw Error('할라축산 매입은 정육점에서 먼저 등록해 주세요.');
  const group=String(row.purchaseGroup||'').trim(),item=String(row.detailItem||'').trim();
  if(!group||group.length>60||item.length>120)throw Error('신규 매입 구분 및 세부 항목을 확인해 주세요.');
  result.newPurchase={group,item:item||'일괄 매입 (품목 미확인)'};
 }
 return result;
}
export function validatePurchaseBatch(rows,state,records){
 const spent=new Map();
 for(const r of rows.filter(r=>r.code==='purchase').sort((a,b)=>a.date.localeCompare(b.date))){
  if(r.purchaseRegistration==='new'){
   purchasePayload(r,{});
   // A new, already-paid purchase neither consumes nor increases old outstanding balances.
   continue;
  }
  const available=purchaseDue(state,records,r.partyId,r.date)-(spent.get(r.partyId)||0);
  if(!r.partyId||r.amount>available)throw Error(r.name+' · 선택된 지불 총액이 '+r.date+'까지의 미지급금을 초과합니다.');
  spent.set(r.partyId,(spent.get(r.partyId)||0)+r.amount);
 }
}

// Classification describes a payment; it never creates a new invoice or changes its allocation.
export const defaultPurchaseItems={
 '정육':['한우','한돈','수입육','닭고기','오리고기','정육','삼겹살','목살','등심','갈비','육회용 고기','사골'],
 '야채':['상추','깻잎','미나리','대파','양파','마늘','배추','버섯','고추','감자','오이','당근','콩나물','숙주'],
 '과일':['사과','배','레몬','귤','바나나','토마토','과일'],
 '수산물':['생선','오징어','새우','해산물','낙지','조개','멸치','다시마','미역'],
 '곡류·쌀':['쌀','잡곡','밀가루','전분','감자전분','부침가루'],
 '식자재':['계란','두부','김치','반찬','식자재','냉면육수','냉면사리','어묵','소시지','쯔란','촬료'],
 '가공·냉동식품':['어묵','부산어묵','만두','냉동식품','가공식품','소시지','햄','오리훈제','치즈'],
 '면·육수':['냉면','냉면사리','메밀냉면','냉면육수','사골육수','라면','당면','국수','우동'],
 '양념·소스':['고추장','된장','간장','설탕','식용유','양념','겨자분','물엿','황설탕','백설탕','참기름','식초','후추','와사비','미림','액젓','다시다','미원','쯔란','촬료','드레싱'],
 '조미료·소스':['겨자분','황설탕','백설탕','옛날물엿','맥아물엿','고추장','된장','진간장','국간장','참기름','사과식초','빙초산','후추','미림','미원','다시다','와사비','까나리액젓','카라멜','참깨드레싱'],
 '주류':['소주','맥주','막걸리','와인','청하','위스키','기타 주류'],
 '음료':['탄산음료','콜라','스프라이트','사이다','생수','주스','모카커피','옥수수차','커피 옥수수차','빙홍차','커피','기타 음료'],
 '포장·소모품':['포장용기','비닐봉투','일회용품','종이컵','휴지','세제'],
 '복합 매입':[],
 '기타':[]
};
const norm=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const tokens=v=>String(v??'').split(/\s+·\s+/).map(s=>s.trim()).filter(Boolean);
const distinct=values=>[...new Set(values.filter(Boolean))];
const one=values=>{const a=distinct(values);return a.length===1?a[0]:''};
const validPurchaseRecord=r=>r.category==='purchase';
const bankPayment=e=>!e.cancelled_at&&['supplier-payment','butcher-payment'].includes(e.linked_source);
const paymentGroup=e=>tokens(e.memo).find(v=>v.startsWith('매입 구분: '))?.slice(7).trim()||'';
const paymentItem=e=>tokens(e.memo).find(v=>v.startsWith('항목: '))?.slice(4).trim()||'';
export function purchaseGroupChoices(records=[],entries=[]){
 return distinct([...Object.keys(defaultPurchaseItems),
  ...records.filter(validPurchaseRecord).map(r=>r.itemGroup),
  ...entries.filter(bankPayment).map(paymentGroup)]).filter(g=>typeof g==='string'&&g.length<=60&&g!=='__direct_group__');
}
export function purchaseItemSuggestions(group,records=[],entries=[],supplierId=''){
 if(!group)return [];
 const matches=records.filter(r=>validPurchaseRecord(r)&&r.itemGroup===group&&(!supplierId||String(r.supplierId||'')===String(supplierId)||(supplierId===hallaSupplier&&r.source==='butcher-sales')));
 const paid=entries.filter(e=>bankPayment(e)&&paymentGroup(e)===group&&(!supplierId||String(e.supplier_id||'')===String(supplierId)));
 return distinct([...(Object.hasOwn(defaultPurchaseItems,group)?defaultPurchaseItems[group]:[]),...matches.map(r=>r.itemName),...paid.map(paymentItem)]).filter(v=>String(v).length<=120).sort((a,b)=>a.localeCompare(b,'ko'));
}
export function purchaseScanMetadata(row,{supplier,records=[],entries=[]}={}){
 const groups=purchaseGroupChoices(records,entries);
 const groupNames=new Map(groups.map(g=>[norm(g),g]));
 // Expense-style labels from an exported file can describe the same purchase items.
 for(const [alias,group] of [['주류비','주류'],['음료비','음료'],['식자재비','식자재'],['채소','야채'],['채소류','야채']])if(!groupNames.has(norm(alias)))groupNames.set(norm(alias),group);
 const lookup=v=>groupNames.get(norm(v));
 const name=norm(row.name);
 const source=[row.sourceCategory,row.sourceItem,...tokens(row.memo),row.name].filter(Boolean);
 // The bank sometimes concatenates the recognized payee and category
 // (e.g. "테스트상점음료"). Only strip the actual payee prefix.
 const evidence=distinct([...source,...source.map(v=>{const n=norm(v);return name&&n.startsWith(name)&&n!==name?n.slice(name.length):'';})]);
 const matchedGroups=distinct(evidence.map(lookup).filter(g=>g&&g!=='기타'&&g!=='복합 매입'));
 const sid=supplier?.id||'';
 const history=sid?records.filter(r=>validPurchaseRecord(r)&&(String(r.supplierId||'')===String(sid)||(sid===hallaSupplier&&r.source==='butcher-sales'))):[];
 const prior=sid?entries.filter(e=>bankPayment(e)&&String(e.supplier_id||'')===String(sid)):[];
 const candidateItems=[...Object.entries(defaultPurchaseItems).flatMap(([group,items])=>items.map(item=>({group,item}))),
  ...history.map(r=>({group:r.itemGroup,item:r.itemName})),...prior.map(e=>({group:paymentGroup(e),item:paymentItem(e)}))];
 const matched=candidateItems.filter(v=>v.group&&v.item&&evidence.some(e=>norm(e)===norm(v.item)));
 const explicit=lookup(row.sourceCategory);
 const fromText=distinct([...matchedGroups,...matched.map(v=>v.group)]);
 const historical=one([...history.map(r=>r.itemGroup),...prior.map(paymentGroup)]);
 const group=explicit||(fromText.length?one(fromText):historical);
 const item=String(row.sourceItem||'').trim().slice(0,120)||one(matched.filter(v=>!group||v.group===group).map(v=>v.item));
 return {group:group||'',item:item||''};
}
