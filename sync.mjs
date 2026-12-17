import { db, log, setting, setSetting } from './db.mjs';
export const norm = s => (s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clean = s => (s || '').replace(/<[^>]*>/g, '').trim() || null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, opts, tries = 3) {
  await sleep(2500); // reste sous les quotas
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  if (r.ok) return r.json();
  if (tries > 1 && (r.status === 429 || r.status >= 500)) {
    await sleep(1000 * (Number(r.headers.get('retry-after')) || 10));
    return get(url, opts, tries - 1);
  }
  throw new Error(`${r.status} ${url}`);
}
const sources = {
  async anilist(page) {
    const query = `query($p:Int){Page(page:$p,perPage:50){media(type:ANIME,sort:UPDATED_AT_DESC,isAdult:false){
      id idMal title{romaji english native} format description seasonYear genres episodes status bannerImage
      coverImage{extraLarge} studios(isMain:true){nodes{name}}}}}`;
    const j = await get('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { p: page } }) });
    return j.data.Page.media.map(m => ({ ids: { anilist: m.id, mal: m.idMal }, title: m.title.english || m.title.romaji,
      title_ja: m.title.native, alt: [m.title.romaji], type: m.format, synopsis: clean(m.description), year: m.seasonYear,
      genres: m.genres, studio: m.studios.nodes[0]?.name, episodes: m.episodes, poster: m.coverImage.extraLarge,
      banner: m.bannerImage, status: m.status }));
  },
  async jikan(page, all) {
    const j = await get(`https://api.jikan.moe/v4/${all ? 'anime?order_by=mal_id&' : 'seasons/now?'}page=${page}&sfw=true`);
    return j.data.map(m => ({ ids: { mal: m.mal_id }, title: m.title_english || m.title, title_ja: m.title_japanese,
      alt: [m.title], type: m.type, synopsis: m.synopsis, year: m.year, genres: m.genres.map(g => g.name),
      studio: m.studios[0]?.name, episodes: m.episodes, poster: m.images.jpg.large_image_url, status: m.status }));
  },
  async kitsu(page) {
    const j = await get(`https://kitsu.io/api/edge/anime?sort=-updatedAt&page[limit]=20&page[offset]=${(page - 1) * 20}`,
      { headers: { Accept: 'application/vnd.api+json' } });
    return j.data.filter(m => !m.attributes.nsfw).map(({ id, attributes: a }) => ({ ids: { kitsu: id }, title: a.canonicalTitle,
      title_ja: a.titles.ja_jp, alt: Object.values(a.titles), type: a.subtype, synopsis: a.synopsis,
      year: Number(a.startDate?.slice(0, 4)) || null, genres: [], episodes: a.episodeCount,
      poster: a.posterImage?.large, banner: a.coverImage?.large, status: a.status }));
  }
};
async function tmdb(page) {
  const out = [], headers = { Authorization: `Bearer ${process.env.TMDB_TOKEN}` };
  for (const [media, kind, filter] of [['movie', 'film', 'without_genres=99'], ['tv', 'serie', 'without_genres=99'], ['movie', 'documentaire', 'with_genres=99'], ['tv', 'documentaire', 'with_genres=99']]) {
    const g = await get(`https://api.themoviedb.org/3/genre/${media}/list?language=fr`, { headers });
    const names = Object.fromEntries(g.genres.map(x => [x.id, x.name]));
    const j = await get(`https://api.themoviedb.org/3/discover/${media}?language=fr-FR&include_adult=false&sort_by=popularity.desc&page=${page}&${filter}`, { headers });
    const img = (p, w) => p ? `https://image.tmdb.org/t/p/${w}${p}` : null;
    for (const m of j.results) {
      if (m.original_language === 'ja' && m.genre_ids.includes(16)) continue; // animés : autres sources
      out.push({ kind, ids: { [`tmdb_${media}`]: m.id }, title: m.title || m.name, alt: [m.original_title || m.original_name],
        type: media === 'tv' ? 'TV' : 'MOVIE', synopsis: m.overview || null, year: Number((m.release_date || m.first_air_date || '').slice(0, 4)) || null,
        genres: m.genre_ids.map(i => names[i]).filter(Boolean), poster: img(m.poster_path, 'w342'), banner: img(m.backdrop_path, 'w780') });
    }
  }
  return out;
}
async function mal() {
  const d = new Date(), season = ['winter', 'spring', 'summer', 'fall'][Math.floor(d.getMonth() / 3)];
  const j = await get(`https://api.myanimelist.net/v2/anime/season/${d.getFullYear()}/${season}?limit=100&fields=alternative_titles,media_type,synopsis,start_season,genres,studios,num_episodes,status`,
    { headers: { 'X-MAL-CLIENT-ID': process.env.MAL_CLIENT_ID } });
  return j.data.map(({ node: m }) => ({ ids: { mal: m.id }, title: m.alternative_titles?.en || m.title, title_ja: m.alternative_titles?.ja,
    alt: [m.title, ...(m.alternative_titles?.synonyms || [])], type: m.media_type, synopsis: m.synopsis, year: m.start_season?.year,
    genres: m.genres?.map(g => g.name), studio: m.studios?.[0]?.name, episodes: m.num_episodes || null, poster: m.main_picture?.large, status: m.status }));
}
const TYPES = { TV: 'TV', TV_SHORT: 'SHORT', MOVIE: 'MOVIE', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'SPECIAL', MUSIC: 'MUSIC' };
const FIELDS = ['title', 'title_ja', 'type', 'synopsis', 'year', 'genres', 'studio', 'episodes', 'poster', 'banner', 'status'];
export function upsert(item) {
  const a = { ...item, type: TYPES[String(item.type).toUpperCase().replace(' ', '_')] || 'OTHER', genres: item.genres?.join(', ') };
  const ids = Object.entries(a.ids).filter(([, v]) => v);
  const kind = a.kind || 'anime';
  const names = [...new Set([a.title, a.title_ja, ...(a.alt || [])].filter(Boolean))];
  let id;
  for (const [s, v] of ids) id ??= db.prepare('SELECT anime_id FROM external WHERE source=? AND ext_id=?').get(s, String(v))?.anime_id;
  if (id) {
    const old = db.prepare('SELECT * FROM anime WHERE id=?').get(id);
    if (!old.locked) { // ne remplit que les vides ; statut et épisodes sont rafraîchis
      const val = f => (['status', 'episodes'].includes(f) ? a[f] || old[f] : old[f] || a[f]) ?? null;
      db.prepare(`UPDATE anime SET ${FIELDS.map(f => f + '=?').join(',')},synced_at=datetime('now') WHERE id=?`).run(...FIELDS.map(val), id);
    }
  } else {
    // Titre identique sans identifiant commun : on ne fusionne pas, un admin valide
    const twin = db.prepare('SELECT 1 FROM anime WHERE kind=? AND type=? AND year IS ? AND search LIKE ?').get(kind, a.type, a.year ?? null, `%|${norm(a.title)}|%`);
    id = db.prepare(`INSERT INTO anime(${FIELDS},alt,search,review,kind,synced_at,created_at) VALUES(${FIELDS.map(() => '?')},?,?,?,?,datetime('now'),datetime('now'))`)
      .run(...FIELDS.map(f => a[f] ?? null), names.join(' | '), `|${names.map(norm).join('|')}|`, twin ? 1 : 0, kind).lastInsertRowid;
  }
  for (const [s, v] of ids) db.prepare('INSERT OR IGNORE INTO external VALUES(?,?,?)').run(s, String(v), id);
  return id;
}
let running = false;
export async function syncAll(pages = 2) {
  if (running) return;
  running = true;
  try {
    const active = { ...sources, ...(process.env.TMDB_TOKEN && { tmdb }), ...(process.env.MAL_CLIENT_ID && { mal }) };
    for (const [name, fetchPage] of Object.entries(active)) {
      try {
        for (let p = 1; p <= (name === 'mal' ? 1 : pages); p++) (await fetchPage(p)).forEach(upsert);
        // Import progressif de l'historique. AniList en est exclu (conditions : pas de collecte massive).
        if (['jikan', 'kitsu', 'tmdb'].includes(name)) {
          const next = Number(setting('cursor_' + name)) || 1;
          const items = await fetchPage(next, true);
          items.forEach(upsert);
          setSetting('cursor_' + name, items.length ? next + 1 : 1);
        }
        log(null, 'sync_ok', name);
      } catch (e) { log(null, 'sync_error', `${name}: ${e.message}`); }
    }
  } finally { running = false; }
}
export async function importEpisodes(id) {
  const ext = Object.fromEntries(db.prepare('SELECT source,ext_id FROM external WHERE anime_id=?').all(id).map(x => [x.source, x.ext_id]));
  const save = db.prepare('INSERT OR REPLACE INTO episodes VALUES(?,?,?,?)');
  let count = 0;
  if (ext.tmdb_tv && process.env.TMDB_TOKEN) {
    const headers = { Authorization: `Bearer ${process.env.TMDB_TOKEN}` }, base = `https://api.themoviedb.org/3/tv/${ext.tmdb_tv}`;
    for (const s of (await get(base + '?language=fr-FR', { headers })).seasons)
      for (const e of (await get(`${base}/season/${s.season_number}?language=fr-FR`, { headers })).episodes) { save.run(id, s.season_number, e.episode_number, e.name); count++; }
  } else if (ext.mal) {
    for (let p = 1, more = true; more && p <= 30; p++) {
      const j = await get(`https://api.jikan.moe/v4/anime/${Number(ext.mal)}/episodes?page=${p}`);
      for (const e of j.data) { save.run(id, 1, e.mal_id, e.title); count++; }
      more = j.pagination.has_next_page;
    }
  }
  return count;
}
