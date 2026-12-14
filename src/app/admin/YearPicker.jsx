import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { inputField } from "./adminStyles";

export default function YearPicker({
  label,
  value,
  onChange,
  min = 1900,
  max = 2200,
  disabled = false,
}) {
  const id = useId();
  const root = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  return (
    <div
      ref={root}
      className="tw-relative tw-space-y-2"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <span id={`${id}-label`} className="tw-block tw-text-sm tw-font-medium">
        {label}
      </span>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-expanded={open}
        aria-controls={`${id}-calendar`}
        className={`${inputField} tw-flex tw-min-h-11 tw-w-full tw-items-center tw-justify-between tw-gap-2 tw-text-left`}
        onClick={() => {
          const year =
            Number(value) ||
            Math.max(min, Math.min(max, new Date().getFullYear()));
          setPage(Math.floor(year / 12) * 12);
          setOpen(!open);
        }}
      >
        <span id={`${id}-value`}>{value || "Choose year"}</span>
        <CalendarDays size={17} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={`${id}-calendar`}
          role="group"
          aria-label={`${label} calendar`}
          className="tw-relative tw-z-10 tw-rounded-xl tw-border tw-border-solid tw-border-neutral-200 tw-bg-white tw-p-3 tw-shadow-lg"
        >
          <div className="tw-mb-2 tw-flex tw-items-center tw-justify-between tw-gap-1">
            <button
              type="button"
              aria-label={`Previous years for ${label.toLowerCase()}`}
              disabled={page + 0 <= min}
              className="tw-flex tw-min-h-11 tw-min-w-11 tw-items-center tw-justify-center tw-rounded-lg tw-border-0 tw-bg-transparent hover:tw-bg-neutral-100 disabled:tw-opacity-30"
              onClick={() => setPage(page - 12)}
            >
              <ChevronLeft size={18} />
            </button>
            <span className="tw-text-sm tw-font-semibold">
              {Math.max(page, min)} - {Math.min(page + 11, max)}
            </span>
            <button
              type="button"
              aria-label={`Next years for ${label.toLowerCase()}`}
              disabled={page + 12 > max}
              className="tw-flex tw-min-h-11 tw-min-w-11 tw-items-center tw-justify-center tw-rounded-lg tw-border-0 tw-bg-transparent hover:tw-bg-neutral-100 disabled:tw-opacity-30"
              onClick={() => setPage(page + 12)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="tw-grid tw-grid-cols-3 tw-gap-1">
            {Array.from({ length: 12 }, (_, index) => page + index).map(
              (year) => (
                <button
                  key={year}
                  type="button"
                  disabled={year < min || year > max}
                  aria-pressed={Number(value) === year}
                  className={`tw-min-h-11 tw-rounded-lg tw-border-0 tw-text-sm tw-font-medium focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-offset-2 focus-visible:tw-outline-neutral-900 disabled:tw-opacity-25 ${Number(value) === year ? "tw-bg-neutral-900 tw-text-white" : "tw-bg-transparent tw-text-neutral-700 hover:tw-bg-neutral-100"}`}
                  onClick={() => {
                    onChange(String(year));
                    setOpen(false);
                    trigger.current?.focus();
                  }}
                >
                  {year}
                </button>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}
