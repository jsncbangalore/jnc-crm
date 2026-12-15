import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useBranding } from '../contexts/BrandingContext';
import { useAuth } from '../contexts/AuthContext';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertCircle, RefreshCw, ArrowLeft, AlertTriangle, CheckCircle2
} from 'lucide-react';
import { brandingApi, resolveFileUrl } from '../services/api';
import { FormFeedback } from '../components/common/FormFeedback';
import { normalizeHttpsUrl, isValidHttpsUrl } from '@crm/shared-validation';
import { validatePan, validateGstin, checkGstinMatchesState } from '../utils/taxValidation';
import {
  compressLogoImage,
  compressSignatoryImage,
  dataUrlToFile,
} from '../utils/imageCompression';

import CompanyIdentitySection from '../components/settings/branding/CompanyIdentitySection';
import DocumentLogoSection from '../components/settings/branding/DocumentLogoSection';
import StampSignatorySection from '../components/settings/branding/StampSignatorySection';
import TaxProfileSection from '../components/settings/branding/TaxProfileSection';
import InvoiceSequencesSection from '../components/settings/branding/InvoiceSequencesSection';
import CompanyBankAccountsSection from '../components/settings/CompanyBankAccountsSection';
import { BusinessTypeSection } from '../components/settings/BusinessTypeSection';
import { InventoryModeSection } from '../components/settings/InventoryModeSection';
import { PageTitle } from '../components/settings/PageTitle';
import { useUnsaved } from '../hooks/useUnsaved';

/** One form for the whole company, shown as short pages (?tab=). What is typed on one page stays while you look at another. */
type Part = 'details' | 'logo' | 'numbers' | 'banks' | 'pages';
const PARTS: Record<Part, [title: string, text: string]> = {
  details: ['Company details', 'Your name, address, GSTIN and PAN, as printed on invoices and quotations.'],
  logo: ['Logo and stamp', 'What customers see at the top and the bottom of your documents.'],
  numbers: ['Invoice numbers', 'How your invoice numbers start, and how advances are used.'],
  banks: ['Bank accounts', 'Where customers pay you. The account is printed on your invoices.'],
  pages: ['Pages to show', 'Choose what your company does, and hide the pages you do not need.'],
};
const PART_OF: Record<string, Part> = { logo: 'logo', stamp: 'logo', signatoryName: 'logo', signatoryDesignation: 'logo', invoicePrefix: 'numbers', lutBondNo: 'numbers', lutValidity: 'numbers' };

const FIELD_LABELS: Record<string, string> = {
  companyName: 'Company Name',
  companyPhone: 'Phone',
  logo: 'Document Logo',
  stamp: 'Official Stamp',
  address: 'Address',
  city: 'City',
  state: 'State',
  pincode: 'Pincode',
  email: 'Billing Email',
  website: 'Website',
  gstin: 'GSTIN',
  pan: 'PAN',
  invoicePrefix: 'Invoice Prefix',
  signatoryName: 'Signatory Name',
  signatoryDesignation: 'Signatory Designation',
};

export default function BrandingSettingsPage() {
  const { branding, updateBranding } = useBranding();
  const { user } = useAuth();
  const { canCreateEdit } = useAllowedPages();
  const navigate = useNavigate();

  const isAdmin = canCreateEdit('branding');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'details';
  const part: Part = tab in PARTS ? (tab as Part) : 'details';
  const show = (p: Part) => (part === p ? 'space-y-6' : 'hidden');

  // Form State
  const [companyName, setCompanyName] = useState(branding.companyDisplayName || '');
  const [companyPhone, setCompanyPhone] = useState(branding.companyPhone || '');

  // Document Logo
  const [logoPreview, setLogoPreview] = useState<string | null>(branding.companyLogoUrl || null);
  const [initialLogo, setInitialLogo] = useState<string | null>(branding.companyLogoUrl || null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoResizeInfo, setLogoResizeInfo] = useState<string | null>(null);

  // Company Stamp
  const [stampPreview, setStampPreview] = useState<string | null>(null);
  const [initialStamp, setInitialStamp] = useState<string | null>(null);
  const [uploadingStamp, setUploadingStamp] = useState(false);

  // Invoicing & Tax Profile Fields
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [website, setWebsite] = useState('');
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [lutBondNo, setLutBondNo] = useState('');
  const [lutValidity, setLutValidity] = useState('');
  const [autoAllocateAdvance, setAutoAllocateAdvance] = useState(true);

  // Signatory
  const [signatoryName, setSignatoryName] = useState('');
  const [signatoryDesignation, setSignatoryDesignation] = useState('');

  // Status & Error States
  const [saving, setSaving] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Confirmation modal state for intentionally cleared fields
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [clearedFieldNames, setClearedFieldNames] = useState<string[]>([]);

  // Snapshot of initially loaded profile to prevent silent data loss and identify cleared fields
  const initialProfileRef = useRef<Record<string, string>>({});

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Input Refs for scrolling & focusing first invalid field
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stampFileInputRef = useRef<HTMLInputElement>(null);
  const companyNameInputRef = useRef<HTMLInputElement>(null);
  const companyPhoneInputRef = useRef<HTMLInputElement>(null);
  const addressInputRef = useRef<HTMLInputElement>(null);
  const cityInputRef = useRef<HTMLInputElement>(null);
  const stateInputRef = useRef<HTMLInputElement>(null);
  const pincodeInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const websiteInputRef = useRef<HTMLInputElement>(null);
  const gstinInputRef = useRef<HTMLInputElement>(null);
  const panInputRef = useRef<HTMLInputElement>(null);
  const invoicePrefixInputRef = useRef<HTMLInputElement>(null);
  const signatoryNameInputRef = useRef<HTMLInputElement>(null);
  const signatoryDesignationInputRef = useRef<HTMLInputElement>(null);

  const inputRefs: Record<string, React.RefObject<HTMLInputElement | null>> = {
    companyName: companyNameInputRef,
    companyPhone: companyPhoneInputRef,
    address: addressInputRef,
    city: cityInputRef,
    state: stateInputRef,
    pincode: pincodeInputRef,
    email: emailInputRef,
    website: websiteInputRef,
    gstin: gstinInputRef,
    pan: panInputRef,
    invoicePrefix: invoicePrefixInputRef,
    signatoryName: signatoryNameInputRef,
    signatoryDesignation: signatoryDesignationInputRef,
  };

  const focusFirstErrorField = (errs: Record<string, string>) => {
    const fieldOrder = [
      'companyName',
      'companyPhone',
      'logo',
      'stamp',
      'address',
      'city',
      'state',
      'pincode',
      'email',
      'website',
      'gstin',
      'pan',
      'invoicePrefix',
      'signatoryName',
      'signatoryDesignation',
    ];
    const first = fieldOrder.find((f) => errs[f]);
    if (!first) return;
    const on = PART_OF[first] || 'details';
    if (on !== part) setParams(on === 'details' ? {} : { tab: on }, { replace: true });
    setTimeout(() => {
      inputRefs[first]?.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      inputRefs[first]?.current?.focus();
    }, 50);
  };

  // Helper for dynamic input error classes
  const getInputClass = (fieldName: string, extraClasses = '') => {
    const hasError = Boolean(fieldErrors[fieldName]);
    return `input text-xs ${
      hasError
        ? 'border-rose-500 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 text-rose-900 dark:text-rose-100 bg-rose-50/20 dark:bg-rose-950/20'
        : ''
    } ${extraClasses}`.trim();
  };

  // Helper for dynamic error banner text
  const getDynamicErrorBanner = (errs: Record<string, string>, fallback?: string) => {
    const keys = Object.keys(errs).filter((k) => Boolean(errs[k]));
    if (keys.length > 0) {
      const names = keys.map((k) => FIELD_LABELS[k] || k).join(', ');
      return `Fix: ${names}`;
    }
    return fallback || 'Failed to update company settings.';
  };

  // Check dirty state to warn before leaving
  const now: Record<string, string> = {
    companyName, companyPhone, email, address, city, state, pincode, website, gstin, pan, invoicePrefix, signatoryName, signatoryDesignation, lutBondNo, lutValidity,
    autoAllocateAdvance: String(autoAllocateAdvance),
  };
  const changed = (k: string) => now[k].trim() !== (initialProfileRef.current[k] ?? '');
  const isDirty =
    initialLoaded && (Object.keys(now).some(changed) || logoPreview !== initialLogo || stampPreview !== initialStamp);
  useUnsaved(isDirty && !saving, '/settings/branding');
  useEffect(() => {
    if (isDirty) return;
    setErrorMessage(null);
    setFieldErrors({});
  }, [isDirty]);

  // Load profile from API on mount
  const loadProfile = useCallback(async () => {
    setLoadingProfile(true);
    setLoadError(null);
    try {
      const { data } = await brandingApi.getProfile();
      if (data) {
        setCompanyName(data.name || '');
        setCompanyPhone(data.phone || '');
        const isProdLogo = typeof data.logoUrl === 'string' && (data.logoUrl === '/logo.png' || data.logoUrl === 'logo.png' || data.logoUrl.endsWith('/logo.png'));
        const safeLogo = isProdLogo ? null : (data.logoUrl || null);
        const resolvedLogo = safeLogo ? resolveFileUrl(safeLogo) : null;
        setLogoPreview(resolvedLogo);
        setInitialLogo(resolvedLogo);
        setEmail(data.email || '');
        setAddress(data.address || '');
        setCity(data.city || '');
        setState(data.state || '');
        setPincode(data.pincode || '');
        setWebsite(data.website || '');
        setGstin(data.gstin || '');
        setPan(data.pan || '');
        setInvoicePrefix(data.invoicePrefix || 'INV');
        setLutBondNo(data.lutBondNo || '');
        setLutValidity(data.lutValidity || '');
        if (typeof data.autoAllocateAdvance === 'boolean') {
          setAutoAllocateAdvance(data.autoAllocateAdvance);
        }
        setSignatoryName(data.signatoryName || '');
        setSignatoryDesignation(data.signatoryDesignation || '');
        const resolvedStamp = data.stampUrl ? resolveFileUrl(data.stampUrl) : null;
        setStampPreview(resolvedStamp);
        setInitialStamp(resolvedStamp);

        initialProfileRef.current = {
          companyName: (data.name || '').trim(),
          companyPhone: (data.phone || '').trim(),
          email: (data.email || '').trim(),
          address: (data.address || '').trim(),
          city: (data.city || '').trim(),
          state: (data.state || '').trim(),
          pincode: (data.pincode || '').trim(),
          website: (data.website || '').trim(),
          gstin: (data.gstin || '').trim(),
          pan: (data.pan || '').trim(),
          invoicePrefix: (data.invoicePrefix || 'INV').trim(),
          signatoryName: (data.signatoryName || '').trim(),
          signatoryDesignation: (data.signatoryDesignation || '').trim(),
          lutBondNo: (data.lutBondNo || '').trim(),
          lutValidity: (data.lutValidity || '').trim(),
          autoAllocateAdvance: String(typeof data.autoAllocateAdvance === 'boolean' ? data.autoAllocateAdvance : true),
        };
        setInitialLoaded(true);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to load company profile and GST settings.';
      setLoadError(typeof msg === 'string' ? msg : 'Failed to load company profile.');
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, user?.tenantId]);

  // Document Logo Handlers
  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFieldErrors((prev) => ({ ...prev, logo: 'The logo must be a PNG, JPEG or WebP image.' }));
      return;
    }

    if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
      setFieldErrors((prev) => ({ ...prev, logo: 'The logo must be a PNG, JPEG or WebP image.' }));
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setFieldErrors((prev) => ({ ...prev, logo: 'The logo is too large. Maximum 2 MB.' }));
      return;
    }

    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.logo;
      return next;
    });
    setUploadingLogo(true);
    try {
      const dataUrl = await compressLogoImage(file);
      const compressedFile = dataUrlToFile(dataUrl, file.name);
      const kb = (compressedFile.size / 1024).toFixed(1);
      setLogoResizeInfo(`Compressed: ${kb} KB`);

      const { data } = await brandingApi.uploadLogo(compressedFile);
      const rawUrl = data?.logoUrl;
      const resolved = rawUrl ? resolveFileUrl(rawUrl) : null;
      const bustedUrl = resolved ? `${resolved}${resolved.includes('?') ? '&' : '?'}t=${Date.now()}` : null;
      await updateBranding({ companyLogoUrl: bustedUrl });
      if (bustedUrl) {
        setLogoPreview(bustedUrl);
        setInitialLogo(bustedUrl);
      }
      setSuccessMessage('The logo is saved. It is on your invoices and quotations now.');
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err.message || 'Failed to upload document logo.';
      setFieldErrors((prev) => ({
        ...prev,
        logo: typeof msg === 'string' ? msg : 'The logo must be a PNG, JPEG or WebP image.',
      }));
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleResetToDefaultLogo = async () => {
    try {
      setUploadingLogo(true);
      await updateBranding({ companyLogoUrl: null });
      await brandingApi.updateProfile({ logoUrl: null });
      setLogoPreview(null);
      setInitialLogo(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setSuccessMessage('The logo is removed. Your company name is printed instead.');
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch (err: any) {
      setFieldErrors((prev) => ({
        ...prev,
        logo: err?.response?.data?.message || err?.message || 'Failed to reset document logo.',
      }));
    } finally {
      setUploadingLogo(false);
    }
  };

  // Stamp Handlers
  const handleStampFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFieldErrors((prev) => ({ ...prev, stamp: 'The stamp must be a PNG, JPEG or WebP image.' }));
      return;
    }

    if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
      setFieldErrors((prev) => ({ ...prev, stamp: 'The stamp must be a PNG, JPEG or WebP image.' }));
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setFieldErrors((prev) => ({ ...prev, stamp: 'The stamp is too large. Maximum 2 MB.' }));
      return;
    }

    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.stamp;
      return next;
    });
    setUploadingStamp(true);
    try {
      const dataUrl = await compressSignatoryImage(file, 'Stamp');
      const compressedFile = dataUrlToFile(dataUrl, file.name);
      const { data } = await brandingApi.uploadStamp(compressedFile);
      const rawUrl = data?.stampUrl;
      const resolved = rawUrl ? resolveFileUrl(rawUrl) : null;
      const bustedUrl = resolved ? `${resolved}${resolved.includes('?') ? '&' : '?'}t=${Date.now()}` : null;
      if (bustedUrl) {
        setStampPreview(bustedUrl);
        setInitialStamp(bustedUrl);
      }
      setSuccessMessage('The stamp is saved.');
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err.message || 'Failed to upload stamp.';
      setFieldErrors((prev) => ({
        ...prev,
        stamp: typeof msg === 'string' ? msg : 'The stamp must be a PNG, JPEG or WebP image.',
      }));
    } finally {
      setUploadingStamp(false);
      if (stampFileInputRef.current) {
        stampFileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveStamp = async () => {
    setUploadingStamp(true);
    try {
      await brandingApi.deleteStamp();
      setStampPreview(null);
      setInitialStamp(null);
      setSuccessMessage('The stamp is removed.');
      setTimeout(() => setSuccessMessage(''), 5000);
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to remove company stamp.');
    } finally {
      setUploadingStamp(false);
      if (stampFileInputRef.current) {
        stampFileInputRef.current.value = '';
      }
    }
  };

  // Submit Handler
  const doSave = async (forceProceed = false) => {
    if (!isAdmin) {
      setErrorMessage('Only administrators can change the company details.');
      return;
    }

    const errors: Record<string, string> = {};

    // Only what was changed is checked and sent: an old mistake on another page does not block this save.
    // State, GSTIN and PAN belong together.
    const tax = changed('state') || changed('gstin') || changed('pan');

    // 1. Company Name validation
    if (!companyName.trim()) {
      errors.companyName = 'Company Name is required.';
    }

    // 2. Website Normalisation & Validation
    let normWebsite = website.trim();
    if (normWebsite && changed('website')) {
      normWebsite = normalizeHttpsUrl(normWebsite);
      setWebsite(normWebsite);

      if (!isValidHttpsUrl(normWebsite)) {
        errors.website = 'Website must be a valid https URL (e.g. https://company.com)';
      }
    }

    // 3. Pincode validation
    if (pincode.trim() && changed('pincode')) {
      if (!/^\d{6}$/.test(pincode.trim())) {
        errors.pincode = 'Pincode must be exactly 6 digits.';
      }
    }

    // 4. Email validation
    if (email.trim() && changed('email')) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errors.email = 'Please enter a valid billing email address.';
      }
    }

    // 5. PAN & GSTIN validation
    if (pan.trim() && tax) {
      const panRes = validatePan(pan);
      if (!panRes.valid && panRes.error) {
        errors.pan = panRes.error;
      }
    }

    if (gstin.trim() && tax) {
      const gstinRes = validateGstin(gstin, false, pan.trim() || undefined);
      if (!gstinRes.valid && gstinRes.error) {
        errors.gstin = gstinRes.error;
      } else {
        // Fix 2026-12-03: the GSTIN's state code must match the selected State
        const mismatch = checkGstinMatchesState(gstin, state);
        if (mismatch) errors.gstin = mismatch;
      }
    }

    // Client-side errors found
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMessage(getDynamicErrorBanner(errors));
      focusFirstErrorField(errors);
      return;
    }

    // 6. Data Loss Prevention: Check if previously populated fields are being cleared
    if (!forceProceed && initialLoaded) {
      const init = initialProfileRef.current;
      const cleared: string[] = [];
      if (init.address && !address.trim()) cleared.push('Address');
      if (init.city && !city.trim()) cleared.push('City');
      if (init.state && !state.trim()) cleared.push('State');
      if (init.pincode && !pincode.trim()) cleared.push('Pincode');
      if (init.email && !email.trim()) cleared.push('Billing Email');
      if (init.website && !normWebsite) cleared.push('Website');
      if (init.gstin && !gstin.trim()) cleared.push('GSTIN');
      if (init.pan && !pan.trim()) cleared.push('PAN');

      if (cleared.length > 0) {
        setClearedFieldNames(cleared);
        setShowClearConfirmModal(true);
        return;
      }
    }

    setSaving(true);
    setSuccessMessage('');
    setErrorMessage('');
    setFieldErrors({});

    const logoChanged = logoPreview !== initialLogo;

    const brandingPayload: any = {
      companyDisplayName: companyName.trim(),
    };
    if (companyPhone.trim()) {
      brandingPayload.companyPhone = companyPhone.trim();
    }
    if (logoChanged) {
      brandingPayload.companyLogoUrl = logoPreview || null;
    }

    const profilePayload: any = {
      name: companyName.trim(),
      phone: companyPhone.trim() || undefined,
      email: email.trim() || (forceProceed && initialProfileRef.current.email ? '' : undefined),
      address: address.trim() || (forceProceed && initialProfileRef.current.address ? '' : undefined),
      city: city.trim() || (forceProceed && initialProfileRef.current.city ? '' : undefined),
      state: state.trim() || (forceProceed && initialProfileRef.current.state ? '' : undefined),
      pincode: pincode.trim() || (forceProceed && initialProfileRef.current.pincode ? '' : undefined),
      website: normWebsite || (forceProceed && initialProfileRef.current.website ? '' : undefined),
      gstin: gstin.trim() || (forceProceed && initialProfileRef.current.gstin ? '' : undefined),
      pan: pan.trim() || (forceProceed && initialProfileRef.current.pan ? '' : undefined),
      invoicePrefix: invoicePrefix.trim() || undefined,
      lutBondNo: lutBondNo.trim() || (initialProfileRef.current.lutBondNo ? '' : undefined),
      lutValidity: lutValidity.trim() || (initialProfileRef.current.lutValidity ? '' : undefined),
      autoAllocateAdvance,
      signatoryName: signatoryName.trim() || (initialProfileRef.current.signatoryName ? '' : undefined),
      signatoryDesignation: signatoryDesignation.trim() || (initialProfileRef.current.signatoryDesignation ? '' : undefined),
    };
    for (const k of Object.keys(profilePayload)) {
      if (k === 'name' || (tax && ['state', 'gstin', 'pan'].includes(k))) continue;
      if (!changed(k === 'phone' ? 'companyPhone' : k)) delete profilePayload[k];
    }
    if (stampPreview !== initialStamp && !stampPreview) {
      profilePayload.stampUrl = null;
    }
    if (logoChanged) {
      profilePayload.logoUrl = logoPreview || null;
    }

    try {
      await updateBranding(brandingPayload);
      await brandingApi.updateProfile(profilePayload);

      // Update initial profile snapshot on successful save
      initialProfileRef.current = {
        companyName: companyName.trim(),
        companyPhone: companyPhone.trim(),
        email: email.trim(),
        address: address.trim(),
        city: city.trim(),
        state: state.trim(),
        pincode: pincode.trim(),
        website: normWebsite,
        gstin: gstin.trim(),
        pan: pan.trim(),
        invoicePrefix: invoicePrefix.trim(),
        signatoryName: signatoryName.trim(),
        signatoryDesignation: signatoryDesignation.trim(),
        lutBondNo: lutBondNo.trim(),
        lutValidity: lutValidity.trim(),
        autoAllocateAdvance: String(autoAllocateAdvance),
      };

      setSuccessMessage('Saved.');
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err: any) {
      const data = err?.response?.data;
      const rawMsg = data?.message;
      const serverFieldErrors = data?.fieldErrors;
      const errMap: Record<string, string> = {};

      if (Array.isArray(serverFieldErrors) && serverFieldErrors.length > 0) {
        for (const fe of serverFieldErrors) {
          if (fe.field && fe.message) {
            errMap[fe.field] = fe.message;
          }
        }
      }

      if (Array.isArray(rawMsg)) {
        for (const m of rawMsg) {
          if (/companyLogoUrl|logo/i.test(m)) errMap.logo = m;
          else if (/stamp/i.test(m)) errMap.stamp = m;
          else if (/name/i.test(m)) errMap.companyName = m;
          else if (/phone/i.test(m)) errMap.companyPhone = m;
          else if (/website/i.test(m)) errMap.website = m;
          else if (/gstin/i.test(m)) errMap.gstin = m;
          else if (/pan/i.test(m)) errMap.pan = m;
          else if (/pincode/i.test(m)) errMap.pincode = m;
          else if (/email/i.test(m)) errMap.email = m;
          else if (/address/i.test(m)) errMap.address = m;
          else if (/city/i.test(m)) errMap.city = m;
          else if (/state/i.test(m)) errMap.state = m;
        }
      }

      if (Object.keys(errMap).length > 0) {
        setFieldErrors(errMap);
        setErrorMessage(getDynamicErrorBanner(errMap));
        focusFirstErrorField(errMap);
      } else if (typeof rawMsg === 'string') {
        if (/logo/i.test(rawMsg)) {
          setFieldErrors({ logo: rawMsg });
          setErrorMessage('Fix: Document Logo');
        } else if (/stamp/i.test(rawMsg)) {
          setFieldErrors({ stamp: rawMsg });
          setErrorMessage('Fix: Official Stamp');
        } else if (/website/i.test(rawMsg)) {
          setFieldErrors({ website: rawMsg });
          setErrorMessage('Fix: Website');
          websiteInputRef.current?.focus();
        } else if (/pan/i.test(rawMsg)) {
          setFieldErrors({ pan: rawMsg });
          setErrorMessage('Fix: PAN');
          panInputRef.current?.focus();
        } else if (/gstin/i.test(rawMsg)) {
          setFieldErrors({ gstin: rawMsg });
          setErrorMessage('Fix: GSTIN');
          gstinInputRef.current?.focus();
        } else if (/pincode/i.test(rawMsg)) {
          setFieldErrors({ pincode: rawMsg });
          setErrorMessage('Fix: Pincode');
          pincodeInputRef.current?.focus();
        } else {
          setErrorMessage(rawMsg);
        }
      } else {
        setErrorMessage('Failed to update company settings.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSave(false);
  };

  if (!isAdmin) {
    return (
      <div className="card text-center py-16 space-y-4 max-w-lg mx-auto mt-12">
        <div className="w-16 h-16 rounded-2xl bg-red-500/15 text-red-500 mx-auto flex items-center justify-center">
          <AlertCircle size={32} />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Access Restricted</h2>
        <p className="text-xs text-slate-500">
          Only Super Administrators and Administrators have permission to modify central company branding settings.
        </p>
        <button type="button" onClick={() => navigate('/')} className="btn-secondary text-xs inline-flex items-center gap-2 cursor-pointer">
          <ArrowLeft size={14} /> Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ─── CONFIRMATION MODAL WHEN CLEARING SAVED FIELDS ──────────────── */}
      <AnimatePresence>
        {showClearConfirmModal && (
          <div
            data-testid="confirm-clear-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="card max-w-md w-full p-6 space-y-4 bg-white dark:bg-[#1E2230] border border-slate-200 dark:border-slate-800 shadow-2xl"
            >
              <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
                <div className="p-2.5 rounded-xl bg-amber-500/10">
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Remove these details?
                  </h3>
                </div>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
                <p>
                  These details were saved before and are empty now:
                </p>
                <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 font-semibold text-slate-800 dark:text-slate-200">
                  {clearedFieldNames.join(', ')}
                </div>
                <p>
                  They will be missing on your next invoices.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  data-testid="btn-cancel-clear"
                  onClick={() => setShowClearConfirmModal(false)}
                  className="btn-secondary text-xs px-4 py-2 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="btn-confirm-clear"
                  onClick={() => {
                    setShowClearConfirmModal(false);
                    doSave(true);
                  }}
                  className="btn-primary text-xs px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                >
                  Remove and save
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <PageTitle title={PARTS[part][0]} text={PARTS[part][1]} />

      <div className={show('pages')}><div className="space-y-5"><BusinessTypeSection /><InventoryModeSection /></div></div>

      {loadError && (
        <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {loadingProfile ? (
        <div data-testid="branding-loading-skeleton" className={`card py-16 text-center text-sm text-slate-600 dark:text-slate-400 ${part === 'pages' ? 'hidden' : ''}`}>
          <RefreshCw size={20} className="mx-auto mb-2 animate-spin text-crm-blue" aria-hidden="true" /> Loading your company details...
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          <div className={show('details')}>
          <CompanyIdentitySection
            companyName={companyName}
            setCompanyName={setCompanyName}
            companyPhone={companyPhone}
            setCompanyPhone={setCompanyPhone}
            fieldErrors={fieldErrors}
            setFieldErrors={setFieldErrors}
            companyNameInputRef={companyNameInputRef}
            getInputClass={getInputClass}
          />
          <TaxProfileSection
            address={address}
            setAddress={setAddress}
            city={city}
            setCity={setCity}
            state={state}
            setState={setState}
            pincode={pincode}
            setPincode={setPincode}
            email={email}
            setEmail={setEmail}
            website={website}
            setWebsite={setWebsite}
            gstin={gstin}
            setGstin={setGstin}
            pan={pan}
            setPan={setPan}
            fieldErrors={fieldErrors}
            setFieldErrors={setFieldErrors}
            addressInputRef={addressInputRef}
            cityInputRef={cityInputRef}
            stateInputRef={stateInputRef}
            pincodeInputRef={pincodeInputRef}
            emailInputRef={emailInputRef}
            websiteInputRef={websiteInputRef}
            gstinInputRef={gstinInputRef}
            panInputRef={panInputRef}
            getInputClass={getInputClass}
          />
          </div>

          <div className={show('logo')}>

          <DocumentLogoSection
            logoPreview={logoPreview}
            setLogoPreview={setLogoPreview}
            uploadingLogo={uploadingLogo}
            logoResizeInfo={logoResizeInfo}
            fieldErrors={fieldErrors}
            companyName={companyName}
            address={address}
            companyPhone={companyPhone}
            fileInputRef={fileInputRef}
            handleLogoFileChange={handleLogoFileChange}
            handleResetToDefaultLogo={handleResetToDefaultLogo}
          />

          <StampSignatorySection
            stampPreview={stampPreview}
            setStampPreview={setStampPreview}
            uploadingStamp={uploadingStamp}
            fieldErrors={fieldErrors}
            setFieldErrors={setFieldErrors}
            signatoryName={signatoryName}
            setSignatoryName={setSignatoryName}
            signatoryDesignation={signatoryDesignation}
            setSignatoryDesignation={setSignatoryDesignation}
            stampFileInputRef={stampFileInputRef}
            signatoryNameInputRef={signatoryNameInputRef}
            signatoryDesignationInputRef={signatoryDesignationInputRef}
            handleStampFileChange={handleStampFileChange}
            handleRemoveStamp={handleRemoveStamp}
            getInputClass={getInputClass}
          />


          </div>

          <div className={show('numbers')}>
          <InvoiceSequencesSection
            invoicePrefix={invoicePrefix}
            setInvoicePrefix={setInvoicePrefix}
            lutBondNo={lutBondNo}
            setLutBondNo={setLutBondNo}
            lutValidity={lutValidity}
            setLutValidity={setLutValidity}
            autoAllocateAdvance={autoAllocateAdvance}
            setAutoAllocateAdvance={setAutoAllocateAdvance}
            fieldErrors={fieldErrors}
            setFieldErrors={setFieldErrors}
            invoicePrefixInputRef={invoicePrefixInputRef}
            getInputClass={getInputClass}
          />

          </div>

          <div className={show('banks')}><CompanyBankAccountsSection /></div>

          {/* ─── ACTION BUTTONS ──────────────────────────────────────────────── */}
          <div className={`flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-[#2A3042] ${['banks', 'pages'].includes(part) && !isDirty && !errorMessage ? 'hidden' : 'flex'}`}>
            {/* Bottom In-Place Status Feedback */}
            <div className="flex-1">
              {isDirty && !errorMessage && <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">You have changes not saved.</p>}
              <FormFeedback
                error={errorMessage}
                success={successMessage}
                onDismiss={() => {
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                data-testid="bottom-branding-feedback"
              />
            </div>

            <button
              type="submit"
              data-testid="btn-save-branding"
              disabled={saving || !isDirty}
              className="btn-primary text-sm px-6 py-2.5 shadow-glow-blue disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {saving ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  <span>Saving</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} />
                  <span>{isDirty ? 'Save' : 'Saved'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
