import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export default function AdminModal({
  open,
  title,
  subtitle,
  onClose,
  busy = false,
  children,
  footer,
  wide = false,
  role = "dialog",
}) {
  const ref = useRef(null);
  const titleId = useId();
  const subtitleId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const keyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) onClose();
      }
      if (event.key !== "Tab") return;
      const controls = [
        ...ref.current.querySelectorAll(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex="0"]',
        ),
      ].filter((node) => node.getClientRects().length);
      const first = controls[0],
        last = controls[controls.length - 1];
      if (!first) {
        event.preventDefault();
        return;
      }
      if (!ref.current.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === ref.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          document.activeElement === ref.current)
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keyDown);
    return () => document.removeEventListener("keydown", keyDown);
  }, [open, busy, onClose]);
  if (!open) return null;
  return createPortal(
    <div
      className="tw-fixed tw-inset-0 tw-z-[5000] tw-flex tw-items-center tw-justify-center tw-bg-neutral-950/50 tw-p-3 tw-backdrop-blur-sm sm:tw-p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={ref}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={`tw-flex tw-max-h-[90dvh] tw-w-full tw-flex-col tw-overflow-hidden tw-rounded-2xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-white tw-text-neutral-900 tw-shadow-2xl tw-outline-none ${wide ? "tw-max-w-4xl" : "tw-max-w-xl"}`}
      >
        <header className="tw-flex tw-items-start tw-justify-between tw-gap-4 tw-border-0 tw-border-b tw-border-solid tw-border-neutral-100 tw-p-5 sm:tw-p-6">
          <div>
            <h2 id={titleId} className="tw-m-0 tw-text-xl tw-font-semibold">
              {title}
            </h2>
            {subtitle && (
              <p
                id={subtitleId}
                className="tw-mb-0 tw-mt-2 tw-text-sm tw-leading-6 tw-text-neutral-500"
              >
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close dialog"
            className="tw-flex tw-h-11 tw-w-11 tw-shrink-0 tw-items-center tw-justify-center tw-rounded-xl tw-border-0 tw-bg-neutral-50 tw-text-neutral-600 hover:tw-bg-neutral-100 focus-visible:tw-outline focus-visible:tw-outline-2"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="tw-min-h-0 tw-overflow-y-auto tw-p-5 sm:tw-p-6">
          {children}
        </div>
        {footer && (
          <footer className="tw-flex tw-flex-wrap tw-justify-end tw-gap-3 tw-border-0 tw-border-t tw-border-solid tw-border-neutral-100 tw-bg-neutral-50/70 tw-p-5 sm:tw-px-6">
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  );
}
