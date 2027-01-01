// This worker parses the file in memory. No bank data is sent to a server.
importScripts('./vendor/xlsx.full.min.js','./bank-spreadsheet-parser.js?v=bank-time-duplicate-01-paste-01');
self.onmessage=async event=>{
 try{
  if(typeof event.data?.pastedText==='string'){self.postMessage({result:HallaBankSpreadsheet.readPastedBankTable(XLSX,event.data.pastedText)});return}
  const file=event.data;
  if(!file||file.size>HallaBankSpreadsheet.MAX_FILE_BYTES)throw Error('엑셀 파일은 최대 15MB까지 선택할 수 있습니다.');
  const result=HallaBankSpreadsheet.readBankSpreadsheet(XLSX,await file.arrayBuffer(),file.name);
  self.postMessage({result});
 }catch(error){self.postMessage({error:error.message||'엑셀 파일을 인식하지 못했습니다.'})}
};
