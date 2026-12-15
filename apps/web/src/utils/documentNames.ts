export const DOC_NAME: Record<string, string> = {
  tax_invoice: 'Tax invoice', sez_invoice: 'SEZ invoice', proforma_invoice: 'Proforma', delivery_challan: 'Delivery challan', credit_note: 'Credit note', debit_note: 'Debit note', purchase_order: 'Purchase order', bill_of_supply: 'Bill of supply',
};
/** Documents the Convert page can do something with */
export const canConvert = (docType?: string) => !['credit_note', 'debit_note'].includes(docType || 'tax_invoice');
