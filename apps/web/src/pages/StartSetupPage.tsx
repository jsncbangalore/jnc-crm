/** Where leads come from, and what the CRM does with them. The part (?tab=) is chosen in the Settings menu. */
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageTitle } from '../components/settings/PageTitle';
import { LeadSource } from '../components/settings/DetailParts';
import FlowsTab from '../components/flows/FlowsTab';
import IndiaMartTab from '../components/flow-studio/IndiaMartTab';
import MetaWhatsAppTab from '../components/flow-studio/MetaWhatsAppTab';
import WebsiteLeadsTab from '../components/flow-studio/WebsiteLeadsTab';

export default function StartSetupPage() {
  const [params] = useSearchParams();
  switch (params.get('tab')) {
    case 'indiamart':
      return <div className="space-y-5"><PageTitle title="IndiaMART" text="Every new enquiry is added to your Leads by itself." /><LeadSource key="indiamart" source="indiamart" name="IndiaMART"><IndiaMartTab /></LeadSource></div>;
    case 'meta':
      return <div className="space-y-5"><PageTitle title="Facebook and WhatsApp" text="Messages and lead forms are added to your Leads by themselves." /><LeadSource key="meta" source="meta" name="Facebook and WhatsApp"><MetaWhatsAppTab /></LeadSource></div>;
    case 'website':
      return <div className="space-y-5"><PageTitle title="Website form" text="Enquiries from your website come straight into Leads." /><LeadSource key="website" source="website" name="your website" problems={false}><WebsiteLeadsTab /></LeadSource></div>;
    default:
      return <div className="space-y-5"><PageTitle title="Flows" text="What the CRM does by itself with each lead: emails, tasks and reminders." /><FlowsTab /></div>;
  }
}
