import { DayPicker, labelDayButton } from "react-day-picker";

export default function RecordedClassCalendar({
  recordedDates,
  classDatesLoading = false,
  classDatesError = "",
  onRetryClassDates,
  ...props
}) {
  const dates = (recordedDates || []).map((value) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
  });
  return (
    <>
      <DayPicker
        {...props}
        modifiers={{ ...props.modifiers, recorded: dates }}
        modifiersClassNames={{
          ...props.modifiersClassNames,
          recorded:
            "[&_button]:tw-font-bold [&_button]:tw-underline [&_button]:tw-decoration-violet-500 [&_button]:tw-decoration-2 [&_button]:tw-underline-offset-4 [&.rdp-selected_button]:tw-decoration-white",
        }}
        labels={{
          ...props.labels,
          labelDayButton: (date, modifiers, ...args) =>
            `${labelDayButton(date, modifiers, ...args)}${modifiers.recorded ? ", class recorded" : ""}`,
        }}
      />
      {recordedDates !== undefined && (
        <div className="tw-mt-2 tw-px-2 tw-text-xs tw-leading-5 tw-text-slate-600">
          {classDatesLoading ? (
            <p role="status" className="tw-m-0">
              Loading class dates...
            </p>
          ) : classDatesError ? (
            <p className="tw-m-0">
              Class-date highlights could not load.{" "}
              {onRetryClassDates && (
                <button
                  type="button"
                  className="tw-border-0 tw-bg-transparent tw-p-0 tw-font-semibold tw-text-slate-700 tw-underline"
                  onClick={onRetryClassDates}
                >
                  Retry class dates
                </button>
              )}
            </p>
          ) : (
            <p className="tw-m-0">
              {dates.length ? (
                <>
                  <span className="tw-font-bold tw-underline tw-decoration-violet-500 tw-decoration-2 tw-underline-offset-4">
                    Underlined dates
                  </span>{" "}
                  have recorded attendance.
                </>
              ) : (
                "No recorded classes yet. Choose a date to add attendance."
              )}
            </p>
          )}
        </div>
      )}
    </>
  );
}
