import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, children, close, wide = false }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null;
    const node = dialog.current!;
    node.showModal();
    return () => { node.close(); active?.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={dialog} className={`modal${wide ? ' modal-wide' : ''}`} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="modal-head"><h2 id={titleId}>{title}</h2><button className="icon-button" autoFocus onClick={close} aria-label="Close dialog"><X size={20} /></button></div>
    {children}
  </dialog>;
}
