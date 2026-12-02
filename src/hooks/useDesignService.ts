import {useEffect, useRef, useState} from 'react';
import {cloudStatus, offlineStatus} from '../ai/client';
import type {DesignProvider} from '../ai/protocol';

export function useDesignService(online: boolean) {
  const [status, setStatus] = useState(offlineStatus);
  const [selection, setSelection] = useState<DesignProvider | 'offline'>('cloudflare');
  const [accessError, setAccessError] = useState('');
  const [statusError, setStatusError] = useState(false);
  const [checking, setChecking] = useState(false);
  const trialPass = useRef('');
  const request = useRef<AbortController | null>(null);
  const [accountVersion,setAccountVersion]=useState(0);
  useEffect(()=>{
    const refresh=()=>setAccountVersion(i=>i+1);
    window.addEventListener('studio-account-changed',refresh);
    return ()=>window.removeEventListener('studio-account-changed',refresh);
  },[]);

  useEffect(() => {
    setStatus(offlineStatus);
    setStatusError(false);
    setChecking(false);
    if (!online) return;
    const controller = new AbortController();
    request.current = controller;
    void cloudStatus(controller.signal, trialPass.current).then(next => {
      if (!controller.signal.aborted) setStatus(next);
    }).catch(() => { if (!controller.signal.aborted) setStatusError(true); });
    return () => { request.current?.abort(); };
  }, [online,accountVersion]);

  async function setTrialAccess(pass: string) {
    if (/^sk-/i.test(pass)) {
      setAccessError('Use the Pattern Engine trial pass here. Provider API keys belong in the Worker settings.');
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setAccessError('');
    // The access pass lives in memory. A lock takes effect even if the server is unreachable.
    trialPass.current = '';
    setSelection('offline');
    setStatus(current => ({...current, pausedProviders: [], providers: current.providers.filter(p => p === 'cloudflare')}));
    try {
      const next = await cloudStatus(controller.signal, pass);
      if (controller.signal.aborted) return;
      setStatus(next);
      if (pass && !next.pausedProviders.length && !next.providers.some(p => p !== 'cloudflare')) {
        setAccessError('Trial access was not granted. Check the Pattern Engine trial pass.');
        return;
      }
      trialPass.current = pass;
      // When a provider is paused, let the owner explicitly choose another service.
      if (pass && !next.pausedProviders.length) setSelection(next.providers.find(p => p !== 'cloudflare')!);
    } catch {
      if (!controller.signal.aborted) setAccessError('Could not check trial access. Check your connection and try again.');
    } finally {
      if (request.current === controller) setChecking(false);
    }
  }

  const provider = online && selection !== 'offline' && status.providers.includes(selection) ? selection : null;
  return {provider, providers: online ? status.providers : [], setSelection, trialPass, status,
    accessError, statusError, checking, setTrialAccess};
}
