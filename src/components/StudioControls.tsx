import { useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  tone?: 'quiet' | 'primary' | 'danger';
  tip?: 'above' | 'below' | 'off';
}

export function IconButton({ label, tone = 'quiet', tip = 'below', className = '', type = 'button', children, ...props }: IconButtonProps) {
  return (
    <button {...props} type={type} className={`studio-icon ${className}`} data-tone={tone}
      data-tip={tip} aria-label={label} title={label}>
      {children}
    </button>
  );
}

export function StudioSheet({ title, onClose, children, footer, className = '', closeLabel = 'Close ' + title.toLowerCase() }: {
  title: string;
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const panel = dialog.current;
    const opener = document.activeElement;
    panel?.showModal();
    return () => {
      panel?.close();
      if (opener instanceof HTMLElement && opener.isConnected && !document.querySelector('dialog:modal'))
        opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={dialog} className={`studio-sheet ${className}`} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
      }}>
      <header className="studio-sheet-heading">
        <h2 id={titleId}>{title}</h2>
        <IconButton label={closeLabel} onClick={onClose}><X size={19} aria-hidden /></IconButton>
      </header>
      <div className="studio-sheet-content">{children}</div>
      {footer && <footer className="studio-sheet-footer">{footer}</footer>}
    </dialog>
  );
}
