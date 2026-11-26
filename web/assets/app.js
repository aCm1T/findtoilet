/* Chinese travel map. All public records are read-only. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const paths = {
    book: 'M4 4h6a3 3 0 0 1 2 1 3 3 0 0 1 2-1h6v15h-6a3 3 0 0 0-2 1 3 3 0 0 0-2-1H4ZM12 5v14',
    settings: 'M4 7h8m4 0h4M4 17h3m4 0h9M14 4v6M9 14v6',
    globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c-5 6-5 12 0 18 5-6 5-12 0-18Z',
    'chevron-down': 'm7 10 5 5 5-5',
    search: 'M15.7 15.7 21 21M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
    locate:
      'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 2v3m0 14v3M2 12h3m14 0h3m-8 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1',
    map: 'm3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2ZM9 3v15m6-12v15',
    close: 'm6 6 12 12M18 6 6 18',
    check: 'm5 12 4 4L19 6',
    bookmark: 'M6 3h12v18l-6-4-6 4Z',
    pin: 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    'pin-add':
      'M15 18c-1.5 1.8-3 3-3 3S5 15 5 10a7 7 0 0 1 13-3m-4 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm5 1v7m-3.5-3.5h7',
    key: 'M15 9a4 4 0 1 1 4 4h-2l-6 6H7v-4l6-6Z',
    note: 'M4 5h10m-10 0v15h15v-9M10 14l1-4 7-7 3 3-7 7Z',
    navigation: 'm3 10 18-7-7 18-2-9Z',
    more: 'M5 12h.1M12 12h.1M19 12h.1',
  };
  const svg = (name) =>
    `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.pin}"/></svg>`;
  const icon = (name) => `<i data-icon="${name}" aria-hidden="true">${svg(name)}</i>`;
  document.querySelectorAll('i[data-icon]').forEach((i) => {
    i.innerHTML = svg(i.dataset.icon);
  });
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const normalize = (s) =>
    String(s ?? '')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .trim();
  const zname = (v) => v?.names?.zh || v?.name_zh || v?.name || '';
  const fmt = (n) => new Intl.NumberFormat('zh-CN').format(n);
  const validURL = (val) => {
    try {
      const url = new URL(val);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  };
  const extLink = (val, label, css = '') => {
    const href = validURL(val);
    return href
      ? `<a class="${css}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`
      : '';
  };
  const options = [
    ['free', '免费'],
    ['customers', '限顾客'],
    ['code', '历史门禁'],
    ['wheel', '无障碍'],
    ['saved', '已收藏'],
    ['notes', '有我记录'],
  ];
  const extra = [
    ['closed', '含暂闭'],
    ['uncertain', '含位置待核'],
    ['restricted', '含非公众点位'],
  ];
  const names = new Map([...options, ...extra]);
  const state = {
    cities: [],
    city: null,
    features: [],
    publicFeatures: [],
    index: new Map(),
    visible: [],
    selected: null,
    query: '',
    filters: new Set(),
    expanded: false,
    page: 45,
    position: null,
    distances: new Map(),
    searchKeys: new Map(),
    favorites: new Set(),
    busy: false,
    cityFromCache: false,
  };
  const favoriteKey = (id) => `${state.city?.key}|${id}`;
  const privatePoint = (p) => String(p.id).startsWith('local/');
  const hardRestricted = (p) => ['no', 'private', 'private_for_students'].includes(p.access);
  const hasCode = (p) => !!p.password || (p.reports || []).some((r) => r.code);
  const hasCustomers = (p) =>
    p.access === 'customers' ||
    (!hardRestricted(p) && /限顾客|仅顾客|顾客专用|需消费|凭小票|验小票|当天小票/.test(p.access_note || ''));
  const feeCache = new WeakMap();
  function feeInfo(p) {
    if (feeCache.has(p)) return feeCache.get(p);
    let charge = String(p.charge ?? '').trim();
    if (/^(true|false|yes|unknown|possibly|n\/?a|\.)$/i.test(charge) || /�|(?:am|pm)\b/i.test(charge))
      charge = '';
    const value = charge.match(/^[€£$]?\s*(\d+(?:[.,]\d+)?)(?=\s|[€£$]|p\b|eur|czk|huf|ft|$)/i);
    const amount = value ? Number(value[1].replace(',', '.')) : null;
    const explicitFree = /^(free|no charge|zero|免费)$/i.test(charge) || amount === 0;
    const localFree = privatePoint(p) && explicitFree;
    let result = { style: 'unknown', text: charge ? `金额记录 · ${charge}` : '费用未知' };
    if ((p.fee === 'no' && amount > 0) || (p.fee === 'yes' && explicitFree)) {
      result = { style: 'unknown', text: `费用待核 · 金额记录 ${charge}` };
    } else if (p.fee === 'no' || localFree) {
      result = { style: 'free', text: '免费' };
    } else if (p.fee === 'yes') {
      result = { style: 'paid', text: charge ? `收费 · ${charge}` : '收费 · 金额待核' };
    }
    feeCache.set(p, result);
    return result;
  }
  const feeClass = (p) => feeInfo(p).style;
  const feeText = (p) => feeInfo(p).text;
  const own = (p) => window.TripNotes?.get?.(state.city?.key, p.id) || null;
  const pointName = (p) =>
    p.name_zh || p.name || (hasCustomers(p) ? '顾客卫生间' : hardRestricted(p) ? '受限卫生间' : '卫生间');
  const accessNames = {
    customers: '限顾客使用',
    private: '私人设施',
    no: '禁止公众进入',
    permit: '需要许可',
    key: '需要钥匙',
    centralkey: '需要专用钥匙',
    permissive: '经许可开放',
    yes: '向公众开放',
    visitors: '限访客使用',
    university: '限校内使用',
    private_for_students: '仅向本校学生开放',
    disabled: '限符合条件的使用者',
    restricted: '限制进入',
    unknown: '条件待核',
    discouraged: '不建议公众进入',
  };
  const accessText = (p) =>
    [accessNames[p.access] || (p.access ? `进入条件 · ${p.access}` : ''), p.access_note]
      .filter((s, i, a) => s && a.indexOf(s) === i)
      .join(' · ');
  const distance = (a, b) => {
    const rad = Math.PI / 180;
    const d =
      Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
      Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(Math.min(1, d)));
  };
  const displayDistance = (d) =>
    d < 1000 ? `${Math.round(d)} 米` : `${(d / 1000).toFixed(d < 10000 ? 1 : 0)} 公里`;
  const tag = (s, c = '') => `<span class="tag ${c}">${esc(s)}</span>`;
  function tags(p) {
    const items = [tag(feeText(p), feeClass(p))];
    if (p.status === 'closed') items.push(tag('暂停开放', 'closed'));
    if (p.location_unverified) items.push(tag('位置待核', 'warn'));
    if (p.status === 'uncertain') items.push(tag('开放情况待核', 'warn'));
    if (hasCustomers(p)) items.push(tag('限顾客', 'warn'));
    else if (p.access && !['yes', 'unknown'].includes(p.access))
      items.push(tag(accessNames[p.access] || '进入受限', 'warn'));
    if (hasCode(p)) items.push(tag('历史门禁'));
    if (p.wheelchair === 'yes') items.push(tag('无障碍'));
    if (privatePoint(p)) items.push(tag('自建点'));
    return items.join('');
  }
  let tileLayer,
    detachFallback,
    map,
    cluster,
    positionMarker,
    markers = new Map(),
    serial = 0,
    toastTimer,
    tileFailures = 0,
    tileTimer,
    returnFocus = null;
  try {
    const saved = JSON.parse(localStorage.getItem('trip-map-favorites') || '[]');
    if (Array.isArray(saved)) state.favorites = new Set(saved);
  } catch {
    /* Storage may be disabled for local files. */
  }
  function toast(text) {
    clearTimeout(toastTimer);
    $('app-status').textContent = text;
    $('app-status').hidden = false;
    toastTimer = setTimeout(() => {
      $('app-status').hidden = true;
    }, 4500);
  }
  function changeUrl() {
    try {
      const u = new URL(location.href);
      u.searchParams.set('city', state.city.key);
      if (state.selected) u.searchParams.set('toilet', state.selected);
      else u.searchParams.delete('toilet');
      history.replaceState(null, '', u);
    } catch {
      /* File viewers may restrict history. */
    }
  }
  function mapNotice(text = '') {
    const el = $('tile-notice');
    el.textContent = text;
    el.hidden = !text;
  }
  function tileCheck() {
    if (window.TripMapFallback) return;
    clearTimeout(tileTimer);
    tileTimer = setTimeout(() => {
      const tiles = [...$('trip-map').querySelectorAll('.leaflet-tile')];
      const loaded = tiles.filter((t) => t.complete && t.naturalWidth > 0).length;
      if (!navigator.onLine || (tileFailures && loaded < Math.max(1, tiles.length * 0.4)))
        mapNotice('街道底图未载入，可继续查看点位和列表。');
      else if (loaded) mapNotice();
    }, 350);
  }
  function initMap() {
    if (!window.L) {
      mapNotice('地图组件未载入，仍可使用点位列表。');
      if (matchMedia('(max-width:760px)').matches) setView('list');
      return;
    }
    map = L.map('trip-map', { minZoom: 2, maxZoom: 19, zoomControl: false, attributionControl: true }).setView([48.8566, 2.3522], 13);
    L.control.zoom({ position: 'bottomright', zoomInTitle: '放大', zoomOutTitle: '缩小' }).addTo(map);
    const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    });
    if (location.protocol !== 'file:' && !window.TripEmbedded) layer.addTo(map);
    else map.attributionControl.addAttribution(layer.options.attribution);
    tileLayer = layer;
    layer.on('loading', () => {
      tileFailures = 0;
    });
    layer.on('tileerror', () => {
      tileFailures++;
      tileCheck();
    });
    layer.on('tileload load', tileCheck);
    cluster = L.markerClusterGroup
      ? L.markerClusterGroup({
          maxClusterRadius: 57,
          showCoverageOnHover: false,
          animate: false,
          iconCreateFunction: (c) =>
            L.divIcon({
              className: 'trip-cluster',
              html: `<span>${c.getChildCount()}</span>`,
              iconSize: [39, 39],
            }),
        })
      : L.layerGroup();
    cluster.addTo(map);
    window.addEventListener('offline', () => {
      if (!window.TripMapFallback) mapNotice('当前离线，可继续查看点位和列表。');
    });
    window.addEventListener('online', () => {
      layer.redraw();
      tileCheck();
    });
    if (!navigator.onLine && !window.TripMapFallback) mapNotice('当前离线，可继续查看点位和列表。');
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('trip-map'));
  }
  function markerIcon(p) {
    const current = state.selected === p.id ? ' current' : '';
    return L.divIcon({
      className: 'trip-marker',
      iconSize: [29, 29],
      iconAnchor: [12, 29],
      html: `<span class="trip-pin ${feeClass(p)}${current}"><b>${hasCode(p) ? '码' : 'WC'}</b></span>`,
    });
  }
  function renderMap() {
    if (!map) return;
    cluster.clearLayers();
    markers = new Map();
    const items = [];
    for (const f of state.visible) {
      const p = f.properties;
      if (p.location_unverified) continue;
      const [lng, lat] = f.geometry.coordinates;
      const m = L.marker([lat, lng], {
        icon: markerIcon(p),
        title: pointName(p),
        alt: pointName(p),
        keyboard: true,
      });
      m.on('click', () => openPlace(p.id, false));
      markers.set(p.id, m);
      items.push(m);
    }
    if (cluster.addLayers) cluster.addLayers(items);
    else items.forEach((m) => cluster.addLayer(m));
  }
  function setView(view) {
    $('workspace').dataset.view = view;
    $('view-toggle').innerHTML =
      icon(view === 'list' ? 'map' : 'list') +
      `<span>${view === 'list' ? '查看地图' : `查看列表${state.visible.length ? ' · ' + fmt(state.visible.length) : ''}`}</span>`;
    if (map) requestAnimationFrame(() => map.invalidateSize({ pan: false }));
  }
  function rebuildData() {
    const extraPoints = window.TripNotes?.points?.(state.city.key) || [];
    state.features = [...state.publicFeatures, ...extraPoints].filter(
      (f) =>
        f.properties?.id &&
        Array.isArray(f.geometry?.coordinates) &&
        f.geometry.coordinates.length === 2 &&
        f.geometry.coordinates.every(Number.isFinite),
    );
    state.index = new Map(state.features.map((f) => [f.properties.id, f]));
    state.searchKeys = new Map();
    state.distances = new Map();
    const center = [state.city.center[1], state.city.center[0]];
    for (const f of state.features) {
      const p = f.properties;
      const note = own(p);
      state.searchKeys.set(
        p.id,
        normalize(
          [
            p.name_zh,
            p.name,
            p.address,
            p.description,
            p.access_note,
            p.operator,
            p.password,
            p.charge,
            ...(p.reports || []).flatMap((r) => [r.code, r.note]),
            note?.code,
            note?.condition,
            note?.note,
            note?.price,
          ]
            .filter(Boolean)
            .join(' '),
        ),
      );
      state.distances.set(p.id, distance(state.position || center, f.geometry.coordinates));
    }
  }
  function includePoint(p) {
    const s = state.filters;
    if (p.status === 'closed' && !s.has('closed')) return false;
    if (p.location_unverified && !s.has('uncertain')) return false;
    if (hardRestricted(p) && !s.has('restricted')) return false;
    if (s.has('free') && feeClass(p) !== 'free') return false;
    if (s.has('customers') && !hasCustomers(p)) return false;
    if (s.has('code') && !hasCode(p)) return false;
    if (s.has('wheel') && p.wheelchair !== 'yes') return false;
    if (s.has('saved') && !state.favorites.has(favoriteKey(p.id))) return false;
    if (s.has('notes') && !own(p) && !privatePoint(p)) return false;
    const text = state.searchKeys.get(p.id) || '';
    return state.query.split(/\s+/).every((term) => text.includes(term));
  }
  function showList() {
    $('results').innerHTML = state.visible
      .slice(0, state.page)
      .map((f) => {
        const p = f.properties;
        const subtitle = p.address || (p.name_zh && p.name !== p.name_zh ? p.name : '');
        const dist =
          state.position && !p.location_unverified ? displayDistance(state.distances.get(p.id)) : '';
        const cellIcon = state.favorites.has(favoriteKey(p.id)) ? 'bookmark' : hasCode(p) ? 'key' : 'pin';
        return `<button type="button" data-point="${esc(p.id)}" class="result${state.selected === p.id ? ' selected' : ''}"><span class="place-icon ${feeClass(p)}">${icon(cellIcon)}</span><span class="result-copy"><strong class="result-name">${esc(pointName(p))}</strong>${subtitle ? `<span class="place-address">${esc(subtitle)}</span>` : ''}<span class="tags">${tags(p)}</span></span><span class="result-distance">${esc(dist)}</span></button>`;
      })
      .join('');
    if (state.visible.length > state.page)
      $('results').insertAdjacentHTML(
        'beforeend',
        `<button class="page-btn" data-more>查看更多 · 还剩 ${fmt(state.visible.length - state.page)} 处</button>`,
      );
    if (!state.visible.length)
      $('results').innerHTML =
        `<div class="empty"><strong>${state.features.length ? '没有匹配的点位' : '这座城市暂无点位'}</strong><span>${state.filters.has('notes') ? '在点位详情里选择「记一条」，即可在这里找到。' : state.filters.has('saved') ? '在点位详情里点收藏，即可在这里找到。' : '可以换个关键词、调整筛选或切换城市。'}</span><button class="soft-btn" data-reset>重置搜索与筛选</button></div>`;
    $('sort-label').textContent =
      (state.position ? '按直线距离' : '按市中心距离') + (state.cityFromCache ? ' · 本机缓存' : '');
    $('result-count').textContent = `${fmt(state.visible.length)} 处厕所`;
    const hasFilter = state.filters.size > 0 || !!state.query;
    $('clear-filters').hidden = !hasFilter;
    setView($('workspace').dataset.view);
  }
  function renderFilters() {
    const chip = ([key, text]) =>
      `<button class="chip" data-filter="${key}" aria-pressed="${state.filters.has(key)}">${esc(text)}</button>`;
    const hasExtra = extra.some(([k]) => state.filters.has(k));
    $('filters').innerHTML =
      options.map(chip).join('') +
      `<button class="chip" data-toggle-more aria-expanded="${state.expanded}">更多${hasExtra ? ' •' : ''}</button>` +
      (state.expanded ? `<div class="filter-more">${extra.map(chip).join('')}</div>` : '');
  }
  function refresh(reset = true) {
    state.visible = state.features
      .filter((f) => includePoint(f.properties))
      .sort((a, b) => state.distances.get(a.properties.id) - state.distances.get(b.properties.id));
    if (reset) {
      state.page = 45;
      $('results').scrollTop = 0;
    }
    if (state.selected && !state.visible.some((f) => f.properties.id === state.selected)) closePlace(false);
    renderFilters();
    showList();
    renderMap();
  }
  function reset() {
    state.query = '';
    state.filters.clear();
    state.expanded = false;
    $('place-search').value = '';
    refresh();
  }
  function fact(label, value) {
    return value ? `<div class="fact"><span>${esc(label)}</span><span>${esc(value)}</span></div>` : '';
  }
  function reportHTML(p) {
    const reports = [...(p.reports || [])];
    if (p.password && !reports.some((r) => r.code === p.password))
      reports.push({
        kind: 'reported',
        code: p.password,
        date: p.code_confirmed_at,
        note: '仓库收录的历史记录。',
      });
    const labels = {
      success: '曾有游客成功使用',
      failure: '有游客报告失效',
      reported: '游客报告',
      condition: '使用条件',
      conflict: '来源有分歧',
    };
    if (!reports.length) return '';
    return `<section class="detail-section"><h3>社区记录</h3>${reports.map((r) => `<div class="report-item"><div class="report-caption">${esc(r.date || '报告日期未知')} · ${esc(labels[r.kind] || '社区记录')}</div>${r.code ? `<div class="report-code">${esc(r.code)}</div>` : ''}${r.note ? `<p>${esc(r.note)}</p>` : ''}${extLink(r.url, '查看原文')}</div>`).join('')}</section>`;
  }
  function correctionLink(p) {
    if (privatePoint(p)) return '';
    const url = new URL('https://github.com/aCm1T/findtoilet/issues/new');
    url.searchParams.set('title', `地点勘误 · ${zname(state.city)} · ${pointName(p)}`);
    url.searchParams.set(
      'body',
      [
        `城市：${state.city.key}`,
        `公开点位 ID：${p.id}`,
        `名称：${pointName(p)}`,
        '',
        '现场日期：',
        '看到的情况：',
        '可核查的来源：',
      ].join('\n'),
    );
    return `<section class="detail-section source-links">${extLink(url.href, '提交公开勘误')}<span class="detail-sub">在 GitHub 提交，经审核后更新。</span></section>`;
  }
  function showDetail() {
    const f = state.index.get(state.selected);
    if (!f) return;
    const p = f.properties,
      [lng, lat] = f.geometry.coordinates;
    const note = own(p);
    const saved = state.favorites.has(favoriteKey(p.id));
    const url = `${lat},${lng}`;
    const sources = [...(p.sources || [])];
    if (!sources.length && /^(node|way|relation)\/\d+$/.test(p.id))
      sources.push({ label: 'OpenStreetMap 点位', url: `https://www.openstreetmap.org/${p.id}` });
    const urls = sources
      .map((s) => extLink(s.url, s.label || '来源'))
      .filter(Boolean)
      .join(' ');
    const original = p.name_zh && p.name !== p.name_zh ? p.name : '';
    const noteBody = note
      ? `<div class="note-preview">${fact('门禁', note.code)}${fact('费用', note.price)}${fact('条件', note.condition)}${fact('备注', note.note)}${fact('记录日期', note.date)}</div>`
      : '';
    const el = $('place-details');
    el.innerHTML = `<div class="detail-top"><div class="detail-title"><h2>${esc(pointName(p))}</h2>${original ? `<div class="detail-sub">${esc(original)}</div>` : ''}</div><div class="detail-icons"><button class="icon-btn" data-favorite aria-pressed="${saved}" aria-label="${saved ? '取消收藏' : '收藏此处'}" title="${saved ? '取消收藏' : '收藏此处'}">${icon('bookmark')}</button><button class="icon-btn" data-close aria-label="关闭点位详情">${icon('close')}</button></div></div><div class="tags">${tags(p)}</div>
    <div class="detail-actions"><button class="primary" data-note>${icon('note')}${note ? '编辑我的记录' : '记一条'}</button>${!p.location_unverified ? extLink(`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${url}`, 'Google 导航') + extLink(`https://maps.apple.com/?daddr=${url}&dirflg=w`, '苹果导航') : ''}</div>
    <section class="detail-section"><h3>到访信息</h3>${fact('地址', p.address)}${fact('使用条件', accessText(p) || '具体进入条件待核')}${fact('费用', feeText(p))}${fact('开放时间', p.opening_hours)}${fact('无障碍', p.wheelchair === 'yes' ? '可使用' : p.wheelchair === 'no' ? '未提供无障碍设施' : p.wheelchair === 'limited' ? '有限支持' : '')}${fact('运营方', p.operator)}${fact('备注', p.description && p.description !== p.access_note ? p.description : '')}${p.location_unverified ? fact('位置', '同名门店或具体入口尚待核实，暂不提供导航。') : fact('坐标', `${lat.toFixed(5)}, ${lng.toFixed(5)}`)}</section>
    ${noteBody ? `<section class="detail-section"><h3>我的记录</h3>${noteBody}</section>` : ''}${reportHTML(p)}${urls || p.source === 'xhs' || p.reviewed_at ? `<section class="detail-section source-links"><h3>信息来源</h3>${fact('资料核对', p.reviewed_at)}${urls || (p.source === 'xhs' ? '小红书社区，原帖链接待补。' : '')}</section>` : ''}${correctionLink(p)}`;
    el.hidden = false;
    $('workspace').classList.add('detail-open');
  }
  function closePlace(restore = true) {
    const prev = state.selected;
    state.selected = null;
    $('place-details').hidden = true;
    $('workspace').classList.remove('detail-open');
    if (prev && markers.has(prev)) {
      const p = state.index.get(prev)?.properties;
      if (p) markers.get(prev).setIcon(markerIcon(p));
    }
    if (state.city) changeUrl();
    if (restore && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }
  function openPlace(id, pan = true) {
    const f = state.index.get(id);
    if (!f) return;
    const old = state.selected;
    state.selected = id;
    const p = f.properties;
    if (old && markers.has(old)) markers.get(old).setIcon(markerIcon(state.index.get(old).properties));
    if (markers.has(id)) markers.get(id).setIcon(markerIcon(p));
    returnFocus = document.activeElement;
    setView('map');
    if (map && !p.location_unverified && pan) {
      const [lng, lat] = f.geometry.coordinates;
      map.invalidateSize({ pan: false });
      map.setView([lat, lng], 17, { animate: false });
      if (!matchMedia('(max-width:760px)').matches && $('trip-map').clientWidth > 600)
        map.panBy([120, 0], { animate: false });
    }
    $('results')
      .querySelectorAll('.selected')
      .forEach((b) => b.classList.remove('selected'));
    for (const row of $('results').querySelectorAll('[data-point]'))
      if (row.dataset.point === id) row.classList.add('selected');
    showDetail();
    $('place-details').scrollTop = 0;
    if (map && !p.location_unverified && matchMedia('(max-width:760px)').matches) {
      const mapRect = $('trip-map').getBoundingClientRect();
      const clearHeight = $('place-details').getBoundingClientRect().top - mapRect.top;
      if (clearHeight > 45) {
        const [lng, lat] = f.geometry.coordinates;
        map.panInside([lat, lng], {
          paddingTopLeft: [16, 20],
          paddingBottomRight: [16, Math.max(15, mapRect.height - clearHeight + 12)],
          animate: false,
        });
      }
    }
    changeUrl();
  }
  async function loadCity(key, selected = null) {
    const city = state.cities.find((c) => c.key === key);
    if (!city) {
      toast('这个城市尚未收录。');
      return false;
    }
    const token = ++serial;
    state.busy = true;
    closePlace(false);
    state.city = city;
    state.publicFeatures = [];
    state.features = [];
    state.index.clear();
    state.visible = [];
    state.query = '';
    state.filters.clear();
    state.expanded = false;
    $('place-search').value = '';
    $('city-label').textContent = zname(city);
    $('country-label').textContent = zname(city.country);
    $('result-count').textContent = '读取点位…';
    $('sort-label').textContent = '';
    $('results').innerHTML = '';
    $('clear-filters').hidden = true;
    renderFilters();
    if (cluster) cluster.clearLayers();
    markers = new Map();
    if (map) {
      if (typeof detachFallback === 'function') detachFallback();
      map.setView(city.center, city.zoom || 13, { animate: false });
      detachFallback = window.TripMapFallback?.attach(map, key, tileLayer);
    }
    document.title = `${zname(city)} · 寻厕`;
    try {
      const embedded = window.TripEmbedded?.cities?.[key];
      let fromCache = false;
      const data =
        embedded ||
        (await getJSON(`../${city.data}`, () => {
          fromCache = true;
        }));
      if (token !== serial) return false;
      state.cityFromCache = fromCache;
      if (!Array.isArray(data.features)) throw new Error('缺少城市点位数据');
      state.publicFeatures = data.features;
      rebuildData();
      if (selected && state.index.has(selected)) {
        const p = state.index.get(selected).properties;
        if (p.status === 'closed') state.filters.add('closed');
        if (p.location_unverified) state.filters.add('uncertain');
        if (hardRestricted(p)) state.filters.add('restricted');
        state.expanded = state.filters.size > 0;
      }
      refresh();
      if (fromCache) toast('已显示本机缓存的城市资料');
      if (selected && state.index.has(selected)) openPlace(selected);
      else {
        changeUrl();
        if (selected) toast('未找到链接对应的点位。');
      }
      window.dispatchEvent(new CustomEvent('tripcitychange', { detail: { key, name: zname(city) } }));
      return true;
    } catch (error) {
      if (token !== serial) return false;
      $('result-count').textContent = '城市数据未载入';
      $('results').innerHTML =
        '<div class="empty"><strong>暂时无法打开这座城市</strong><span>请检查网络，或打开已下载的离线城市。</span><button class="soft-btn" data-retry>重新载入</button></div>';
      if (matchMedia('(max-width:760px)').matches) setView('list');
      toast('城市数据读取失败。');
      return false;
    } finally {
      if (token === serial) state.busy = false;
    }
  }
  async function getJSON(url, onCached) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (r.headers.get('X-Xunce-Data') === 'cached') onCached?.();
    return r.json();
  }
  function renderCities() {
    const search = normalize($('city-search').value);
    const groups = new Map();
    for (const c of state.cities) {
      if (!normalize([c.name, zname(c), c.country.name, zname(c.country), c.key].join(' ')).includes(search))
        continue;
      const label = zname(c.country);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(c);
    }
    $('city-options').innerHTML =
      [...groups.entries()]
        .map(
          ([name, cities]) =>
            `<section><h3>${esc(name)}</h3>${cities.map((c) => `<button class="city-option${c.key === state.city?.key ? ' current' : ''}" data-city="${esc(c.key)}"><strong>${esc(zname(c))}</strong><small>${esc(c.name)}</small>${c.key === state.city?.key ? icon('check') : ''}</button>`).join('')}</section>`,
        )
        .join('') || '<div class="empty">没有找到这座城市</div>';
  }
  function launchCityDialog() {
    $('city-search').value = '';
    renderCities();
    $('city-dialog').showModal();
    $('city-search').focus();
  }
  async function nearby() {
    if (!navigator.geolocation) {
      toast('此浏览器未提供定位，可在地图中切换城市。');
      return;
    }
    $('locate').disabled = $('mobile-locate').disabled = true;
    toast('正在获取当前位置…');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const here = [pos.coords.longitude, pos.coords.latitude];
          const match = [...state.cities].sort(
            (a, b) => distance(here, [a.center[1], a.center[0]]) - distance(here, [b.center[1], b.center[0]]),
          )[0];
          if (!match || distance(here, [match.center[1], match.center[0]]) > 60000) {
            toast('当前位置附近没有收录城市，可手动选择目的地。');
            return;
          }
          state.position = here;
          if (state.city?.key !== match.key) {
            if (!(await loadCity(match.key))) return;
          } else {
            rebuildData();
            refresh();
          }
          if (map) {
            if (positionMarker) map.removeLayer(positionMarker);
            positionMarker = L.circleMarker([here[1], here[0]], {
              radius: 7,
              color: 'white',
              weight: 3,
              fillColor: '#276bba',
              fillOpacity: 1,
            })
              .bindTooltip('我的位置')
              .addTo(map);
            map.setView([here[1], here[0]], 15, { animate: false });
          }
          toast(`已按距你的位置排序 · ${zname(match)}`);
        } finally {
          $('locate').disabled = $('mobile-locate').disabled = false;
        }
      },
      (error) => {
        $('locate').disabled = $('mobile-locate').disabled = false;
        toast(
          error.code === 1
            ? '未获定位权限，可在浏览器中允许定位或手动选城市。'
            : '暂时无法定位，请稍后重试。',
        );
      },
      { timeout: 12000, maximumAge: 60000 },
    );
  }
  $('choose-city').onclick = launchCityDialog;
  $('city-close').onclick = () => $('city-dialog').close();
  $('city-search').oninput = renderCities;
  $('city-dialog').onclick = (e) => {
    if (
      e.target === $('city-dialog') &&
      !(
        e.clientX >= $('city-dialog').getBoundingClientRect().left &&
        e.clientX <= $('city-dialog').getBoundingClientRect().right &&
        e.clientY >= $('city-dialog').getBoundingClientRect().top &&
        e.clientY <= $('city-dialog').getBoundingClientRect().bottom
      )
    )
      $('city-dialog').close();
  };
  $('city-options').onclick = (e) => {
    const b = e.target.closest('[data-city]');
    if (b) {
      $('city-dialog').close();
      loadCity(b.dataset.city);
    }
  };
  $('filters').onclick = (e) => {
    const btn = e.target.closest('button');
    if (!btn || !state.city || state.busy) return;
    if (btn.hasAttribute('data-toggle-more')) {
      state.expanded = !state.expanded;
      renderFilters();
      return;
    }
    const f = btn.dataset.filter;
    if (!names.has(f)) return;
    if (state.filters.has(f)) state.filters.delete(f);
    else state.filters.add(f);
    refresh();
    if (matchMedia('(max-width:760px)').matches && !state.visible.length) setView('list');
  };
  $('place-search').oninput = (e) => {
    if (!state.city || state.busy) return;
    state.query = normalize(e.target.value);
    refresh();
    if (matchMedia('(max-width:760px)').matches && state.query) setView('list');
  };
  $('clear-filters').onclick = reset;
  $('view-toggle').onclick = () => setView($('workspace').dataset.view === 'list' ? 'map' : 'list');
  $('locate').onclick = $('mobile-locate').onclick = nearby;
  $('results').onclick = (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    if (el.dataset.point) openPlace(el.dataset.point);
    else if (el.hasAttribute('data-more')) {
      state.page += 75;
      showList();
    } else if (el.hasAttribute('data-reset')) reset();
    else if (el.hasAttribute('data-retry')) loadCity(state.city.key);
  };
  $('place-details').onclick = (e) => {
    const b = e.target.closest('button');
    const p = state.index.get(state.selected)?.properties;
    if (!b || !p) return;
    if (b.hasAttribute('data-close')) {
      closePlace();
      showList();
      return;
    }
    if (b.hasAttribute('data-favorite')) {
      const key = favoriteKey(p.id);
      if (state.favorites.has(key)) state.favorites.delete(key);
      else state.favorites.add(key);
      try {
        localStorage.setItem('trip-map-favorites', JSON.stringify([...state.favorites]));
      } catch {
        toast('浏览器未允许保存，本次打开期间仍可使用收藏。');
      }
      refresh(false);
      if (state.selected) showDetail();
    } else if (b.hasAttribute('data-note'))
      window.TripNotes?.edit(state.city.key, p, state.index.get(p.id).geometry.coordinates);
  };
  $('notes-manager').onclick = () => window.TripNotes?.manage();
  $('app-options').onclick = () => window.TripApp?.options(state.city?.key || 'france/paris');
  $('add-place').onclick = () => {
    if (!map || !state.city) return;
    const center = map.getCenter();
    window.TripNotes?.add(state.city.key, [center.lng, center.lat]);
  };
  window.addEventListener('tripnoteschange', () => {
    if (!state.city) return;
    rebuildData();
    refresh(false);
    if (state.selected) showDetail();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selected && !document.querySelector('dialog[open]')) {
      closePlace();
      showList();
    }
  });
  async function boot() {
    try {
      initMap();
      const index = window.TripEmbedded?.index || (await getJSON('../data/cities.json'));
      state.cities = index.countries.flatMap((country) =>
        country.cities.map((c) => ({ ...c, country, key: `${country.code}/${c.code}` })),
      );
      const params = new URLSearchParams(location.search);
      const requested = params.get('city');
      const known = state.cities.some((c) => c.key === requested);
      await loadCity(known ? requested : 'france/paris', known || !requested ? params.get('toilet') : null);
      if (requested && !known) toast('链接中的城市暂未收录，已打开巴黎。');
    } catch {
      mapNotice('城市目录读取失败，请重新打开。');
      $('result-count').textContent = '城市目录读取失败';
      $('results').innerHTML =
        '<div class="empty"><strong>无法载入城市目录</strong><span>检查网络或打开完整的离线版。</span><button class="soft-btn" id="retry-app">重新打开</button></div>';
      $('retry-app').onclick = () => location.reload();
      setView('list');
    }
  }
  boot();
})();
