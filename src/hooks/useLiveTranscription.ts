import { useCallback, useEffect, useRef, useState } from 'react';

interface LocalSpeechResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface LocalRecognition {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<LocalSpeechResult> }) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  abort(): void;
}
interface SpeechConstructor {
  new (): LocalRecognition;
  available?(config: { langs: string[]; processLocally: boolean }): Promise<string>;
}
const unavailable =
  'On-device dictation is unavailable for this language in this browser. Type your description below.';

export function useLiveTranscription() {
  const [isListening, setIsListening] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [finalTranscript, setFinalTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const current = useRef<LocalRecognition | null>(null);
  const attempt = useRef(0);

  const stop = useCallback(() => {
    attempt.current++;
    if (current.current) {
      current.current.onend = null;
      current.current.onerror = null;
      current.current.onresult = null;
      current.current.onstart = null;
      current.current.abort();
      current.current = null;
    }
    setIsConnecting(false);
    setIsListening(false);
  }, []);

  const start = useCallback(async () => {
    stop();
    const request = attempt.current;
    setFinalTranscript('');
    setInterimTranscript('');
    setError(null);
    setIsConnecting(true);
    try {
      const browser = window as Window & {
        SpeechRecognition?: SpeechConstructor;
        webkitSpeechRecognition?: SpeechConstructor;
      };
      const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
      if (!Recognition?.available) throw new Error(unavailable);
      const lang = navigator.language || 'en-US';
      const installed = await Recognition.available({ langs: [lang], processLocally: true });
      if (request !== attempt.current) return;
      if (installed !== 'available') throw new Error(unavailable);
      const recognition = new Recognition();
      if (!('processLocally' in recognition)) throw new Error(unavailable);
      recognition.processLocally = true;
      if (recognition.processLocally !== true) throw new Error(unavailable);
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onstart = () => {
        setIsConnecting(false);
        setIsListening(true);
      };
      recognition.onend = () => {
        setIsConnecting(false);
        setIsListening(false);
        current.current = null;
      };
      recognition.onerror = (event) => {
        setError(
          event.error === 'not-allowed'
            ? 'Microphone access was declined. Type your description below.'
            : unavailable,
        );
        stop();
      };
      recognition.onresult = (event) => {
        const entries = Array.from(event.results);
        setFinalTranscript(
          entries
            .filter((r) => r.isFinal)
            .map((r) => r[0].transcript.trim())
            .join(' '),
        );
        setInterimTranscript(
          entries
            .filter((r) => !r.isFinal)
            .map((r) => r[0].transcript.trim())
            .join(' '),
        );
      };
      current.current = recognition;
      recognition.start();
    } catch (err) {
      if (request !== attempt.current) return;
      setError(
        err instanceof Error && err.message === unavailable
          ? err.message
          : 'On-device dictation could not start. Type your description below.',
      );
      stop();
    }
  }, [stop]);
  const clearTranscript = useCallback(() => {
    setFinalTranscript('');
    setInterimTranscript('');
    setError(null);
  }, []);
  useEffect(() => stop, [stop]);
  return {
    isListening,
    isConnecting,
    finalTranscript,
    interimTranscript,
    error,
    start,
    stop,
    clearTranscript,
  };
}
