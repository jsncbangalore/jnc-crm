import React, { useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';

/**
 * Session-expired handler. It shows nothing on screen (no red bar, no countdown):
 * when the auth context reports that the session has ended, it immediately clears
 * the session and quietly goes to the home page (no message is shown).
 */
export const SessionExpiredBanner: React.FC = () => {
  const { sessionExpired, clearSession } = useAuth();

  useEffect(() => {
    if (sessionExpired) clearSession();
  }, [sessionExpired, clearSession]);

  return null;
};

export default SessionExpiredBanner;
