"use client";
// Search box with job-title suggestions (D-055). ARIA 1.2 combobox: arrow keys move, Enter picks,
// Escape closes. Picking a suggestion fills the box and submits its form. Works without
// JavaScript as a plain text input. The list is fixed to the viewport and lined up under the
// nearest ancestor marked `data-suggest-anchor` (the whole search bar), so a card with
// overflow: hidden around the search box can't crop it.
import * as React from "react";

type Suggestion = { label: string; count: number };

export function SearchSuggest({
  id,
  name = "q",
  defaultValue = "",
  placeholder,
  className,
}: {
  id: string;
  name?: string;
  defaultValue?: string;
  placeholder?: string;
  className?: string;
}) {
  const [value, setValue] = React.useState(defaultValue);
  const [items, setItems] = React.useState<Suggestion[]>([]);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listId = `${id}-suggestions`;
  const typed = React.useRef(false);
  const [box, setBox] = React.useState<{ top: number; left: number; width: number } | null>(null);

  React.useEffect(() => {
    const q = value.trim();
    if (!typed.current || q.length < 2) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search-suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        if (!res.ok) return;
        const body = (await res.json()) as { suggestions?: Suggestion[] };
        setItems(body.suggestions ?? []);
        setActive(-1);
        setOpen(true);
      } catch {
        // aborted or offline: keep the plain input working
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value]);

  const choose = (s: Suggestion) => {
    setValue(s.label);
    setOpen(false);
    typed.current = false;
    const input = inputRef.current;
    if (input) {
      input.value = s.label; // the form reads the DOM value on submit
      input.form?.requestSubmit();
    }
  };

  const showList = open && items.length > 0;

  // Keep the list under the search bar while it is open (scroll, resize, layout shifts).
  React.useLayoutEffect(() => {
    if (!showList) return;
    const place = () => {
      const input = inputRef.current;
      const anchor = (input?.closest("[data-suggest-anchor]") as HTMLElement | null) ?? input;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      setBox({ top: r.bottom + 8, left: r.left, width: r.width });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [showList]);

  return (
    <div className="min-w-0 flex-1">
      <input
        ref={inputRef}
        id={id}
        name={name}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        className={className}
        onChange={(e) => {
          typed.current = true;
          setValue(e.target.value);
        }}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!showList) {
            if (e.key === "ArrowDown" && items.length) {
              setOpen(true);
              e.preventDefault();
            }
            return;
          }
          if (e.key === "ArrowDown") {
            setActive((a) => (a + 1) % items.length);
            e.preventDefault();
          } else if (e.key === "ArrowUp") {
            setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
            e.preventDefault();
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            choose(items[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
            e.preventDefault();
          }
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Suggested job titles"
        hidden={!showList}
        style={box ? { top: box.top, left: box.left, width: box.width } : undefined}
        className="border-border bg-card fixed z-40 max-h-80 overflow-auto rounded-xl border p-1 text-left shadow-lg"
      >
        {items.map((s, i) => (
          <li
            key={s.label}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(s)}
            onMouseEnter={() => setActive(i)}
            className={`text-foreground flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${
              i === active ? "bg-primary/10" : ""
            }`}
          >
            <span className="truncate">{s.label}</span>
            {s.count > 0 && (
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {s.count} open {s.count === 1 ? "role" : "roles"}
              </span>
            )}
          </li>
        ))}
      </ul>
      <span className="sr-only" aria-live="polite">
        {showList ? `${items.length} suggestions. Use the up and down arrows to choose.` : ""}
      </span>
    </div>
  );
}
