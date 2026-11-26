/* Personal field notes are local to the device and are never merged into public data. */
(() => {
  'use strict';
  const prefix = 'xunce:notes:1:';
  const cities = /^[a-z0-9-]+\/[a-z0-9-]+$/;
  const limits = { name: 180, code: 100, price: 100, condition: 300, note: 2000, date: 10 };
  const key = (city, id) => prefix + encodeURIComponent(city) + ':' + encodeURIComponent(id);
  const today = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  function make(tag, text, cls) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  }
  function action(label, click, cls) {
    const b = make('button', label, cls);
    b.type = 'button';
    b.addEventListener('click', click);
    return b;
  }
  function panel(title) {
    document.querySelector('dialog.trip-dialog[open]')?.close();
    const dialog = make('dialog', undefined, 'trip-dialog');
    const wrap = make('div', undefined, 'trip-inner');
    const head = make('div', undefined, 'trip-heading');
    const heading = make('h2', title);
    heading.id = 'trip-dialog-title';
    dialog.setAttribute('aria-labelledby', heading.id);
    const close = action('×', () => dialog.close(), 'trip-close');
    close.setAttribute('aria-label', '关闭对话框');
    head.append(heading, close);
    wrap.append(head);
    dialog.append(wrap);
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.addEventListener('click', (event) => {
      const r = dialog.getBoundingClientRect();
      if (
        event.target === dialog &&
        (event.clientX < r.left ||
          event.clientX > r.right ||
          event.clientY < r.top ||
          event.clientY > r.bottom)
      )
        dialog.close();
    });
    dialog.showModal();
    return { dialog, wrap };
  }
  function status(wrap) {
    const box = make('div', '', 'trip-status');
    box.setAttribute('role', 'status');
    wrap.append(box);
    return (msg) => {
      box.textContent = msg;
    };
  }
  function validRecord(r) {
    if (
      !r ||
      typeof r !== 'object' ||
      !cities.test(r.city) ||
      typeof r.id !== 'string' ||
      !r.id ||
      r.id.length > 180
    )
      return false;
    if (!Array.isArray(r.coordinates) || r.coordinates.length !== 2 || !r.coordinates.every(Number.isFinite))
      return false;
    if (Math.abs(r.coordinates[0]) > 180 || Math.abs(r.coordinates[1]) > 90 || !r.name?.trim?.())
      return false;
    if (!Object.entries(limits).every(([k, n]) => typeof r[k] === 'string' && r[k].length <= n)) return false;
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
      Number.isFinite(Date.parse(r.date)) &&
      new Date(r.date).toISOString().slice(0, 10) === r.date
    );
  }
  function normalize(r) {
    return {
      city: r.city,
      id: r.id,
      coordinates: [...r.coordinates],
      ...Object.fromEntries(Object.keys(limits).map((k) => [k, r[k]])),
    };
  }
  function get(city, id) {
    try {
      const v = JSON.parse(localStorage.getItem(key(city, id)) || 'null');
      return validRecord(v) ? v : null;
    } catch {
      return null;
    }
  }
  function list() {
    const rows = [];
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(prefix)) continue;
        try {
          const v = JSON.parse(localStorage.getItem(k));
          if (validRecord(v) && key(v.city, v.id) === k) rows.push(v);
        } catch {
          /* Skip an unreadable entry without hiding other notes. */
        }
      }
    } catch {
      /* The save and import forms report blocked storage. */
    }
    return rows.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  }
  const changed = () => window.dispatchEvent(new Event('tripnoteschange'));
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key.startsWith(prefix)) changed();
  });
  function points(city) {
    return list()
      .filter((r) => r.city === city && r.id.startsWith('local/'))
      .map((r) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: r.coordinates },
        properties: {
          id: r.id,
          name: r.name,
          name_zh: r.name,
          source: 'local',
          description: r.note,
          access_note: r.condition,
          fee: null,
          charge: r.price || null,
          password: null,
          reports: [],
          sources: [],
        },
      }));
  }
  function field(form, name, label, value, options = {}) {
    const row = make('label', label);
    const input = make(options.long ? 'textarea' : 'input');
    if (options.long) input.rows = 3;
    else input.type = options.type || 'text';
    input.name = name;
    if (options.required) input.required = true;
    if (limits[name]) input.maxLength = limits[name];
    if (options.type === 'number') {
      input.min = options.min;
      input.max = options.max;
      input.step = 'any';
    }
    if (options.placeholder) input.placeholder = options.placeholder;
    input.value = value ?? '';
    row.append(input);
    form.append(row);
    return input;
  }
  function edit(city, place, coords) {
    const prior = get(city, place.id);
    const local = place.id.startsWith('local/');
    const { wrap, dialog } = panel(local && !prior ? '添加厕所' : '记录使用情况');
    wrap.append(
      make(
        'p',
        local
          ? '记录保存在这台设备。请核对名称和地图位置。'
          : (place.name_zh || place.name || '公共厕所') + ' · 仅自己可见',
      ),
    );
    const form = make('form', undefined, 'trip-note-fields');
    wrap.append(form);
    const label = prior?.name || place.name_zh || place.name || '公共厕所';
    if (local) {
      field(form, 'name', '地点名称', prior?.name || place.name || '', { required: true });
      field(form, 'lng', '经度（地图选点）', prior?.coordinates[0] ?? coords[0], {
        type: 'number',
        required: true,
        min: -180,
        max: 180,
      });
      field(form, 'lat', '纬度（地图选点）', prior?.coordinates[1] ?? coords[1], {
        type: 'number',
        required: true,
        min: -90,
        max: 90,
      });
    }
    field(form, 'date', '使用日期', prior?.date || today(), { type: 'date', required: true });
    field(form, 'code', '门禁密码', prior?.code, { placeholder: '保留开头的 0、字母和符号' });
    field(form, 'price', '费用', prior?.price, { placeholder: '例如 免费、€1.50' });
    field(form, 'condition', '进入条件', prior?.condition, {
      placeholder: '例如 凭当天小票、向店员索取二维码',
    });
    field(form, 'note', '备注', prior?.note, { long: true, placeholder: '入口、楼层或当天的使用经历' });
    const bar = make('div', undefined, 'trip-actions');
    const save = make('button', '保存记录', 'trip-primary');
    save.type = 'submit';
    bar.append(save);
    form.append(bar);
    const tell = status(wrap);
    if (prior)
      bar.append(
        action('删除这条记录', () => {
          if (!window.confirm('删除这条本机记录？')) return;
          try {
            localStorage.removeItem(key(city, place.id));
            changed();
            dialog.close();
          } catch {
            tell('浏览器没有允许修改存储。');
          }
        }),
      );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const record = {
        city,
        id: place.id,
        name: local ? String(data.get('name')).trim() : label,
        coordinates: local ? [Number(data.get('lng')), Number(data.get('lat'))] : coords,
      };
      for (const n of ['code', 'price', 'condition', 'note', 'date'])
        record[n] = String(data.get(n) || '').trim();
      if (!validRecord(record)) return tell('请检查日期、位置和地点名称。');
      if (!local && ![record.code, record.price, record.condition, record.note].some(Boolean))
        return tell('请至少填写一项使用情况。');
      try {
        localStorage.setItem(key(city, place.id), JSON.stringify(record));
        changed();
        dialog.close();
      } catch {
        tell('没有保存成功，请检查浏览器存储权限或可用空间。');
      }
    });
  }
  function add(city, coords) {
    const rnd =
      window.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    edit(city, { id: 'local/' + rnd, name: '' }, coords);
  }
  function download(rows) {
    const blob = new Blob(
      [JSON.stringify({ format: 'xunce-notes-v1', records: rows.map(normalize) }, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const link = make('a');
    link.href = url;
    link.download = '寻厕-我的记录-' + today() + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function manage(notice = '') {
    const rows = list();
    const { wrap } = panel('我的记录');
    wrap.append(
      make(
        'p',
        rows.length
          ? '共 ' + rows.length + ' 条，按使用日期排列。'
          : '打开地点详情可记录密码、费用和进入条件，也可在地图上添加地点。',
      ),
    );
    const bar = make('div', undefined, 'trip-actions');
    const file = make('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    bar.append(
      action('导出备份', () => download(list())),
      action('导入备份', () => file.click()),
      file,
    );
    wrap.append(bar);
    const tell = status(wrap);
    if (notice) tell(notice);
    file.addEventListener('change', async () => {
      const selected = file.files[0];
      if (!selected) return;
      const undo = [];
      try {
        if (selected.size > 6_000_000) throw new Error('文件太大。');
        const db = JSON.parse(await selected.text());
        if (
          db.format !== 'xunce-notes-v1' ||
          !Array.isArray(db.records) ||
          db.records.length > 8000 ||
          !db.records.every(validRecord)
        )
          throw new Error('备份格式不受支持。');
        let added = 0,
          skipped = 0;
        for (const r of db.records) {
          const k = key(r.city, r.id);
          if (localStorage.getItem(k) !== null) {
            skipped++;
            continue;
          }
          localStorage.setItem(k, JSON.stringify(normalize(r)));
          undo.push(k);
          added++;
        }
        changed();
        manage('已导入 ' + added + ' 条，保留已有记录 ' + skipped + ' 条。');
      } catch (err) {
        for (const k of undo) {
          try {
            localStorage.removeItem(k);
          } catch {}
        }
        tell('导入失败。' + (err.message || '请检查文件和设备空间。'));
      }
    });
    for (const row of rows) {
      const entry = make('section', undefined, 'trip-note-entry');
      entry.append(
        make('h3', row.name),
        make(
          'p',
          [row.date, row.city, ...(row.code ? ['密码 ' + row.code] : []), row.price, row.condition, row.note]
            .filter(Boolean)
            .join(' · '),
        ),
      );
      const url = new URL(location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('city', row.city);
      url.searchParams.set('toilet', row.id);
      const open = make('a', '在地图上查看', 'trip-link');
      open.href = url.href;
      const tools = make('div', undefined, 'trip-actions');
      tools.append(
        open,
        action('编辑', () => edit(row.city, { id: row.id, name: row.name }, row.coordinates)),
      );
      entry.append(tools);
      wrap.append(entry);
    }
  }
  window.TripDialog = { panel, make, action, status };
  window.TripNotes = { get, list, points, edit, add, manage };
})();
