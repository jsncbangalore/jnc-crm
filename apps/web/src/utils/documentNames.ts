export const DOC_NAME: Record<string, string> = {
  tax_invoice: 'Tax invoice', sez_invoice: 'SEZ invoice', proforma_invoice: 'Proforma', delivery_challan: 'Delivery challan', credit_note: 'Credit note', debit_note: 'Debit note', purchase_order: 'Purchase order', bill_of_supply: 'Bill of supply',
};
/** Documents the Convert page can do something with */
export const canConvert = (docType?: string) => !['credit_note', 'debit_note'].includes(docType || 'tax_invoice');

const SALE = ['Original for Recipient', 'Duplicate for Transporter', 'Triplicate for Supplier', 'Office Copy'];
/** The copies that can be printed of each document, the usual one first */
export const COPY_LABELS: Record<string, string[]> = {
  tax_invoice: SALE, sez_invoice: SALE, bill_of_supply: SALE, debit_note: ['Original for Recipient', 'Office Copy'],
  delivery_challan: ['Original for Consignee', 'Duplicate for Transporter', 'Triplicate for Consignor', 'Office Copy'],
  credit_note: ['Original for Recipient', 'Duplicate for Supplier', 'Office Copy'], proforma_invoice: ['Customer Copy', 'Office Copy'], purchase_order: ['Original for Supplier', 'Office Copy'],
};
