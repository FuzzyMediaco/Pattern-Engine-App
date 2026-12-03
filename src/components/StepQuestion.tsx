import {useEffect,useRef,useState} from 'react';
import { LoaderCircle, Send } from 'lucide-react';
import { IconButton } from './StudioControls';
import {askSewingStep,providerNames,type DesignConnection} from '../ai/client';
import {stepContext} from '../ai/sewingStep';
import type {UniversalPatternBundle} from '../types/pattern';

type Props={pattern:UniversalPatternBundle;index:number;seamId?:string;service:{provider:'openai'|'anthropic';connection:DesignConnection}};
export function StepQuestion({pattern,index,seamId,service}:Props) {
  const [question,setQuestion]=useState('');
  const [reply,setReply]=useState<Awaited<ReturnType<typeof askSewingStep>>>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function ask(event:React.FormEvent) {
    event.preventDefault();
    if (!question.trim() || controller.current) return;
    const request=new AbortController();
    controller.current=request;
    setBusy(true);setError('');setReply(undefined);
    try {
      const result=await askSewingStep({stage:'guide',provider:service.provider,question:question.trim(),
        step:stepContext(pattern,index,seamId),photos:[],photoConsent:false},request.signal,service.connection);
      if (!request.signal.aborted) setReply(result);
    } catch (err) {
      if (!request.signal.aborted) setError(err instanceof Error?err.message:'The sewing explanation was unavailable.');
    } finally {
      controller.current=null;
      if (!request.signal.aborted) setBusy(false);
    }
  }
  return <details className="rounded-xl border border-line p-3 text-sm">
    <summary className="cursor-pointer font-semibold text-ink">Ask about this step</summary>
    <form className="mt-3 space-y-2" onSubmit={ask}>
      <label className="block">Question for {providerNames[service.provider]}
        <input className="mt-1 block min-h-11 w-full rounded-lg border border-edge bg-paper px-3 text-ink"
          value={question} maxLength={700} onChange={e=>setQuestion(e.target.value)} placeholder="Which edges do I match?" />
      </label>
      <p className="text-xs text-muted">Sends your question and this step’s instructions with {seamId?'the selected seam and its fabric copies':'its pieces and seams'}.</p>
      <IconButton label={busy ? 'Reading this step…' : 'Ask'} type="submit" tone="primary" disabled={busy||!question.trim()}>
        {busy ? <LoaderCircle className="studio-spinner" aria-hidden /> : <Send aria-hidden />}
      </IconButton>
    </form>
    <div aria-live="polite" className="mt-2 whitespace-pre-line text-ink">{busy ? 'Reading this step…' : reply?.result.answer || error}</div>
    {reply && <p className="mt-1 text-xs text-muted">{[...reply.result.seamIds,...reply.result.pieceIds].join(' · ')}</p>}
  </details>;
}
