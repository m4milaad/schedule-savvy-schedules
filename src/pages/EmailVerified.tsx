import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from "@/components/ui/button";
import { PlainPage } from "@/components/PlainPage";
import { api } from '@/integrations/supabase/api';
import logger from '@/lib/logger';
import { getErrorMessage } from '@/lib/utils';


const EmailVerified = () => {
  const navigate = useNavigate();
  const [isProcessing, setIsProcessing] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const exchangeSession = async () => {
      try {
        if (typeof window === 'undefined') {
          setIsProcessing(false);
          return;
        }

        const url = window.location.href;
        const hash = window.location.hash;
        const hasAccessToken =
          hash.includes('access_token') || hash.includes('refresh_token');
        const hasCodeParam =
          hash.includes('code=') || window.location.search.includes('code=');

        if (hasAccessToken) {
          // Session already set from hash parameters, just clean up URL
          window.history.replaceState({}, document.title, window.location.pathname);
        } else if (hasCodeParam) {
          const { error } = await api.auth.exchangeCodeForSession(url);
          if (error) {
            logger.error('Email verification session exchange failed:', error);
            setErrorMessage(getErrorMessage(error) || 'Verification completed, but we could not establish a session. Please sign in manually.');
          } else {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        } else {
          setErrorMessage('Verification link is missing required parameters. Please try again from your email.');
        }
      } catch (error: unknown) {
        logger.error('Unexpected verification error:', error);
        setErrorMessage(getErrorMessage(error) || 'Something went wrong while verifying your email.');
      } finally {
        setIsProcessing(false);
      }
    };

    exchangeSession();
  }, []);

  useEffect(() => {
    // Auto redirect after 5 seconds
    const timer = setTimeout(() => {
      navigate('/');
    }, 5000);

    return () => clearTimeout(timer);
  }, [navigate]);

  return (
    <PlainPage title={errorMessage ? "Email not confirmed yet" : isProcessing ? "Confirming your email" : "Your email is confirmed"}>
      {errorMessage
        ? <p role="alert" className="text-destructive">{errorMessage}</p>
        : <p className="text-muted-foreground">{isProcessing ? "One moment." : "You can log in now."} The login page opens by itself in 5 seconds.</p>}
      <Button onClick={() => navigate('/')}>Go to login</Button>
    </PlainPage>
  );
};

export default EmailVerified;
