import { useState, type InputHTMLAttributes } from "react";

/**
 * A date box that looks the same on every screen. Phone browsers draw an empty date input blank and
 * at their own size, so the size is fixed in CSS and touch screens get a "dd/mm/yyyy" hint on top.
 * `compact` is the small, fixed-width form used in filter rows.
 */
export default function DateInput({
  className = "",
  compact = false,
  value,
  defaultValue,
  onChange,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { compact?: boolean }) {
  // Uncontrolled boxes (defaultValue) have to remember for themselves whether a date is in them.
  const [typed, setTyped] = useState(() => String(defaultValue ?? ""));
  const empty = !(value ?? typed);

  return (
    <span className={`date-field relative block min-w-0 ${compact ? "w-40" : "w-full"}`} data-empty={empty || undefined}>
      <input
        {...props}
        type="date"
        value={value}
        defaultValue={defaultValue}
        onChange={(e) => {
          setTyped(e.target.value);
          onChange?.(e);
        }}
        className={`input-base date-input ${compact ? "date-input-compact" : ""} ${className}`}
      />
      <span className="date-placeholder" aria-hidden="true">
        dd/mm/yyyy
      </span>
    </span>
  );
}
