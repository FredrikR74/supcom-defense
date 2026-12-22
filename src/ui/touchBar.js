/**
 * Knapparna som ersätter tangentbordet på pekskärm (syns bara med klassen
 * `touch` på body):
 * - uppe till höger: paus, hastighet och panelen med svårighetsgrad, spara och ljud
 * - ovanför panelen: hela armén, eller för en markering assistera/samlingspunkt,
 *   köa (Shift) och avmarkera
 * - medan en byggnad placeras: Build, Row (en rad) och Cancel
 * All text är på engelska.
 */
export function createTouchBar(el, { onPause, onSpeed, onPanel, onArmy, onContext, onQueue, onDeselect, onBuild, onRow, onCancel }) {
  const group = (name) => {
    const g = document.createElement('div');
    g.className = `tb-group ${name}`;
    el.appendChild(g);
    return g;
  };
  const button = (parent, text, label, onClick, cls = '') => {
    const b = document.createElement('button');
    b.className = `tb ${cls}`;
    b.textContent = text;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => { b.blur(); onClick(); });
    parent.appendChild(b);
    return b;
  };
  const set = (b, { text, on, hidden, disabled }) => {
    if (text !== undefined && b.textContent !== text) b.textContent = text;
    if (on !== undefined) b.classList.toggle('tb-on', on);
    if (hidden !== undefined) b.hidden = hidden;
    if (disabled !== undefined) b.disabled = disabled;
  };

  const top = group('tb-top');
  const pause = button(top, '❚❚', 'Pause', onPause);
  const speed = button(top, '1×', 'Game speed', onSpeed);
  const panel = button(top, '☰', 'Game menu', onPanel);

  const status = document.createElement('div');
  status.className = 'tb-status';
  el.appendChild(status);

  const actions = group('tb-actions');
  const army = button(actions, 'Army', 'Select all combat units', onArmy);
  const context = button(actions, 'Assist', 'Assist or repair', onContext);
  const queue = button(actions, 'Queue', 'Queue orders', onQueue);
  const deselect = button(actions, '✕', 'Deselect', onDeselect);

  const place = group('tb-place');
  const reason = document.createElement('span');
  reason.className = 'tb-reason';
  place.appendChild(reason);
  button(place, 'Cancel', 'Cancel building', onCancel);
  const row = button(place, 'Row', 'Build a row', onRow);
  const build = button(place, 'Build', 'Build here', onBuild, 'tb-main');

  return {
    /** `selected`: { units, factories, others } (antal), `placement`: { ok, reason, count } eller null. */
    update({ paused, speedText, panelOpen, selected, mode, queueing, rowing, placement, hasArmy, statusText }) {
      if (status.textContent !== statusText) status.textContent = statusText;
      set(pause, { text: paused ? '▶' : '❚❚', on: paused });
      set(speed, { text: speedText });
      set(panel, { on: panelOpen });
      const any = selected.units + selected.factories + selected.others > 0;
      actions.hidden = Boolean(placement);
      set(army, { hidden: any || !hasArmy });
      set(context, { hidden: selected.units + selected.factories === 0, text: selected.units ? 'Assist' : 'Rally', on: mode === 'context' });
      set(queue, { hidden: selected.units + selected.factories === 0, text: selected.units ? 'Queue' : '×5', on: queueing });
      set(deselect, { hidden: !any });
      place.hidden = !placement;
      if (!placement) return;
      set(row, { on: rowing });
      set(build, { text: placement.count > 1 ? `Build ${placement.count}` : 'Build', disabled: !placement.ok });
      const text = placement.reason ?? (rowing ? 'Drag to stretch the row' : 'Drag to move');
      if (reason.textContent !== text) reason.textContent = text;
      reason.classList.toggle('tb-bad', Boolean(placement.reason));
    },
  };
}
