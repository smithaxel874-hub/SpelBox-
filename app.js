/* SpelBox — interface d'accueil, catalogue et fonctions utilisateur */

let kind='',genre='',year='',hls;

const send=(path,method,body={})=>
  api(path,{method,body:JSON.stringify(body)});

const run=p=>p.catch(e=>alert(e.message));

let currentItems=[];
let currentView='home';

// ===== CARTES DU CATALOGUE =====

function card(item,index=0){
  const label=(item.language||item.audio||item.lang||'').toString().toLowerCase();
  const french=/fran[cç]ais|french|vf/.test(label);

  return `<article class="tile" data-id="${esc(item.id)}">
    ${poster(item.poster)}
    ${index<99?`<span class="rank">${index+1}</span>`:''}
    ${french?'<span class="lang">En français</span>':''}
    <div class="tile-info">
      <div class="tile-title">${esc(item.title)}</div>
      <div class="tile-meta">${esc(item.kind||item.type||'')} ${item.year||''}</div>
    </div>
  </article>`;
}

const itemKind=x=>String(x.kind||x.type||'').toLowerCase();
const isAnime=x=>itemKind(x)==='anime'||itemKind(x)==='animation';
const isFilm=x=>itemKind(x)==='film';

// ======================================================
// GRAND CARROUSEL TENDANCES — FILMS, SÉRIES ET ANIMES
// ======================================================

function installTrendCarousel(){

  if(document.getElementById('spelHeroStyle'))return;

  const style=document.createElement('style');
  style.id='spelHeroStyle';

  style.textContent=`

    .spel-hero{
      width:100%;
      margin:8px 0 25px;
      overflow:hidden;
    }

    .spel-hero-head{
      display:flex;
      align-items:center;
      justify-content:space-between;
      padding:0 14px 12px;
    }

    .spel-hero-head h2{
      font-size:21px;
      margin:0;
      font-weight:750;
    }

    .spel-hero-head span{
      font-size:12px;
      opacity:.65;
    }

    .spel-hero-window{
      width:100%;
      overflow:hidden;
      touch-action:pan-y;
    }

    .spel-hero-track{
      display:flex;
      width:max-content;
      gap:14px;
      padding:3px 14px 12px;
      animation:spelHeroMove var(--hero-speed,55s) linear infinite;
      will-change:transform;
    }

    .spel-hero-window:hover .spel-hero-track{
      animation-play-state:paused;
    }

    .spel-hero-card{
      position:relative;
      flex:0 0 clamp(190px,35vw,270px);
      height:clamp(285px,55vw,390px);
      overflow:hidden;
      border-radius:15px;
      background:#25252b;
      cursor:pointer;
      isolation:isolate;
    }

    .spel-hero-poster,
    .spel-hero-poster img{
      width:100%;
      height:100%;
      display:block;
    }

    .spel-hero-poster img{
      object-fit:cover;
    }

    .spel-hero-overlay{
      position:absolute;
      inset:45% 0 0;
      background:linear-gradient(transparent,rgba(0,0,0,.92));
      display:flex;
      flex-direction:column;
      justify-content:flex-end;
      padding:15px;
      color:white;
      pointer-events:none;
    }

    .spel-hero-type{
      font-size:11px;
      font-weight:800;
      text-transform:uppercase;
      color:#42e6ad;
      margin-bottom:5px;
    }

    .spel-hero-title{
      font-size:17px;
      font-weight:800;
      line-height:1.2;
      overflow:hidden;
      display:-webkit-box;
      -webkit-line-clamp:2;
      -webkit-box-orient:vertical;
    }

    .spel-hero-card:active{
      transform:scale(.98);
    }

    @keyframes spelHeroMove{
      from{transform:translateX(0)}
      to{transform:translateX(-50%)}
    }

    @media(max-width:600px){

      .spel-hero-card{
        flex-basis:210px;
        height:315px;
      }

      .spel-hero{
        margin-bottom:20px;
      }

    }

    @media(prefers-reduced-motion:reduce){
      .spel-hero-track{
        animation:none;
      }
    }

  `;

  document.head.appendChild(style);
}

// ===== CONSTRUCTION DU CARROUSEL =====

function trendCarousel(items){

  const featured=items.filter(x=>x.poster);

  if(!featured.length)return '';

  installTrendCarousel();

  const makeCards=list=>list.map(x=>`

    <article class="spel-hero-card" data-id="${esc(x.id)}">

      <div class="spel-hero-poster">
        ${poster(x.poster)}
      </div>

      <div class="spel-hero-overlay">

        <span class="spel-hero-type">
          ${esc(x.kind||x.type||'Tendance')}
        </span>

        <span class="spel-hero-title">
          ${esc(x.title)}
        </span>

        <span style="font-size:12px;margin-top:5px">
          ${x.year||''} · Découvrir ›
        </span>

      </div>

    </article>

  `).join('');

  return `

    <section class="spel-hero">

      <div class="spel-hero-head">

        <h2>À la une sur SpelBox</h2>

        <span>FILMS · SÉRIES · ANIMES</span>

      </div>

      <div class="spel-hero-window" id="spelHeroWindow">

        <div class="spel-hero-track"
             style="--hero-speed:${Math.max(30,featured.length*4)}s">

          ${makeCards(featured)}
          ${makeCards(featured)}

        </div>

      </div>

    </section>

  `;
}

// ===== RAYONS DU CATALOGUE =====

function shelf(title,items,id,tabNames=[]){

  if(!items.length)return '';

  return `<section class="shelf" id="${id}">

    <div class="section-head">

      <h2>${title}</h2>

      <a class="see-all" href="#allResults" data-show-all>
        Tout ›
      </a>

    </div>

    ${tabNames.length?`
      <div class="tabs">

        ${tabNames.map((t,i)=>`
          <button class="tab ${i===0?'active':''}"
                  data-shelf-tab="${esc(t)}">
            ${esc(t)}
          </button>
        `).join('')}

      </div>
    `:''}

    <div class="shelf-track">

      ${items.slice(0,16).map((x,i)=>card(x,i)).join('')}

    </div>

  </section>`;
}

// ======================================================
// ACCUEIL — NOUVEAU CARROUSEL EN PREMIÈRE POSITION
// ======================================================

function renderHome(items){

  const animes=items.filter(isAnime);
  const films=items.filter(isFilm);

  const series=items.filter(
    x=>itemKind(x)==='serie'
  );

  const docs=items.filter(
    x=>itemKind(x)==='documentaire'
  );

  let html='';

  // GRAND CARROUSEL MIXTE
  html+=trendCarousel(items);

  // RAYON ANIMES
  html+=shelf(
    'Animes tendance',
    animes,
    'animes',
    ['En diffusion','TOP 100','Automne 2025','Été 2026']
  );

  // RAYON FILMS
  html+=shelf(
    'Films tendance',
    films,
    'films',
    ['Films','Nouveauté','Hollywood','Nollywood','Anime']
  );

  // RAYON SÉRIES
  html+=shelf(
    'Séries à découvrir',
    series,
    'series'
  );

  // RAYON DOCUMENTAIRES
  html+=shelf(
    'Documentaires',
    docs,
    'documentaires'
  );

  if(!html){
    html='<div class="empty">Aucun contenu disponible pour le moment.</div>';
  }

  $('#catalog').innerHTML=html;

  $('#allResults').innerHTML=
    items.map((x,i)=>card(x,i)).join('')||
    '<div class="empty">Aucun contenu.</div>';

  $('#resultCount').textContent=
    `${items.length} titres chargés`;

  $('#moreBtn').classList.toggle(
    'hidden',
    items.length<24
  );

  // ONGLET DES RAYONS

  document.querySelectorAll('[data-shelf-tab]').forEach(b=>
    b.addEventListener('click',()=>{

      b.parentElement.querySelectorAll('.tab').forEach(x=>
        x.classList.remove('active')
      );

      b.classList.add('active');

      const name=b.dataset.shelfTab;
      const section=b.closest('.shelf');
      const track=section.querySelector('.shelf-track');

      const source=section.id==='animes'
        ?animes
        :films;

      if(name==='TOP 100'){

        track.innerHTML=source.slice(0,100)
          .map((x,i)=>card(x,i)).join('');

      }else{

        track.innerHTML=source.slice(0,16)
          .map((x,i)=>card(x,i)).join('');

      }

    })
  );

  // AFFICHER TOUS LES RÉSULTATS

  document.querySelectorAll('[data-show-all]').forEach(a=>
    a.onclick=()=>$('#allResults').scrollIntoView({
      behavior:'smooth'
    })
  );

}

// ===== CHARGEMENT DU CATALOGUE =====

async function load(reset=true){

  if(reset)page=1;

  try{

    const params=new URLSearchParams({
      q:query,
      page,
      kind,
      genre,
      year
    });

    const items=await api('/api/anime?'+params);

    if(reset)currentItems=[];

    currentItems=currentItems.concat(items);

    if(
      currentView==='home'&&
      !query&&
      !kind&&
      !genre&&
      !year&&
      page===1
    ){

      renderHome(items);

    }else{

      $('#catalog').innerHTML='';

      $('#allResults').innerHTML=
        currentItems.map((x,i)=>card(x,i)).join('')||
        '<div class="empty">Aucun titre trouvé.</div>';

      $('#catalog').innerHTML=
        '<div class="empty">Résultats du catalogue ci-dessous.</div>';

      $('#resultCount').textContent=
        `${currentItems.length} résultat(s)`;

      $('#moreBtn').classList.toggle(
        'hidden',
        items.length<24
      );

    }

    $('#moreBtn').classList.toggle(
      'hidden',
      items.length<24
    );

  }catch(e){

    $('#catalog').innerHTML=
      `<div class="empty">${esc(e.message)}</div>`;

  }

}

// ===== FILTRES =====

function applyFilter(k='',g=''){

  kind=k;
  genre=g;
  year='';
  query='';

  $('#search').value='';

  currentView='results';

  document.querySelectorAll('#catalogTabs .tab').forEach(b=>
    b.classList.toggle(
      'active',
      b.dataset.kind===kind
    )
  );

  load(true);

  $('#allResults').scrollIntoView({
    behavior:'smooth',
    block:'start'
  });

}

// ===== RECHERCHE =====

$('#search').addEventListener('input',e=>{

  query=e.target.value.trim();

  currentView=query?'results':'home';

  clearTimeout(window.spelSearchTimer);

  window.spelSearchTimer=setTimeout(
    ()=>load(true),
    280
  );

});

$('#searchBtn').addEventListener('click',()=>{

  query=$('#search').value.trim();

  currentView=query?'results':'home';

  load(true);

});

$('#search').addEventListener('keydown',e=>{

  if(e.key==='Enter'){

    query=e.target.value.trim();

    currentView=query?'results':'home';

    load(true);

  }

});

// ===== PAGINATION =====

$('#moreBtn').addEventListener('click',()=>{

  page++;

  load(false);

});

// ===== NAVIGATION CATÉGORIES =====

document.querySelectorAll('#catalogTabs [data-kind]')
  .forEach(b=>
    b.addEventListener('click',()=>
      applyFilter(b.dataset.kind,'')
    )
  );

document.querySelectorAll(
  '.category[data-kind],.category[data-genre]'
).forEach(b=>
  b.addEventListener('click',()=>
    applyFilter(
      b.dataset.kind||'',
      b.dataset.genre||''
    )
  )
);

document.querySelectorAll(
  '.links a[href="#animes"],.links a[href="#films"]'
).forEach(a=>
  a.addEventListener('click',()=>{})
);

// ===== FAVORIS ET HISTORIQUE =====

document.querySelectorAll('[data-go]').forEach(l=>
  l.addEventListener('click',e=>{

    e.preventDefault();

    run((async()=>{

      if(!me){
        openAuth();
        return;
      }

      currentView='results';

      showHome();

      const items=await api('/api/'+l.dataset.go);

      $('#catalog').innerHTML=
        '<div class="empty">Votre sélection est affichée ci-dessous.</div>';

      $('#allResults').innerHTML=
        items.map((x,i)=>card(x,i)).join('')||
        '<div class="empty">Rien pour le moment.</div>';

      $('#resultCount').textContent=
        `${items.length} titre(s)`;

      $('#moreBtn').classList.add('hidden');

      $('#allResults').scrollIntoView({
        behavior:'smooth'
      });

    })());

  })
);

// ===== FERMETURE DES FICHES =====

function closeDetail(){

  hls?.destroy();

  hls=null;

  const p=$('#detailContent').querySelector('video');

  if(p){

    p.pause();

    p.removeAttribute('src');

    p.load();

  }

  $('#detailContent').innerHTML='';

  $('#detailModal').classList.remove('show');

}

$('#detailModal').addEventListener('click',e=>{

  if(e.target.id==='detailModal')closeDetail();

});

// ===== OUVERTURE DES FICHES =====

document.addEventListener('click',e=>{

  const c=e.target.closest('[data-id]');

  if(!c)return;

  run((async()=>{

    const id=c.dataset.id;

    const a=await api('/api/anime/'+id);

    const videos=me
      ?await api('/api/videos/'+id)
      :[];

    const fav=me&&
      (await api('/api/favorites')).some(f=>f.id==id);

    $('#detailContent').innerHTML=`

      <h2>${esc(a.title)}</h2>

      <p class="muted tiny">
        ${esc(a.genres||'')} ${a.year||''}
      </p>

      <div style="max-width:170px;margin:12px 0">
        ${poster(a.poster)}
      </div>

      <p>
        ${esc(a.synopsis||'Aucun synopsis disponible.')}
      </p>

      <p style="margin:14px 0">

        <button class="btn" id="fav">
          ${fav?'Retirer des favoris':'Ajouter aux favoris'}
        </button>

      </p>

      <div>

        ${videos.map((v,i)=>`
          <button class="btn secondary" data-v="${i}">
            ▶ ${esc(v.label)}
          </button>
        `).join(' ')||

        `<p class="muted tiny">
          ${me
            ?'Aucune source autorisée.'
            :'Connectez-vous pour accéder aux fonctions de lecture.'
          }
        </p>`}

      </div>

      <video id="player" controls playsinline hidden></video>

    `;

    $('#detailModal').classList.add('show');

    const eps=await api('/api/episodes/'+id).catch(()=>[]);

    if(eps.length){

      $('#detailContent').insertAdjacentHTML('beforeend',`

        <details style="margin-top:15px">

          <summary>${eps.length} épisodes</summary>

          ${eps.map(x=>`
            <p class="tiny">
              S${x.season}E${x.episode} ${esc(x.title||'')}
            </p>
          `).join('')}

        </details>

      `);

    }

    if(me&&me.role!=='USER'){

      $('#detailContent').insertAdjacentHTML(
        'beforeend',
        '<button class="btn secondary" id="imp">Importer les titres d’épisodes</button>'
      );

    }

    if($('#imp')){

      $('#imp').onclick=()=>run(
        send('/api/admin/episodes/'+id,'POST')
          .then(r=>alert(r.count+' épisodes importés'))
      );

    }

    await comments(id).catch(()=>{});

    $('#fav').onclick=()=>me

      ?run(
        send('/api/favorites/'+id,fav?'DELETE':'PUT')
          .then(()=>{
            closeDetail();
            load(true);
          })
      )

      :openAuth();

    document.querySelectorAll('#detailContent [data-v]')
      .forEach(b=>{

        b.onclick=()=>run(
          play(videos[Number(b.dataset.v)])
        );

      });

  })());

});

// ===== LECTEUR VIDÉO =====

async function play(v){

  const el=$('#player');

  if(!el||!v?.url){

    alert('Source vidéo indisponible.');

    return;

  }

  let lastSaved=-1;

  el.hidden=false;

  hls?.destroy();

  hls=null;

  el.onloadedmetadata=()=>{

    const resume=Math.max(0,Number(v.seconds)||0);

    if(resume>0&&resume<el.duration){
      el.currentTime=resume;
    }

  };

  const save=()=>{

    if(!Number.isFinite(el.currentTime))return;

    const seconds=Math.floor(el.currentTime);

    if(seconds<0||Math.abs(seconds-lastSaved)<10)return;

    lastSaved=seconds;

    send('/api/progress/'+v.id,'PUT',{seconds}).catch(()=>{});

  };

  el.ontimeupdate=save;

  el.onpause=save;

  el.onended=()=>send('/api/progress/'+v.id,'PUT',{

    seconds:Math.floor(el.duration)

  }).catch(()=>{});

  if(v.url.split('?')[0].endsWith('.m3u8')){

    if(!window.Hls){

      await new Promise((resolve,reject)=>{

        const s=document.createElement('script');

        s.src='https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';

        s.onload=resolve;

        s.onerror=reject;

        document.head.append(s);

      });

    }

    if(Hls.isSupported()){

      hls=new Hls();

      hls.loadSource(v.url);

      hls.attachMedia(el);

    }

    else if(el.canPlayType('application/vnd.apple.mpegurl')){

      el.src=v.url;

    }

    else{

      alert('La lecture HLS n’est pas prise en charge sur cet appareil.');

      return;

    }

  }else{

    el.src=v.url;

  }

  el.play().catch(()=>{});

}

// ===== RAFRAÎCHISSEMENT DU COMPTE =====

const baseRefresh=refreshMe;

refreshMe=async function(){

  await baseRefresh();

  $('#adminBtn')?.remove();

  $('#profileBtn')?.remove();

  if(me&&me.role!=='USER'){

    $('#accountBtn').insertAdjacentHTML(
      'beforebegin',
      '<button class="btn secondary" id="adminBtn">Admin</button>'
    );

    $('#adminBtn').onclick=showAdmin;

  }

  if(me){

    $('#accountBtn').textContent='●';

    $('#accountBtn').title=me.email||'Compte';

    $('#accountBtn').onclick=()=>profile();

    $('#accountBtn').insertAdjacentHTML(
      'afterend',
      '<button class="btn secondary" id="logoutBtn" style="display:none">Déconnexion</button>'
    );

    $('#accountBtn').ondblclick=logout;

  }else{

    $('#accountBtn').textContent='↑';

    $('#accountBtn').onclick=openAuth;

  }

};

// ===== ADMINISTRATION =====

const baseAdmin=renderAdmin;

renderAdmin=async function(){

  $('#adminContent').innerHTML=
    '<div class="empty">Chargement...</div>';

  if(!me||me.role==='USER')return;

  const users=await api('/api/admin/users');

  const f=(n,p)=>
    `<input class="field" name="${n}" placeholder="${p}">`;

  $('#adminContent').innerHTML=`

    <form class="admin-panel" id="add">

      <h3>Ajouter un titre</h3>

      ${f('title','Titre')}

      <select class="field" name="kind">

        <option value="anime">anime</option>
        <option value="film">film</option>
        <option value="serie">serie</option>
        <option value="documentaire">documentaire</option>

      </select>

      ${f('year','Année')}
      ${f('genres','Genres')}
      ${f('poster','Affiche (https)')}
      ${f('synopsis','Synopsis')}

      <button class="btn">Ajouter</button>

    </form>

    <form class="admin-panel" id="edit">

      <h3>Modifier ou supprimer</h3>

      ${f('id','N° du titre')}
      ${f('title','Nouveau titre')}
      ${f('poster','Nouvelle affiche (https)')}
      ${f('synopsis','Nouveau synopsis')}

      <button class="btn" type="submit" value="PATCH">
        Modifier
      </button>

      <button class="btn danger" type="submit" value="DELETE">
        Supprimer
      </button>

    </form>

    <form class="admin-panel" id="vid">

      <h3>Ajouter une source vidéo</h3>

      ${f('anime_id','N° du titre')}
      ${f('label','Libellé')}
      ${f('season','Saison')}
      ${f('episode','Épisode')}
      ${f('url','URL HLS ou MP4 (https)')}
      ${f('licence','Justificatif de droits')}

      <button class="btn">Ajouter</button>

    </form>

    <div class="admin-panel">

      <h3>Utilisateurs</h3>

      ${users.map(u=>`

        <div class="rowline">

          <span class="grow">
            ${esc(u.email)} · ${u.role} · n° ${u.id}${u.active?'':' · désactivé'}
          </span>

          ${me.role==='OWNER'&&u.role!=='OWNER'?`

            <button class="btn"
                    data-u="${u.id}"
                    data-b='${JSON.stringify({role:u.role==='ADMIN'?'USER':'ADMIN'})}'>

              ${u.role==='ADMIN'?'Retirer admin':'Nommer admin'}

            </button>

            <button class="btn danger"
                    data-u="${u.id}"
                    data-b='${JSON.stringify({active:!u.active})}'>

              ${u.active?'Désactiver':'Activer'}

            </button>

          `:''}

        </div>

      `).join('')}

    </div>

  `;

  const submit=(sel,fn)=>$(sel).onsubmit=e=>{

    e.preventDefault();

    const d=Object.fromEntries(
      [...new FormData(e.target)].filter(x=>x[1])
    );

    run(fn(d,e.submitter?.value).then(()=>{

      alert('Enregistré');

      e.target.reset();

    }));

  };

  submit(
    '#add',
    d=>send('/api/admin/anime','POST',d)
      .then(r=>alert('Titre n° '+r.id))
  );

  submit(
    '#vid',
    d=>send('/api/admin/videos','POST',d)
  );

  submit(
    '#edit',
    ({id,...d},m)=>
      m==='DELETE'&&!confirm('Supprimer ce titre ?')
        ?Promise.reject(Error('Annulé'))
        :s