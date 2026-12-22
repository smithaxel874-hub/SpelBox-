
let kind = '', genre = '', year = '', hls;

const send = (path, method, body = {}) =>
  api(path, { method, body: JSON.stringify(body) });

const run = p => p.catch(e => alert(e.message));

// ===== FILTRES =====

$('#catalog').insertAdjacentHTML(
  'beforebegin',
  `<div class="tabs" style="flex-wrap:wrap">
    <select class="field" id="fKind" style="width:auto">
      <option value="">Tout</option>
      <option value="anime">Animés</option>
      <option value="film">Films</option>
      <option value="serie">Séries</option>
      <option value="documentaire">Documentaires</option>
    </select>
    <input class="field" id="fGenre" placeholder="Genre" style="width:150px">
    <input class="field" id="fYear" type="number" placeholder="Année" style="width:110px">
  </div>`
);

// ===== CATALOGUE RESPONSIVE =====

load = async function (reset) {
  if (reset) page = 1;

  try {
    const items = await api(
      '/api/anime?' +
      new URLSearchParams({
        q: query,
        page,
        kind,
        genre,
        year
      })
    );

    if (reset) $('#catalog').innerHTML = '';

    if (!items.length && page === 1) {
      $('#catalog').innerHTML =
        '<div class="empty">Aucun titre disponible.</div>';

      $('#moreBtn').classList.add('hidden');
      return;
    }

    // Accueil : rangée horizontale
    if (!query && !kind && !genre && !year && page === 1) {
      $('#catalog').innerHTML = `
        <section class="shelf">
          <h2 class="shelf-title">À découvrir</h2>
          <div class="shelf-track">
            ${items.slice(0, 12).map(tile).join('')}
          </div>
        </section>
      `;
    } else {
      // Recherche et filtres : grille classique
      $('#catalog').insertAdjacentHTML(
        'beforeend',
        items.map(tile).join('')
      );
    }

    $('#resultCount').textContent =
      items.length + ' titres chargés';

    $('#moreBtn').classList.toggle(
      'hidden',
      items.length < 24 ||
      (!query && !kind && !genre && !year)
    );

  } catch (e) {
    $('#catalog').innerHTML =
      `<div class="empty">${esc(e.message)}</div>`;
  }
};

// ===== ÉVÉNEMENTS DES FILTRES =====

$('#fKind').onchange = e => {
  kind = e.target.value;
  load(true);
};

$('#fGenre').onchange = e => {
  genre = e.target.value;
  load(true);
};

$('#fYear').onchange = e => {
  year = e.target.value;
  load(true);
};

// ===== FAVORIS ET HISTORIQUE =====

document.querySelectorAll('[data-go]').forEach(l =>
  l.onclick = () => run((async () => {
    if (!me) return openAuth();

    showHome();

    const items = await api('/api/' + l.dataset.go);

    $('#catalog').innerHTML =
      items.map(tile).join('') ||
      '<div class="empty">Rien pour le moment.</div>';

    $('#moreBtn').classList.add('hidden');
  })())
);

// ===== FERMETURE DES FICHES =====

function closeDetail() {
  hls?.destroy();
  hls = null;
  $('#detailContent').innerHTML = '';
  $('#detailModal').classList.remove('show');
}

$('#detailModal').onclick = e => {
  if (e.target.id === 'detailModal') closeDetail();
};

// ===== FICHES DES CONTENUS =====

$('#catalog').onclick = e => {
  const c = e.target.closest('[data-id]');
  if (!c) return;

  run((async () => {
    const id = c.dataset.id;
    const a = await api('/api/anime/' + id);
    const videos = me ? await api('/api/videos/' + id) : [];
    const fav = me &&
      (await api('/api/favorites')).some(f => f.id == id);

    $('#detailContent').innerHTML = `
      <button class="btn ghost" id="x">✕</button>
      <h2>${esc(a.title)}</h2>
      <p class="muted">${esc(a.genres || '')} ${a.year || ''}</p>
      <div class="poster" style="width:140px">${poster(a.poster)}</div>
      <p>${esc(a.synopsis || 'Aucun synopsis.')}</p>
      <button class="btn" id="fav">
        ${fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
      </button>
      <div>
        ${videos.map((v, i) =>
          `<button class="btn secondary" data-v="${i}">
            ▶ ${esc(v.label)}
          </button>`
        ).join(' ') ||
        '<p class="muted tiny">' +
        (me ? 'Aucune source autorisée.' : 'Connectez-vous pour regarder.') +
        '</p>'}
      </div>
      <video id="player" controls playsinline
        style="width:100%" hidden></video>
    `;

    $('#detailModal').classList.add('show');
    $('#x').onclick = closeDetail;

    document.querySelectorAll('[data-v]').forEach(b => {
      const v = videos[b.dataset.v];

      if (v.episode) {
        b.textContent =
          `▶ S${v.season || 1}E${v.episode} ${v.label}`;
      }
    });

    const eps = await api('/api/episodes/' + id);

    if (eps.length) {
      $('#detailContent').insertAdjacentHTML(
        'beforeend',
        `<details>
          <summary>${eps.length} épisodes</summary>
          ${eps.map(x =>
            `<p class="tiny">S${x.season}E${x.episode} ${esc(x.title || '')}</p>`
          ).join('')}
        </details>`
      );
    }

    if (me && me.role !== 'USER') {
      $('#detailContent').insertAdjacentHTML(
        'beforeend',
        '<button class="btn ghost" id="imp">Importer les titres d’épisodes</button>'
      );

      $('#imp').onclick = () =>
        run(send('/api/admin/episodes/' + id, 'POST')
          .then(r => alert(r.count + ' épisodes importés')));
    }

    await comments(id);

    $('#fav').onclick = () =>
      me
        ? run(send('/api/favorites/' + id, fav ? 'DELETE' : 'PUT')
            .then(() => c.click()))
        : openAuth();

    document.querySelectorAll('[data-v]').forEach(b =>
      b.onclick = () => run(play(videos[b.dataset.v]))
    );
  })());
};

// ===== LECTEUR VIDÉO AMÉLIORÉ =====

async function play(v) {
  const el = $('#player');

  if (!el || !v || !v.url) {
    alert('Source vidéo indisponible.');
    return;
  }

  let lastSaved = -1;

  el.hidden = false;
  hls?.destroy();
  hls = null;

  // Reprise automatique à la dernière position enregistrée
  el.onloadedmetadata = () => {
    const resume = Math.max(0, Number(v.seconds) || 0);

    if (resume > 0 && resume < el.duration) {
      el.currentTime = resume;
    }
  };

  // Enregistrement de la progression
  const saveProgress = () => {
    if (!Number.isFinite(el.currentTime)) return;

    const seconds = Math.floor(el.currentTime);

    if (seconds < 0 || Math.abs(seconds - lastSaved) < 10) {
      return;
    }

    lastSaved = seconds;
    v.seconds = seconds;

    send('/api/progress/' + v.id, 'PUT', {
      seconds
    }).catch(() => {});
  };

  el.ontimeupdate = saveProgress;
  el.onpause = saveProgress;

  el.onended = () => {
    if (Number.isFinite(el.duration)) {
      send('/api/progress/' + v.id, 'PUT', {
        seconds: Math.floor(el.duration)
      }).catch(() => {});
    }
  };

  // Lecture HLS ou MP4
  if (v.url.split('?')[0].endsWith('.m3u8')) {
    if (!window.Hls) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');

        script.src =
          'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';

        script.onload = resolve;
        script.onerror = reject;

        document.head.append(script);
      });
    }

    if (Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(v.url);
      hls.attachMedia(el);
    } else if (el.canPlayType('application/vnd.apple.mpegurl')) {
      el.src = v.url;
    } else {
      alert('La lecture HLS n’est pas prise en charge sur cet appareil.');
      return;
    }
  } else {
    el.src = v.url;
  }

  el.play().catch(() => {});
}

// ===== ACTUALISATION DU PROFIL =====

const baseRefresh = refreshMe;

refreshMe = async function () {
  await baseRefresh();

  $('#adminBtn')?.remove();

  if (me && me.role !== 'USER') {
    $('#accountBtn').insertAdjacentHTML(
      'beforebegin',
      '<button class="btn secondary" id="adminBtn">Admin</button>'
    );

    $('#adminBtn').onclick = showAdmin;
  }

  if (me) $('#accountBtn').textContent = 'Déconnexion';

  $('#profileBtn')?.remove();

  if (me) {
    $('#accountBtn').insertAdjacentHTML(
      'beforebegin',
      '<button class="btn secondary" id="profileBtn">Profil</button>'
    );

    $('#profileBtn').onclick = profile;
  }
};

// ===== ADMINISTRATION =====

const baseAdmin = renderAdmin;

renderAdmin = async function () {
  await baseAdmin();

  if (!me || me.role === 'USER') return;

  const users = await api('/api/admin/users');

  const f = (n, p) =>
    `<input class="field" name="${n}" placeholder="${p}">`;

  $('#adminContent').insertAdjacentHTML(
    'beforeend',
    `<form class="admin-panel" id="add">
      <h3>Ajouter un titre</h3>
      ${f('title', 'Titre')}
      <select class="field" name="kind">
        <option>anime</option>
        <option>film</option>
        <option>serie</option>
        <option>documentaire</option>
      </select>
      ${f('year', 'Année')}
      ${f('genres', 'Genres')}
      ${f('poster', 'Affiche (https)')}
      ${f('synopsis', 'Synopsis')}
      <button class="btn">Ajouter</button>
    </form>

    <form class="admin-panel" id="edit">
      <h3>Modifier ou supprimer</h3>
      ${f('id', 'N° du titre')}
      ${f('title', 'Nouveau titre')}
      ${f('poster', 'Nouvelle affiche (https)')}
      ${f('synopsis', 'Nouveau synopsis')}
      <button class="btn" value="PATCH">Modifier</button>
      <button class="btn danger" value="DELETE">Supprimer</button>
    </form>

    <form class="admin-panel" id="vid">
      <h3>Ajouter une source vidéo</h3>
      ${f('anime_id', 'N° du titre')}
      ${f('label', 'Libellé')}
      ${f('season', 'Saison')}
      ${f('episode', 'Épisode')}
      ${f('url', 'URL HLS ou MP4 (https)')}
      ${f('licence', 'Justificatif de droits')}
      <button class="btn">Ajouter</button>
    </form>

    <div class="admin-panel">
      <h3>Utilisateurs</h3>
      ${users.map(u =>
        `<div class="rowline">
          <span class="grow">
            ${esc(u.email)} · ${u.role} · n° ${u.id}
            ${u.active ? '' : ' · désactivé'}
          </span>
          ${me.role === 'OWNER' && u.role !== 'OWNER' ? `
            <button class="btn" data-u="${u.id}"
              data-b='${JSON.stringify({
                role: u.role === 'ADMIN' ? 'USER' : 'ADMIN'
              })}'>
              ${u.role === 'ADMIN' ? 'Retirer admin' : 'Nommer admin'}
            </button>
            <button class="btn danger" data-u="${u.id}"
              data-b='${JSON.stringify({ active: !u.active })}'>
              ${u.active ? 'Désactiver' : 'Activer'}
            </button>
          ` : ''}
        </div>`
      ).join('')}
    </div>`
  );

  const submit = (sel, fn) =>
    $(sel).onsubmit = e => {
      e.preventDefault();

      const d = Object.fromEntries(
        [...new FormData(e.target)].filter(x => x[1])
      );

      run(fn(d, e.submitter.value).then(() => {
        alert('Enregistré');
        e.target.reset();
      }));
    };

  submit('#add', d =>
    send('/api/admin/anime', 'POST', d)
      .then(r => alert('Titre n° ' + r.id))
  );

  submit('#vid', d =>
    send('/api/admin/videos', 'POST', d)
  );

  submit('#edit', ({ id, ...d }, m) =>
    m === 'DELETE' && !confirm('Supprimer ?')
      ? Promise.reject(Error('Annulé'))
      : send('/api/admin/anime/' + Number(id), m, d)
  );

  document.querySelectorAll('[data-u]').forEach(b =>
    b.onclick = () =>
      run(send(
        '/api/owner/users/' + b.dataset.u,
        'PATCH',
        JSON.parse(b.dataset.b)
      ).then(renderAdmin))
  );
};

// ===== INITIALISATION =====

refreshMe().then(() => {
  load(true);

  if (location.pathname === '/admin') showAdmin();
});

// ===== COMMENTAIRES =====

async function comments(id) {
  $('#comments')?.remove();

  const list = await api('/api/comments/' + id);

  $('#detailContent').insertAdjacentHTML(
    'beforeend',
    `<div id="comments">
      <h3>Commentaires</h3>
      ${list.map(c =>
        `<div class="rowline">
          <span class="grow">
            <b>${esc(c.author)}</b> ${esc(c.body)}
          </span>
          ${me && (c.mine || me.role !== 'USER')
            ? `<button class="btn ghost" data-del="${c.id}">✕</button>`
            : ''}
        </div>`
      ).join('')}
      ${me
        ? '<form id="say"><input class="field" name="body" maxlength="1000" placeholder="Votre commentaire" required><button class="btn">Publier</button></form>'
        : ''}
    </div>`
  );

  if (me) {
    $('#say').onsubmit = e => {
      e.preventDefault();

      run(send('/api/comments/' + id, 'POST', {
        body: e.target.body.value
      }).then(() => comments(id)));
    };
  }

  document.querySelectorAll('[data-del]').forEach(b =>
    b.onclick = () =>
      run(send('/api/comments/' + b.dataset.del, 'DELETE')
        .then(() => comments(id)))
  );
}

// ===== PROFIL UTILISATEUR =====

function profile() {
  $('#detailContent').innerHTML = `
    <button class="btn ghost" id="x">✕</button>
    <h2>Mon profil</h2>
    <p>${esc(me.email)}</p>
    <form id="pw">
      <input class="field" type="password" name="current"
        placeholder="Mot de passe actuel" required>
      <input class="field" type="password" name="password"
        placeholder="Nouveau mot de passe" minlength="10" required>
      <button class="btn">Changer</button>
    </form>
    <p class="muted tiny">
      Mot de passe oublié : contactez le propriétaire du site.
    </p>
  `;

  $('#detailModal').classList.add('show');
  $('#x').onclick = closeDetail;

  $('#pw').onsubmit = e => {
    e.preventDefault();

    run(send(
      '/api/password',
      'POST',
      Object.fromEntries(new FormData(e.target))
    ).then(() => {
      alert('Mot de passe changé');
      closeDetail();
    }));
  };
}

// ===== STATISTIQUES ET PARAMÈTRES =====

const adminMore = renderAdmin;

renderAdmin = async function () {
  await adminMore();

  if (!me || me.role === 'USER') return;

  const u = await api('/api/admin/usage');
  const s = await api('/api/settings');
  const owner = me.role === 'OWNER';

  $('#adminContent').insertAdjacentHTML(
    'afterbegin',
    `<div class="admin-panel">
      <h3>Statistiques</h3>
      <p>
        Comptes ${u.comptes} · Favoris ${u.favoris} ·
        Commentaires ${u.commentaires} · Lectures ${u.lectures}
      </p>
      ${u.top.map(t =>
        `<p class="tiny">${esc(t.title)} : ${t.n}</p>`
      ).join('')}
    </div>

    ${owner ? `
      <form class="admin-panel" id="set">
        <h3>Paramètres</h3>
        <input class="field" name="announcement"
          placeholder="Annonce" value="${esc(s.announcement)}">
        <select class="field" name="registration">
          <option value="open">Inscriptions ouvertes</option>
          <option value="closed"
            ${s.registration === 'closed' ? 'selected' : ''}>
            Inscriptions fermées
          </option>
        </select>
        <button class="btn">Enregistrer</button>
      </form>

      <form class="admin-panel" id="reset">
        <h3>Mot de passe oublié</h3>
        <input class="field" name="id" type="number"
          placeholder="N° du compte (voir Utilisateurs)" required>
        <button class="btn">
          Créer un mot de passe temporaire
        </button>
      </form>
    ` : ''}`
  );

  if (!owner) return;

  $('#set').onsubmit = e => {
    e.preventDefault();

    run(send(
      '/api/owner/settings',
      'PUT',
      Object.fromEntries(new FormData(e.target))
    ).then(() => alert('Enregistré')));
  };

  $('#reset').onsubmit = e => {
    e.preventDefault();

    run(send(
      `/api/owner/users/${Number(new FormData(e.target).get('id'))}/reset`,
      'POST'
    ).then(r =>
      prompt('Mot de passe temporaire à transmettre :', r.password)
    ));
  };
};

// ===== ANNONCE =====

api('/api/settings').then(s => {
  if (s.announcement) {
    $('#home').insertAdjacentHTML(
      'afterbegin',
      `<div class="wrap" style="padding-top:14px">
        <div class="admin-panel">${esc(s.announcement)}</div>
      </div>`
    );
  }
});

// ===== MOT DE PASSE OUBLIÉ =====

$('#authForm').insertAdjacentHTML(
  'beforeend',
  '<button type="button" class="btn ghost" id="forgot">Mot de passe oublié</button>'
);

$('#forgot').onclick = () =>
  run(send('/api/forgot', 'POST', {
    email: $('#email').value
  }).then(() =>
    alert('Si ce compte existe, un e-mail a été envoyé.')
  ));

// ===== RÉINITIALISATION DU MOT DE PASSE =====

const token =
  location.hash.startsWith('#reset=') && location.hash.slice(7);

if (token) {
  history.replaceState(null, '', '/');

  $('#detailContent').innerHTML = `
    <h2>Nouveau mot de passe</h2>
    <form id="rs">
      <input class="field" type="password" name="password"
        minlength="10" required>
      <button class="btn">Valider</button>
    </form>
  `;

  $('#detailModal').classList.add('show');

  $('#rs').onsubmit = e => {
    e.preventDefault();

    run(send('/api/reset', 'POST', {
      token,
      password: e.target.password.value
    }).then(() => {
      closeDetail();
      openAuth();
    }));
  };
}
