import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { askConfirm } from '../components/common/ConfirmDialog';

/**
 * While `unsaved` is true, asks before a link in the app, closing the tab or a reload throws the changes away.
 * `within`: a path that keeps the changes (parts of one page), so links to it do not ask.
 */
export function useUnsaved(unsaved: boolean, within?: string) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!unsaved) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a?.href || a.target === '_blank' || a.origin !== window.location.origin || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const to = a.pathname + a.search;
      if (a.pathname === within || to === window.location.pathname + window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      void askConfirm({ title: 'Leave without saving?', text: 'Your changes on this page are not saved yet.', yes: 'Leave', no: 'Stay', danger: true }).then((yes) => yes && navigate(to));
    };
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [unsaved, within, navigate]);
}
