/** Opened from the line on Home (not in the menu). Please check: the important actions on the platform in the last 7 days, who did them, and how to fix one that was not right */
import { PageHeader } from '../components/platform/PageHeader';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { RiskAlert } from '../components/platform/RiskAlert';

export default function PlatformChecksPage() {
  const navigate = useNavigate();
  return (
    <div className="space-y-5">
      <PageHeader back={{ to: '/platform/home', label: 'Home' }} title="Please check" text='Important actions on the platform in the last 7 days. Press "This was right", or "Fix it" to see what to do.' />
      <RiskAlert version={null} onFix={(what, id) => navigate(`/platform/companies?company=${id}&do=${what}`)} />
    </div>
  );
}
