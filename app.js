/* SB — Socle propre, Lecteur Global Unifié, Télémétrie, DMCA & PWA */

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const safeUrl = (url) => {
  try {
    const u = new URL(url, location.origin);
    return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : '';
  } catch {
    return '';
  }
};

const state = {
  page: 1, query: '', kind: '', genre: '', mode: 'login',
  me: null, items: [], retryCount: 0, retryTimer: null, searchTimer: null,
  lastFocus: null,
};

const api = async (path, options = {}) => {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Une erreur est survenue.');
  return data;
};
const send = (path, method, body = {}) => api(path, { method, body: JSON.stringify(body) });
const run = (p) => p.catch((e) => alert(e.message));

const telemetry = (kind, detail = '') => {
  const payload = JSON.stringify({ kind, detail: String(detail).slice(0, 280) });
  if (navigator.sendBeacon) {
    navigator.sendBeacon('/api/telemetry', new Blob([payload], { type: 'application/json' }));
  } else {
    send('/api/telemetry', 'POST', { kind, detail }).catch(() => {});
  }
};

// ======================================================
// LECTEUR GLOBAL UNIFIÉ (VIDÉO HLS/MP4 + MUSIQUE AUDIO)
// ======================================================
const Player = {
  audio: new Audio(),
  video: $('#gpVideo'),
  hls: null,
  queue: [],
  index: -1,
  type: null,
  lastSaved: -1,
  playStartTs: 0,
  ttffSent: false,

  init() {
    this.audio.preload = 'metadata';
    $('#gpToggle').onclick = () => this.toggle();
    $('#gpPrev').onclick = () => this.prev();
    $('#gpNext').onclick = () => this.next();
    $('#gpExpand').onclick = () => $('#globalPlayer').classList.toggle('expanded');
    $('#gpClose').onclick = () => this.stop();
    $('#gpProgress').onclick = (e) => this.seek(e);

    [this.audio, this.video].forEach((el) => {
      el.addEventListener('timeupdate', () => this.onTimeUpdate(el));
      el.addEventListener('playing', () => {
        if (!this.ttffSent && this.playStartTs) {
          this.ttffSent = true;
          telemetry('ttff', `${this.type}:${Date.now() - this.playStartTs}ms`);
        }
      });
      el.addEventListener('play', () => $('#gpToggle').textContent = '⏸');
      el.addEventListener('pause', () => {
        $('#gpToggle').textContent = '▶';
        this.saveProgress(el);
      });
      el.addEventListener('ended', () => {
        this.saveProgress(el, true);
        if (this.queue.length > this.index + 1) this.next();
      });
    });

    window.addEventListener('pagehide', () => {
      const el = this.activeEl();
      if (el) this.saveProgress(el);
    });
  },

  activeEl() {
    return this.type === 'video' ? this.video : (this.type === 'audio' ? this.audio : null);
  },

  async loadQueue(tracks, startIndex = 0, type = 'audio') {
    this.queue = tracks.filter((t) => safeUrl(t.url));
    if (!this.queue.length) return alert('Aucune source média valide.');
    this.index = startIndex;
    this.type = type;
    await this.playCurrent();
  },

  async playCurrent() {
    const track = this.queue[this.index];
    if (!track) return;
    const url = safeUrl(track.url);
    this.destroyHls();
    this.audio.pause();
    this.video.pause();
    this.playStartTs = Date.now();
    this.ttffSent = false;

    $('#globalPlayer').classList.add('active');
    $('#gpTitle').textContent = track.label || track.title || 'Lecture';
    $('#gpSub').textContent = track.artist || (this.type === 'video' ? 'Vidéo SB' : 'Audio SB');

    if (this.type === 'video') {
      $('#gpPoster').classList.add('hidden');
      this.video.classList.remove('hidden');
      await this.attachVideoSource(url, track);
      this.video.play().catch(() => {});
    } else {
      this.video.classList.add('hidden');
      $('#gpPoster').classList.remove('hidden');
      $('#gpPoster').src = safeUrl(track.poster) || '';
      this.audio.src = url;
      this.audio.play().catch(() => {});
    }

    this.setupMediaSession(track);
  },

  async attachVideoSource(url, track) {
    this.video.onloadedmetadata = () => {
      const resume = Math.max(0, Number(track.seconds) || 0);
      if (resume > 0 && resume < this.video.duration) this.video.currentTime = resume;
    };

    if (url.split('?')[0].endsWith('.m3u8')) {
      if (!window.Hls) {
        await new Promise((res, rej) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
          s.onload = res; s.onerror = rej;
          document.head.append(s);
        });
      }
      if (window.Hls && Hls.isSupported()) {
        this.hls = new Hls();
        this.hls.loadSource(url);
        this.hls.attachMedia(this.video);
        this.hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            telemetry('hls_error', `${data.type}:${data.details || ''}`);
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) this.hls.startLoad();
            else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) this.hls.recoverMediaError();
          }
        });
      } else {
        this.video.src = url;
      }
    } else {
      this.video.src = url;
    }
  },

  setupMediaSession(track) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.label || track.title || 'SB',
      artist: track.artist || 'SB',
      artwork: track.poster ? [{ src: safeUrl(track.poster), sizes: '512x512', type: 'image/jpeg' }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => this.toggle());
    navigator.mediaSession.setActionHandler('pause', () => this.toggle());
    navigator.mediaSession.setActionHandler('previoustrack', () => this.prev());
    navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
  },

  toggle() { const el = this.activeEl(); if (el) el.paused ? el.play().catch(() => {}) : el.pause(); },
  prev() { if (this.index > 0) { this.index--; this.playCurrent(); } },
  next() { if (this.index < this.queue.length - 1) { this.index++; this.playCurrent(); } },
  seek(e) {
    const el = this.activeEl();
    if (!el || !el.duration) return;
    const rect = $('#gpProgress').getBoundingClientRect();
    el.currentTime = ((e.clientX - rect.left) / rect.width) * el.duration;
  },
  onTimeUpdate(el) {
    if (el !== this.activeEl() || !el.duration) return;
    $('#gpBar').style.width = `${(el.currentTime / el.duration) * 100}%`;
    this.saveProgress(el);
  },
  saveProgress(el, ended = false) {
    const track = this.queue[this.index];
    if (!state.me || !track?.id || !Number.isFinite(el.currentTime)) return;
    const seconds = Math.floor(ended ? el.duration : el.currentTime);
    if (!ended && Math.abs(seconds - this.lastSaved) < 10) return;
    this.lastSaved = seconds;
    const payload = JSON.stringify({ seconds });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(`/api/progress/${track.id}`, new Blob([payload], { type: 'application/json' }));
    } else {
      send(`/api/progress/${track.id}`, 'PUT', { seconds }).catch(() => {});
    }
  },
  destroyHls() { if (this.hls) { this.hls.destroy(); this.hls = null; } },
  stop() {
    this.destroyHls(); this.audio.pause(); this.video.pause(); this.video.removeAttribute('src');
    this.type = null; $('#globalPlayer').classList.remove('active', 'expanded'); $('#gpBar').style.width = '0%';
  },
};

// ======================================================
// RENDU & CATALOGUE
// ======================================================
const posterHtml = (url, isSquare = false) => {
  const clean = safeUrl(url);
  return clean
    ? `<img class="poster ${isSquare ? 'square' : ''}" loading="lazy" decoding="async" src="${esc(clean)}" alt="">`
    : `<div class="poster ${isSquare ? 'square' : ''}"></div>`;
};

const cardHtml = (item, i = 0) => {
  const k = String(item.kind || item.type || '').toLowerCase();
  return `<article class="tile" tabindex="0" data-id="${esc(item.id)}">
    ${posterHtml(item.poster, k === 'musique')}
    ${i < 20 ? `<span class="rank">${i + 1}</span>` : ''}
    <div class="tile-info">
      <div class="tile-title">${esc(item.title)}</div>
      <div class="tile-meta">${esc(k)} ${item.year || ''}</div>
    </div>
  </article>`;
};

function renderShelf(title, items, id) {
  if (!items.length) return '';
  return `<section class="shelf" id="${id}">
    <div class="section-head"><h2>${esc(title)}</h2><a class="see-all" href="#allResults">Tout ›</a></div>
    <div class="shelf-track">${items.slice(0, 14).map((x, i) => cardHtml(x, i)).join('')}</div>
  </section>`;
}

function renderHome(items) {
  const films = items.filter((x) => (x.kind || x.type) === 'film');
  const animes = items.filter((x) => ['anime', 'animation'].includes((x.kind || x.type || '').toLowerCase()));
  const music = items.filter((x) => (x.kind || x.type) === 'musique');
  const images = items.filter((x) => (x.kind || x.type) === 'image');

  let html = '';
  html += renderShelf('Films & Séries', films, 'films');
  html += renderShelf('Animes tendance', animes, 'animes');
  html += renderShelf('Musique & OST', music, 'musique');
  if (images.length) {
    html += `<section class="shelf">
      <div class="section-head"><h2>Galeries d’images</h2></div>
      <div class="gallery-grid">${images.slice(0, 8).map((img) => `
        <div class="gallery-item" tabindex="0" data-zoom="${esc(safeUrl(img.poster))}">
          <img loading="lazy" decoding="async" src="${esc(safeUrl(img.poster))}" alt="${esc(img.title)}">
        </div>`).join('')}
      </div>
    </section>`;
  }

  $('#catalog').innerHTML = html || '<div class="empty">Aucun contenu disponible.</div>';
  $('#allResults').innerHTML = items.map((x, i) => cardHtml(x, i)).join('') || '<div class="empty">Aucun titre.</div>';
  $('#resultCount').textContent = `${items.length} titre(s)`;
}

async function loadCatalog(reset = true) {
  clearTimeout(state.retryTimer);
  if (reset) { state.page = 1; state.items = []; }

  try {
    const params = new URLSearchParams({ q: state.query, page: state.page, kind: state.kind, genre: state.genre });
    const items = await api('/api/anime?' + params);

    if (!items.length && reset && !state.query && !state.kind && state.retryCount < 5) {
      state.retryCount++;
      $('#catalog').innerHTML = '<div class="empty">Synchronisation du catalogue…</div>';
      state.retryTimer = setTimeout(() => loadCatalog(true), 4000);
      return;
    }

    state.items = state.items.concat(items);
    if (!state.query && !state.kind && !state.genre && state.page === 1) {
      renderHome(items);
    } else {
      $('#catalog').innerHTML = '';
      $('#allResults').innerHTML = state.items.map((x, i) => cardHtml(x, i)).join('') || '<div class="empty">Aucun résultat.</div>';
      $('#resultCount').textContent = `${state.items.length} résultat(s)`;
    }
    $('#moreBtn').classList.toggle('hidden', items.length < 24);
  } catch (e) {
    $('#catalog').innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}

// ======================================================
// MODALES (ESCAPE + RETOUR FOCUS), AUTH & ADMIN
// ======================================================
function openModal(id) {
  state.lastFocus = document.activeElement;
  const el = $(`#${id}`);
  el.classList.add('show');
  el.querySelector('button,input,textarea,select')?.focus();
}
function closeModal(id) {
  $(`#${id}`).classList.remove('show');
  state.lastFocus?.focus?.();
  state.lastFocus = null;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    ['lightbox', 'detailModal', 'dmcaModal', 'authModal'].forEach((id) => {
      if ($(`#${id}`)?.classList.contains('show')) closeModal(id);
    });
  }
});

async function refreshMe() {
  try {
    const r = await api('/api/me');
    state.me = r.user || r;
  } catch { state.me = null; }
  $('#adminBtn')?.remove();
  if (state.me && state.me.role !== 'USER') {
    $('#accountBtn').insertAdjacentHTML('beforebegin', '<button class="btn secondary" id="adminBtn">Admin</button>');
    $('#adminBtn').onclick = () => {
      $('#home').classList.add('hidden'); $('#catalogue').classList.add('hidden'); $('#admin').classList.remove('hidden');
      renderAdmin();
    };
  }
  $('#accountBtn').textContent = state.me ? '●' : '↑';
}

async function renderAdmin() {
  if (!state.me || state.me.role === 'USER') return;
  const [dmca, tel] = await Promise.all([
    api('/api/admin/takedowns').catch(() => []),
    api('/api/admin/telemetry').catch(() => ({ counts: [] })),
  ]);
  const f = (n, p, req = '') => `<input class="field" name="${n}" placeholder="${p}" ${req}>`;
  $('#adminContent').innerHTML = `
    <div class="admin-panel">
      <h3>Télémétrie (7j)</h3>
      <p class="tiny">${tel.counts.map((c) => `${esc(c.kind)}: ${c.n}`).join(' · ') || 'Aucune donnée'}</p>
    </div>
    <form class="admin-panel" id="addTitle">
      <h3>Ajouter un contenu</h3>
      ${f('title', 'Titre', 'required')}
      <select class="field" name="kind">
        <option value="film">Film</option><option value="anime">Anime</option><option value="serie">Série</option>
        <option value="documentaire">Documentaire</option><option value="musique">Musique</option><option value="image">Image</option>
      </select>
      ${f('year', 'Année')}${f('genres', 'Genres')}${f('poster', 'URL Affiche / Image (https://)')}${f('synopsis', 'Description')}
      <button class="btn">Enregistrer</button>
    </form>
    <form class="admin-panel" id="addMedia">
      <h3>Ajouter une source Vidéo / Audio</h3>
      ${f('anime_id', 'N° du contenu', 'required')}${f('label', 'Libellé', 'required')}
      ${f('url', 'URL HLS / MP4 / MP3 (https://)', 'required')}
      ${f('licence', 'Justificatif de droits obligatoire', 'required')}
      <button class="btn">Ajouter la source</button>
    </form>
    <div class="admin-panel">
      <h3>Demandes DMCA</h3>
      ${dmca.map((d) => `<div class="rowline">
        <span class="grow tiny">#${d.id} · ${esc(d.requester_email)} · ${esc(d.status)} · ${esc(d.reason)}</span>
        ${d.status === 'pending' ? `
          <button class="btn" data-dmca="${d.id}" data-st="resolved" data-hide="1">Retirer &amp; masquer</button>
          <button class="btn danger" data-dmca="${d.id}" data-st="rejected">Rejeter</button>` : ''}
      </div>`).join('') || '<p class="tiny muted">Aucune demande.</p>'}
    </div>
  `;
  $('#addTitle').onsubmit = (e) => {
    e.preventDefault();
    run(send('/api/admin/anime', 'POST', Object.fromEntries(new FormData(e.target))).then((r) => { alert('Ajouté n° ' + r.id); e.target.reset(); }));
  };
  $('#addMedia').onsubmit = (e) => {
    e.preventDefault();
    run(send('/api/admin/videos', 'POST', Object.fromEntries(new FormData(e.target))).then(() => { alert('Source ajoutée'); e.target.reset(); }));
  };
  $$('[data-dmca]').forEach((b) => {
    b.onclick = () => run(send(`/api/admin/takedowns/${b.dataset.dmca}`, 'PATCH', {
      status: b.dataset.st, hide_anime: !!b.dataset.hide
    }).then(renderAdmin));
  });
}

document.addEventListener('click', (e) => {
  const closeBtn = e.target.closest('[data-close]');
  if (closeBtn) return closeModal(closeBtn.dataset.close);

  const zoomEl = e.target.closest('[data-zoom]');
  if (zoomEl) {
    $('#lightboxImg').src = zoomEl.dataset.zoom;
    openModal('lightbox');
    return;
  }

  const card = e.target.closest('[data-id]');
  if (!card) return;
  run((async () => {
    const id = card.dataset.id;
    const item = await api(`/api/anime/${id}`);
    const videos = state.me ? await api(`/api/videos/${id}`).catch(() => []) : [];
    const isAudio = (item.kind || item.type) === 'musique';
    $('#detailContent').innerHTML = `
      <h2>${esc(item.title)}</h2>
      <p class="muted tiny">${esc(item.genres || '')} ${item.year || ''}</p>
      <div style="max-width:190px;margin:12px 0;cursor:zoom-in" data-zoom="${esc(safeUrl(item.poster))}">${posterHtml(item.poster, isAudio)}</div>
      <p style="margin-bottom:14px">${esc(item.synopsis || 'Aucune description.')}</p>
      <div>${videos.map((v, i) => `<button class="btn" data-play="${i}">▶ ${esc(v.label)}</button>`).join(' ')
        || `<p class="muted tiny">${state.me ? 'Aucune source disponible.' : 'Connectez-vous pour lire ce contenu.'}</p>`}</div>
    `;
    openModal('detailModal');
    $$('#detailContent [data-play]').forEach((b) => {
      b.onclick = () => {
        const tracks = videos.map((v) => ({ ...v, poster: item.poster, title: item.title }));
        Player.loadQueue(tracks, Number(b.dataset.play), isAudio ? 'audio' : 'video');
        closeModal('detailModal');
      };
    });
  })());
});

$('#openDmca').onclick = (e) => { e.preventDefault(); openModal('dmcaModal'); };
$('#dmcaForm').onsubmit = (e) => {
  e.preventDefault();
  run(send('/api/takedowns', 'POST', Object.fromEntries(new FormData(e.target))).then(() => {
    alert('Demande enregistrée.');
    e.target.reset();
    closeModal('dmcaModal');
  }));
};

$('#closeLightbox').onclick = () => closeModal('lightbox');
$('#lightbox').onclick = (e) => { if (e.target.id === 'lightbox') closeModal('lightbox'); };
$('#accountBtn').onclick = () => state.me ? alert(`Connecté : ${state.me.email}`) : openModal('authModal');
$('#backBtn').onclick = () => { $('#admin').classList.add('hidden'); $('#home').classList.remove('hidden'); $('#catalogue').classList.remove('hidden'); };

$$('#catalogTabs [data-kind], [data-nav-kind]').forEach((el) => {
  el.onclick = () => {
    state.kind = el.dataset.kind || el.dataset.navKind || '';
    $$('#catalogTabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.kind === state.kind));
    loadCatalog(true);
  };
});

$('#search').addEventListener('input', (e) => {
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(() => { state.query = e.target.value.trim(); loadCatalog(true); }, 280);
});
$('#searchBtn').onclick = () => { state.query = $('#search').value.trim(); loadCatalog(true); };
$('#moreBtn').onclick = () => { state.page++; loadCatalog(false); };

$$('[data-mode]').forEach((b) => b.onclick = () => {
  state.mode = b.dataset.mode;
  $('#authTitle').textContent = state.mode === 'register' ? 'Inscription' : 'Connexion';
});

$('#authForm').onsubmit = async (e) => {
  e.preventDefault();
  $('#authError').textContent = '';
  try {
    await send(state.mode === 'register' ? '/api/register' : '/api/login', 'POST', {
      email: $('#email').value, password: $('#password').value
    });
    closeModal('authModal');
    await refreshMe();
  } catch (err) { $('#authError').textContent = err.message; }
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

(() => {
  const s = $('#sb-splash');
  if (!s) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return s.remove();
  setTimeout(() => { s.classList.add('is-hidden'); setTimeout(() => s.remove(), 550); }, 1200);
})();

Player.init();
refreshMe().then(() => loadCatalog(true));
