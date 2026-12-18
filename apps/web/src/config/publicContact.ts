/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

export const PUBLIC_CONTACT = {
  salesEmail: 'sales@jnc-crm.todo',
  supportEmail: 'support@jnc-crm.todo',
  privacyEmail: 'privacy@jnc-crm.todo',
  legalEmail: 'legal@jnc-crm.todo',
  phone: '+91 80 4000 0000',
  /** WhatsApp number of the CRM team, with the country code (empty: not shown) */
  whatsapp: '',
  address: 'No. 12, Tech Park Boulevard, Electronic City, Bengaluru, Karnataka 560100',
  hours: 'Monday through Friday, 9:00 AM – 6:00 PM IST',
  turnaround: 'Standard ticket response turnaround: < 4 business hours',
};

/** The values above that are still placeholders are not shown to customers (Settings > Help) */
const PLACEHOLDER_PHONE = '+91 80 4000 0000';
export const realContact = {
  email: PUBLIC_CONTACT.supportEmail.endsWith('.todo') ? '' : PUBLIC_CONTACT.supportEmail,
  phone: PUBLIC_CONTACT.phone === PLACEHOLDER_PHONE ? '' : PUBLIC_CONTACT.phone,
  whatsapp: PUBLIC_CONTACT.whatsapp,
};
