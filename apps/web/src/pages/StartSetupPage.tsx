/** Where leads come from, and what the CRM does with them. The tabs (?tab=) are drawn by SettingsLayout. */
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { LeadAnalytics } from '../components/settings/LeadAnalytics';
import FlowsTab from '../components/flows/FlowsTab';
import IndiaMartTab from '../components/flow-studio/IndiaMartTab';
import MetaWhatsAppTab from '../components/flow-studio/MetaWhatsAppTab';
import WhatsAppTab from '../components/flow-studio/WhatsAppTab';
import WebsiteLeadsTab from '../components/flow-studio/WebsiteLeadsTab';

const TABS: Record<string, React.ComponentType> = { analytics: LeadAnalytics, indiamart: IndiaMartTab, meta: MetaWhatsAppTab, whatsapp: WhatsAppTab, website: WebsiteLeadsTab };

export default function StartSetupPage() {
  const [params] = useSearchParams();
  const Tab = (Object.prototype.hasOwnProperty.call(TABS, params.get('tab') || '') && TABS[params.get('tab')!]) || FlowsTab;
  return <Tab />;
}
