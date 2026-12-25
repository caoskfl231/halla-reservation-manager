-- Only new receipt-import metadata is indexed; no existing user transactions are rewritten.
-- Each receipt line is unique within its document, including simultaneous saves on another device.
create unique index if not exists restaurant_receipt_document_line_unique
on halla_restaurant_private.records ((row_data->>'receiptDocumentKey'),(row_data->>'receiptLine'))
where store_name='transactions' and row_data->>'source'='restaurant-manual-purchase'
  and row_data ? 'receiptDocumentKey' and row_data ? 'receiptLine';
