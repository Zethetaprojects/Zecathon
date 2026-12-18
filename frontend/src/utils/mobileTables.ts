// On phones, wide data tables become one card per row (styles/site.css, "table.m-cards").
// Each cell needs its column's name to show next to the value, so this copies the header text
// into data-label on every cell of a table marked `m-cards`, and keeps it in step as React
// re-renders. Mark a table with className="m-cards ..."; nothing else is needed.

function label(table: HTMLTableElement) {
  const heads = Array.from(table.tHead?.rows[0]?.cells ?? []).map((th) => (th.textContent ?? '').trim());
  if (!heads.length) return;
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      for (const cell of Array.from(row.cells)) {
        const text = cell.colSpan > 1 ? '' : heads[col] ?? '';
        if (cell.getAttribute('data-label') !== text) cell.setAttribute('data-label', text);
        col += cell.colSpan;
      }
    }
  }
}

export function startMobileTables() {
  let queued = false;
  const run = () => {
    queued = false;
    document.querySelectorAll<HTMLTableElement>('table.m-cards').forEach(label);
  };
  const observer = new MutationObserver(() => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(run);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  run();
}
