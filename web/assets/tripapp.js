(() => {
  'use strict';
  const base = new URL('./', location.href);
  const cacheName = 'xunce@' + base.pathname + ':data';
  let installation, registration, currentKey;
  let indexPromise;
  const indexUrl = new URL('../data/cities.json', base).href;
  const embedded = () => window.TripEmbedded;
  function index() {
    if (embedded()) return Promise.resolve(embedded().index);
    if (!indexPromise)
      indexPromise = fetch(indexUrl)
        .then((r) => {
          if (!r.ok) throw new Error('城市目录未载入');
          return r.json();
        })
        .catch((e) => {
          indexPromise = null;
          throw e;
        });
    return indexPromise;
  }
  async function catalog() {
    const idx = await index();
    return idx.countries.flatMap((country) =>
      country.cities.map((c) => ({
        key: country.code + '/' + c.code,
        name: c.names?.zh || c.name,
        url: new URL('../' + c.data, base).href,
      })),
    );
  }
  async function download(url) {
    const res = await fetch(url, { cache: 'no-cache', headers: { 'X-Xunce-Refresh': '1' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.clone().json();
    if (!Array.isArray(data.countries) && !Array.isArray(data.features)) throw new Error('资料格式错误');
    await (await caches.open(cacheName)).put(url, res);
  }
  window.addEventListener('tripcitychange', (e) => {
    currentKey = e.detail?.key;
    if (!embedded() && 'caches' in window && currentKey && !navigator.serviceWorker?.controller) {
      // The first visit can finish rendering before the service worker takes control.
      const key = currentKey;
      catalog()
        .then((rows) => rows.find((c) => c.key === key))
        .then((row) => row && download(row.url))
        .catch(() => {});
    }
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installation = e;
  });
  window.addEventListener('appinstalled', () => {
    installation = null;
  });
  if (
    !embedded() &&
    location.protocol !== 'file:' &&
    window.isSecureContext &&
    'serviceWorker' in navigator
  ) {
    window.addEventListener('load', async () => {
      try {
        registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
        if (!navigator.serviceWorker.controller && navigator.onLine) await download(indexUrl);
      } catch {
        /* The regular website works without installation or offline storage. */
      }
    });
  }
  async function options(requestedKey) {
    const { panel, make, action, status } = window.TripDialog;
    const { wrap } = panel('离线与设置');
    const cityKey = requestedKey || currentKey || 'france/paris';
    const isFile = Boolean(embedded());
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    wrap.append(
      make('h3', '安装到手机'),
      make(
        'p',
        isFile
          ? '当前文件已包含城市资料。通过在线版可添加到手机主屏幕。'
          : installed
            ? '已在独立应用窗口中打开。'
            : 'iPhone 在 Safari 点分享，再选「添加到主屏幕」。Android 在浏览器菜单选「安装应用」或「添加到主屏幕」。',
      ),
    );
    if (isFile) {
      const a = make('a', '打开在线版', 'trip-link');
      a.href = 'https://acm1t.github.io/findtoilet/web/';
      wrap.append(a);
    } else if (installation && !installed) {
      const btn = action(
        '安装寻厕',
        async () => {
          try {
            await installation.prompt();
            await installation.userChoice;
          } finally {
            installation = null;
            btn.hidden = true;
          }
        },
        'trip-primary',
      );
      wrap.append(btn);
    }
    wrap.append(make('h3', '离线城市'));
    const cacheInfo = make(
      'p',
      isFile ? '此单文件已包含全部城市点位，断网时仍可搜索、筛选和查看详情。' : '正在检查设备上的城市资料…',
    );
    wrap.append(cacheInfo);
    const controls = make('div', undefined, 'trip-actions');
    wrap.append(controls);
    const tell = status(wrap);
    const notes = make('div', undefined, 'trip-actions');
    notes.append(action('我的记录与备份', () => window.TripNotes.manage()));
    wrap.append(notes);
    const about = make('details');
    about.append(make('summary', '资料来源与使用说明'));
    about.append(
      make(
        'p',
        '地点来自 OpenStreetMap、Toilet Map UK 和各城市开放资料。社区报告标注使用或发帖日期，官方价目与开放规则可从地点详情追溯。地图定位只在点击附近功能后请求。个人记录仅保存在目前的浏览器，可从备份迁移。',
      ),
    );
    const attribution = [
      ['OpenStreetMap · ODbL', 'https://www.openstreetmap.org/copyright'],
      ['Toilet Map UK · CC BY 4.0', 'https://www.toiletmap.org.uk/dataset'],
      ['数据与公共勘误', 'https://github.com/aCm1T/findtoilet'],
    ];
    for (const [text, link] of attribution) {
      const a = make('a', text);
      a.href = link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      about.append(a, make('br'));
    }
    wrap.append(about);
    if (isFile) return;
    const offlineFile = make('a', '下载完整离线文件', 'trip-link');
    offlineFile.href = new URL('downloads/xunce-offline.html', base).href;
    offlineFile.download = '寻厕-离线版.html';
    controls.append(offlineFile);
    if (!window.isSecureContext || !('caches' in window) || !('serviceWorker' in navigator)) {
      cacheInfo.textContent = '当前环境无法保存离线应用。请用 HTTPS 在线版或下载单文件版。';
      return;
    }
    try {
      const records = await catalog();
      const city = records.find((c) => c.key === cityKey);
      const cache = await caches.open(cacheName);
      async function summary() {
        const stored = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
        const saved = records.filter((r) => stored.has(new URL(r.url).pathname));
        cacheInfo.textContent =
          (city
            ? city.name + (saved.some((r) => r.key === city.key) ? '已存于设备' : '尚未保存') + '。'
            : '') +
          '设备上有 ' +
          saved.length +
          ' / ' +
          records.length +
          ' 座城市的数据。七个重点城市的中心区另有离线简图。';
      }
      await summary();
      const save = async (rows) => {
        if (!navigator.onLine) return tell('当前离线，联网后可更新。');
        for (const btn of controls.querySelectorAll('button')) btn.disabled = true;
        let done = 0;
        try {
          // Ensure app shell, catalog and selected cities are all available on restart.
          const reg = registration || (await navigator.serviceWorker.getRegistration());
          if (!reg) throw new Error('离线组件正在准备，请稍后重试');
          await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, reject) => setTimeout(() => reject(new Error('离线组件尚未就绪')), 15000)),
          ]);
          await download(indexUrl);
          for (const row of rows) {
            tell('正在保存 ' + row.name + '（' + (done + 1) + ' / ' + rows.length + '）');
            await download(row.url);
            done++;
          }
          tell('已保存 ' + done + ' 座城市。');
          if (!controls.querySelector('[data-reopen]')) {
            const refresh = action('重新载入地图', () => location.reload());
            refresh.dataset.reopen = '';
            controls.append(refresh);
          }
        } catch (e) {
          tell('已完成 ' + done + ' 座。' + e.message + '。');
        } finally {
          for (const b of controls.querySelectorAll('button')) b.disabled = false;
          await summary();
        }
      };
      if (city) controls.append(action('保存或更新' + city.name, () => save([city]), 'trip-primary'));
      controls.append(action('保存全部城市', () => save(records)));
    } catch {
      cacheInfo.textContent = '暂时无法读取城市目录，联网后再试。';
    }
  }
  window.TripApp = { options };
})();
