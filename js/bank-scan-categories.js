// Suggestions only: a file is never posted without the review and user save.
// Card/interest/fee entries are ordinary fund flows, not new sales or expenses.
export const bankScanTypes={
 sales:'매출처 수금',purchase:'매입처 지불',expense:'지출처 · 지출 등록',
 transfer:'계좌이체·카드 납부',cardReceipt:'카드매출 입금',interest:'이자 입금',fee:'수수료 출금',
 in:'기타 입금',out:'기타 출금'
};
export const bankScanCategories={sales:'매출처',purchase:'매입처',expense:'지출처'};
export function codesForKind(kind){
 return kind==='in'?['cardReceipt','sales','interest','transfer','in']:kind==='out'?['purchase','expense','fee','transfer','out']:[];
}
export const normalizedParty=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const compact=value=>normalizedParty(value).replace(/[·._-]/g,'');
const explicitIssuer=/^(?:(?:kb)?국민카드|kb카드|신한카드|삼성카드|현대카드|롯데카드|하나카드|비씨카드|bc카드|농협카드|nh카드|우리카드)(?:\d+)?$/i;
const settlementPG=/^(?:코페이|copay|이오스페이먼츠|미로스페이먼츠|kg이니시스|케이지이니시스|토스페이먼츠|나이스페이먼츠|한국정보통신|kicc|ksnet|케이에스넷|스마트로|다날|카카오페이|네이버페이|페이코)(?:\d+)?$/i;
const issuerReference=/^(?:kb(?:국민)?|국민|신한|삼성|현대|롯데|하나|bc|비씨|nh(?:농협)?|농협|우리)\d{3,}$/i;
export function classifyBankRow(row,parties=[]){
 const kind=row.kind,name=normalizedParty(row.name),label=compact(name),memo=compact(row.memo);
 if(!codesForKind(kind).length)return {code:'',reason:'입출금 정보 확인 필요'};
 if(kind==='in'){
  if(/결산이자|예금이자|이자입금/.test(label+memo))return {code:'interest',reason:'은행 적요에서 이자 입금 인식'};
  if(/가맹입금|가맹점대금|카드매출|카드정산|카드대금/.test(label+memo)||explicitIssuer.test(label)||settlementPG.test(label)||(/전자금융/.test(memo)&&issuerReference.test(label))){
   return {code:'cardReceipt',reason:'은행 적요·카드사/PG명으로 정산금 제안'};
  }
 }
 if(kind==='out'&&/^(?:주식회사|\(주\))?할라축산(?:발산점)?$/.test(name))return {code:'purchase',reason:'할라축산 매입처 지불 제안'};
 const allowed=kind==='in'?['sales']:['purchase','expense'];
 const exact=parties.filter(p=>p.name&&normalizedParty(p.name)===name&&allowed.includes(p.category));
 if(exact.length===1)return {code:exact[0].category,reason:'등록된 거래처와 이름 일치'};
 if(kind==='out'&&/수수료/.test(label+memo))return {code:'fee',reason:'은행 적요에서 수수료 출금 제안'};
 return {code:kind,reason:'용도 미확정 · 기타 '+(kind==='in'?'입금':'출금')+'으로 제안'};
}
export function summarizeBankRows(rows){
 const sum=kind=>rows.filter(row=>row.kind===kind).reduce((value,row)=>value+(Number(row.amount)>0?Number(row.amount):0),0);
 return {total:rows.length,in:rows.filter(r=>r.kind==='in').length,out:rows.filter(r=>r.kind==='out').length,
  review:rows.filter(r=>!r.saved&&(!r.ready||r.confirmCategory)).length,
  inAmount:sum('in'),outAmount:sum('out'),selected:rows.filter(r=>r.selected&&!r.saved).length};
}
