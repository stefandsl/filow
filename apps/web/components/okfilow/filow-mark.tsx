// Filow's own mark, drawn at the start of every label, card and answer the overlay shows, so no drawn
// word can pass for a message of Windows or of another app (the model chooses the words, never this mark).
// Idea from freefall (MIT, github.com/walidboulanouar/freefall, DrawLayer.swift); our own drawing: the ring of Filow's icon.
export const FILOW_MARK_PX = 14;

export function FilowMark({ className }: { className?: string }) {
  return (
    <svg className={"okf-filow-mark" + (className ? " " + className : "")} data-filow-mark="" viewBox="0 0 16 16" width={FILOW_MARK_PX} height={FILOW_MARK_PX} aria-hidden focusable="false">
      <path fill="currentColor" fillRule="evenodd" d="M1.5 8a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0 M4.8 8a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0" />
    </svg>
  );
}
