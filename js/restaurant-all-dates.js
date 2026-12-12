export function enableAllDates(button, from, to, getRows, render, filters = []) {
  button.disabled = false;
  button.onclick = () => {
    let first = '', last = '';
    for (const row of getRows()) {
      if (!row?.date || row.cancelled_at) continue;
      if (!first || row.date < first) first = row.date;
      if (row.date > last) last = row.date;
    }
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
    from.value = first || today;
    to.value = last || today;
    for (const filter of filters) filter.value = '';
    render();
  };
}
