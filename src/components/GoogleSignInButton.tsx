import React, { useEffect, useRef } from 'react';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export const GoogleSignInButton: React.FC<{
  clientId?: string;
  onCredential: (credential: string) => void;
  label?: 'signin_with' | 'continue_with' | 'signup_with';
}> = ({ clientId, onCredential, label = 'continue_with' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callbackRef = useRef(onCredential);
  callbackRef.current = onCredential;

  useEffect(() => {
    if (!clientId || !containerRef.current) return;
    let cancelled = false;

    const mountBtn = () => {
      if (cancelled || !containerRef.current || !window.google?.accounts?.id) return;
      containerRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (resp) => {
          if (resp?.credential) callbackRef.current(resp.credential);
        },
      });
      window.google.accounts.id.renderButton(containerRef.current, {
        theme: 'filled_blue',
        size: 'large',
        shape: 'pill',
        text: label,
        width: 280,
      });
    };

    if (window.google?.accounts?.id) {
      mountBtn();
      return () => {
        cancelled = true;
      };
    }

    const existingScript = document.querySelector('script[data-gsi-client="1"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.setAttribute('data-gsi-client', '1');
      script.onload = mountBtn;
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener('load', mountBtn);
    }

    return () => {
      cancelled = true;
    };
  }, [clientId, label]);

  if (!clientId) return null;
  return <div ref={containerRef} className="flex justify-center min-h-[42px]" />;
};
