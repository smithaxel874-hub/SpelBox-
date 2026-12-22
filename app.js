/* SpelBox — interface d'accueil, catalogue et fonctions utilisateur */
let kind='',genre='',year='',hls;
const send=(path,method,body={})=>api(path,{method,body:JSON.stringify(body)});
const run=p=>p.catch(e=>alert(e.message));
let currentItems=[];
let currentView='home';

function card(item,index=0){
  const label=(item.language||item.audio||item.lang||'').toString().toLowerCase();
  const french=/fran[cç]ais|french|vf/.test(label);
  return `<article class="tile" data-id="${esc(item.id)}">
    ${poster(item.poster)}
    ${index<99?`<span class="rank">${index+1}</span>`:''}
    ${french?'<span class="lang">En français</span>':''}
    <div class="tile-info"><div class="tile-title">${esc(item.title)}</div><div class="tile-meta">${esc(item.kind||item.type||'')} ${item.year||''}</div></div>
  </article>`;
}

const itemKind=x=>String(x.kind||x.type||'').toLowerCase();
const isAnime=x=>itemKind(x)==='anime'||itemKind(x)==='animation';
const isFilm=x=>itemKind(x)==='film';

function shelf(title,items,id,tabNames=[]){
  if(!items.length)return '';
  return `<section class="shelf" id="${id}">
    <div class="section-head">
      <h2>${title}</h2>
      <a class="see-all" href="#allResults" data-show-all>Tout ›</a>
    </div>
    ${tabNames.length?`<div class="tabs">${tabNames.map((t,i)=>`<button class="tab ${i===0?'active':''}" data-shelf-tab="${esc(t)}">${esc(t)}</button>`).join('')}</div>`:''}
    <div class="shelf-track">${items.slice(0,16).map((x,i)=>card(x,i)).join('')}</div>
  </section>`;
}

function renderHome(items){
  const animes=items.filter(isAnime);
  const films=items.filter(isFilm);
  const series=items.filter(x=>itemKind(x)==='serie');
  const docs=items.filter(x=>itemKind(x)==='documentaire');

  let html='';
  html+=shelf('Animes tendance',animes,'animes',['En diffusion','TOP 100','Automne 2025','Été 2026']);
  html+=shelf('Films tendance',films,'films',['Films','Nouveauté','Hollywood','Nollywood','Anime']);
  html+=shelf('Séries à découvrir',series,'series');
  html+=shelf('Documentaires',docs,'documentaires');

  if(!html)html='<div class="empty">Aucun contenu disponible pour le moment.</div>';

  $('#catalog').innerHTML=html;
  $('#allResults').innerHTML=items.map((x,i)=>card(x,i)).join('')||'<div class="empty">Aucun contenu.</div>';
  $('#resultCount').textContent=`${items.length} titres chargés`;
  $('#moreBtn').classList.toggle('hidden',items.length<24);

  document.querySelectorAll('[data-shelf-tab]').forEach(b=>b.addEventListener('click',()=>{
    b.parentElement.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');

    const name=b.dataset.shelfTab;
    const section=b.closest('.shelf');
    const track=section.querySelector('.shelf-track');
    const source=section.id==='animes'?animes:films;

    /* Les onglets sont des raccourcis de navigation visuelle.
       Le catalogue ne contient pas de métadonnées de saison ou de popularité
       pour les trier réellement. */

    if(name==='TOP 100')track.innerHTML=source.slice(0,100).map((x,i)=>card(x,i)).join('');
    else track.innerHTML=source.slice(0,16).map((x,i)=>card(x,i)).join('');
  }));

  document.querySelectorAll('[data-show-all]').forEach(a=>a.onclick=()=>$('#allResults').scrollIntoView({behavior:'smooth'}));
}

async function load(reset=true){
  if(reset)page=1;

  try{
    const params=new URLSearchParams({q:query,page,kind,genre,year});
    const items=await api('/api/anime?'+params);

    if(reset)currentItems=[];
    currentItems=currentItems.concat(items);

    if(currentView==='home'&&!query&&!kind&&!genre&&!year&&page===1){
      renderHome(items);
    }else{
      $('#catalog').innerHTML='';
      $('#allResults').innerHTML=currentItems.map((x,i)=>card(x,i)).join('')||'<div class="empty">Aucun titre trouvé.</div>';
      $('#catalog').innerHTML='<div class="empty">Résultats du catalogue ci-dessous.</div>';
      $('#resultCount').textContent=`${currentItems.length} résultat(s)`;
      $('#moreBtn').classList.toggle('hidden',items.length<24);
    }

    $('#moreBtn').classList.toggle('hidden',items.length<24);

  }catch(e){
    $('#catalog').innerHTML=`<div class="empty">${esc(e.message)}</div>`;
  }
}

function applyFilter(k='',g=''){
  kind=k;
  genre=g;
  year='';
  query='';
  $('#search').value='';
  currentView='results';

  document.querySelectorAll('#catalogTabs .tab').forEach(b=>b.classList.toggle('active',b.dataset.kind===kind));

  load(true);
  $('#allResults').scrollIntoView({behavior:'smooth',block:'start'});
}

$('#search').addEventListener('input',e=>{
  query=e.target.value.trim();
  currentView=query?'results':'home';

  clearTimeout(window.spelSearchTimer);
  window.spelSearchTimer=setTimeout(()=>load(true),280);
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

$('#moreBtn').addEventListener('click',()=>{
  page++;
  load(false);
});

document.querySelectorAll('#catalogTabs [data-kind]').forEach(b=>b.addEventListener('click',()=>applyFilter(b.dataset.kind,'')));

document.querySelectorAll('.category[data-kind],.category[data-genre]').forEach(b=>b.addEventListener('click',()=>applyFilter(b.dataset.kind||'',b.dataset.genre||'')));

document.querySelectorAll('.links a[href="#animes"],.links a[href="#films"]').forEach(a=>a.addEventListener('click',()=>{}));

document.querySelectorAll('[data-go]').forEach(l=>l.addEventListener('click',e=>{
  e.preventDefault();

  run((async()=>{
    if(!me){
      openAuth();
      return;
    }

    currentView='results';
    showHome();

    const items=await api('/api/'+l.dataset.go);

    $('#catalog').innerHTML='<div class="empty">Votre sélection est affichée ci-dessous.</div>';
    $('#allResults').innerHTML=items.map((x,i)=>card(x,i)).join('')||'<div class="empty">Rien pour le moment.</div>';
    $('#resultCount').textContent=`${items.length} titre(s)`;
    $('#moreBtn').classList.add('hidden');
    $('#allResults').scrollIntoView({behavior:'smooth'});
  })());
}));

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

document.addEventListener('click',e=>{
  const c=e.target.closest('[data-id]');
  if(!c)return;

  run((async()=>{
    const id=c.dataset.id;
    const a=await api('/api/anime/'+id);
    const videos=me?await api('/api/videos/'+id):[];
    const fav=me&&(await api('/api/favorites')).some(f=>f.id==id);

    $('#detailContent').innerHTML=`
      <h2>${esc(a.title)}</h2>
      <p class="muted tiny">${esc(a.genres||'')} ${a.year||''}</p>
      <div style="max-width:170px;margin:12px 0">${poster(a.poster)}</div>
      <p>${esc(a.synopsis||'Aucun synopsis disponible.')}</p>
      <p style="margin:14px 0">
        <button class="btn" id="fav">${fav?'Retirer des favoris':'Ajouter aux favoris'}</button>
      </p>
      <div>
        ${videos.map((v,i)=>`<button class="btn secondary" data-v="${i}">▶ ${esc(v.label)}</button>`).join(' ')||`<p class="muted tiny">${me?'Aucune source autorisée.':'Connectez-vous pour accéder aux fonctions de lecture.'}</p>`}
      </div>
      <video id="player" controls playsinline hidden></video>`;

    $('#detailModal').classList.add('show');

    const eps=await api('/api/episodes/'+id).catch(()=>[]);

    if(eps.length){
      $('#detailContent').insertAdjacentHTML('beforeend',`
        <details style="margin-top:15px">
          <summary>${eps.length} épisodes</summary>
          ${eps.map(x=>`<p class="tiny">S${x.season}E${x.episode} ${esc(x.title||'')}</p>`).join('')}
        </details>`);
    }

    if(me&&me.role!=='USER'){
      $('#detailContent').insertAdjacentHTML('beforeend','<button class="btn secondary" id="imp">Importer les titres d’épisodes</button>');
    }

    if($('#imp')){
      $('#imp').onclick=()=>run(send('/api/admin/episodes/'+id,'POST').then(r=>alert(r.count+' épisodes importés')));
    }

    await comments(id).catch(()=>{});

    $('#fav').onclick=()=>me
      ?run(send('/api/favorites/'+id,fav?'DELETE':'PUT').then(()=>{
        closeDetail();
        load(true);
      }))
      :openAuth();

    document.querySelectorAll('#detailContent [data-v]').forEach(b=>{
      b.onclick=()=>run(play(videos[Number(b.dataset.v)]));
    });

  })());
});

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
    if(resume>0&&resume<el.duration)el.currentTime=resume;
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

const baseRefresh=refreshMe;

refreshMe=async function(){
  await baseRefresh();

  $('#adminBtn')?.remove();
  $('#profileBtn')?.remove();

  if(me&&me.role!=='USER'){
    $('#accountBtn').insertAdjacentHTML('beforebegin','<button class="btn secondary" id="adminBtn">Admin</button>');
    $('#adminBtn').onclick=showAdmin;
  }

  if(me){
    $('#accountBtn').textContent='●';
    $('#accountBtn').title=me.email||'Compte';
    $('#accountBtn').onclick=()=>profile();
    $('#accountBtn').insertAdjacentHTML('afterend','<button class="btn secondary" id="logoutBtn" style="display:none">Déconnexion</button>');
    $('#accountBtn').ondblclick=logout;
  }
  else{
    $('#accountBtn').textContent='↑';
    $('#accountBtn').onclick=openAuth;
  }
};

const baseAdmin=renderAdmin;

renderAdmin=async function(){
  $('#adminContent').innerHTML='<div class="empty">Chargement...</div>';

  if(!me||me.role==='USER')return;

  const users=await api('/api/admin/users');

  const f=(n,p)=>`<input class="field" name="${n}" placeholder="${p}">`;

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
      <button class="btn" type="submit" value="PATCH">Modifier</button>
      <button class="btn danger" type="submit" value="DELETE">Supprimer</button>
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
            <button class="btn" data-u="${u.id}" data-b='${JSON.stringify({role:u.role==='ADMIN'?'USER':'ADMIN'})}'>
              ${u.role==='ADMIN'?'Retirer admin':'Nommer admin'}
            </button>
            <button class="btn danger" data-u="${u.id}" data-b='${JSON.stringify({active:!u.active})}'>
              ${u.active?'Désactiver':'Activer'}
            </button>
          `:''}
        </div>
      `).join('')}
    </div>`;

  const submit=(sel,fn)=>$(sel).onsubmit=e=>{
    e.preventDefault();

    const d=Object.fromEntries([...new FormData(e.target)].filter(x=>x[1]));

    run(fn(d,e.submitter?.value).then(()=>{
      alert('Enregistré');
      e.target.reset();
    }));
  };

  submit('#add',d=>send('/api/admin/anime','POST',d).then(r=>alert('Titre n° '+r.id)));

  submit('#vid',d=>send('/api/admin/videos','POST',d));

  submit('#edit',({id,...d},m)=>
    m==='DELETE'&&!confirm('Supprimer ce titre ?')
      ?Promise.reject(Error('Annulé'))
      :send('/api/admin/anime/'+Number(id),m,d)
  );

  document.querySelectorAll('[data-u]').forEach(b=>
    b.onclick=()=>run(
      send('/api/owner/users/'+b.dataset.u,'PATCH',JSON.parse(b.dataset.b)).then(renderAdmin)
    )
  );

  const u=await api('/api/admin/usage').catch(()=>null);
  const s=await api('/api/settings').catch(()=>({}));
  const owner=me.role==='OWNER';

  if(u){
    $('#adminContent').insertAdjacentHTML('afterbegin',`
      <div class="admin-panel">
        <h3>Statistiques</h3>
        <p>Comptes ${u.comptes} · Favoris ${u.favoris} · Commentaires ${u.commentaires} · Lectures ${u.lectures}</p>
        ${(u.top||[]).map(t=>`<p class="tiny">${esc(t.title)} : ${t.n}</p>`).join('')}
      </div>
    `);
  }

  if(owner){
    $('#adminContent').insertAdjacentHTML('afterbegin',`
      <form class="admin-panel" id="set">
        <h3>Paramètres</h3>
        <input class="field" name="announcement" placeholder="Annonce" value="${esc(s.announcement||'')}">
        <select class="field" name="registration">
          <option value="open">Inscriptions ouvertes</option>
          <option value="closed" ${s.registration==='closed'?'selected':''}>Inscriptions fermées</option>
        </select>
        <button class="btn">Enregistrer</button>
      </form>

      <form class="admin-panel" id="reset">
        <h3>Mot de passe oublié</h3>
        <input class="field" name="id" type="number" placeholder="N° du compte" required>
        <button class="btn">Créer un mot de passe temporaire</button>
      </form>
    `);
  }

  if(owner){
    $('#set').onsubmit=e=>{
      e.preventDefault();
      run(send('/api/owner/settings','PUT',Object.fromEntries(new FormData(e.target))).then(()=>alert('Enregistré')));
    };

    $('#reset').onsubmit=e=>{
      e.preventDefault();
      run(send('/api/owner/users/'+Number(new FormData(e.target).get('id'))+'/reset','POST').then(r=>
        prompt('Mot de passe temporaire à transmettre :',r.password)
      ));
    };
  }
};

async function comments(id){
  $('#comments')?.remove();

  const list=await api('/api/comments/'+id);

  $('#detailContent').insertAdjacentHTML('beforeend',`
    <div id="comments" style="margin-top:18px">
      <h3>Commentaires</h3>

      ${list.map(c=>`
        <div class="rowline">
          <span class="grow">
            <b>${esc(c.author)}</b> ${esc(c.body)}
          </span>
          ${me&&(c.mine||me.role!=='USER')?`
            <button class="btn ghost" data-del="${c.id}">✕</button>
          `:''}
        </div>
      `).join('')}

      ${me?`
        <form id="say">
          <input class="field" name="body" maxlength="1000" placeholder="Votre commentaire" required>
          <button class="btn">Publier</button>
        </form>
      `:''}
    </div>
  `);

  if(me){
    $('#say').onsubmit=e=>{
      e.preventDefault();
      run(send('/api/comments/'+id,'POST',{body:e.target.body.value}).then(()=>comments(id)));
    };
  }

  document.querySelectorAll('[data-del]').forEach(b=>
    b.onclick=()=>run(send('/api/comments/'+b.dataset.del,'DELETE').then(()=>comments(id)))
  );
}

function profile(){
  $('#detailContent').innerHTML=`
    <h2>Mon profil</h2>
    <p>${esc(me.email)}</p>
    <button class="btn secondary" id="logoutNow">Déconnexion</button>

    <form id="pw" style="margin-top:15px">
      <input class="field" type="password" name="current" placeholder="Mot de passe actuel" required>
      <input class="field" type="password" name="password" placeholder="Nouveau mot de passe" minlength="10" required>
      <button class="btn">Changer</button>
    </form>

    <p class="muted tiny">Mot de passe oublié : utilisez le lien de réinitialisation sur l'écran de connexion.</p>
  `;

  $('#detailModal').classList.add('show');

  $('#logoutNow').onclick=()=>run(logout().then(closeDetail));

  $('#pw').onsubmit=e=>{
    e.preventDefault();

    run(send('/api/password','POST',Object.fromEntries(new FormData(e.target))).then(()=>{
      alert('Mot de passe changé');
      closeDetail();
    }));
  };
}

api('/api/settings').then(s=>{
  if(s.announcement){
    $('#home').insertAdjacentHTML('afterbegin',`
      <div class="wrap" style="padding-top:10px">
        <div class="admin-panel">${esc(s.announcement)}</div>
      </div>
    `);
  }
}).catch(()=>{});

$('#authForm').insertAdjacentHTML('beforeend',`
  <button type="button" class="btn ghost" id="forgot" style="margin:10px 0">
    Mot de passe oublié
  </button>
`);

$('#forgot').onclick=()=>run(
  send('/api/forgot','POST',{email:$('#email').value}).then(()=>
    alert('Si ce compte existe, un e-mail a été envoyé.')
  )
);

const token=location.hash.startsWith('#reset=')&&location.hash.slice(7);

if(token){
  history.replaceState(null,'','/');

  $('#detailContent').innerHTML=`
    <h2>Nouveau mot de passe</h2>
    <form id="rs">
      <input class="field" type="password" name="password" minlength="10" required>
      <button class="btn">Valider</button>
    </form>
  `;

  $('#detailModal').classList.add('show');

  $('#rs').onsubmit=e=>{
    e.preventDefault();

    run(send('/api/reset','POST',{
      token,
      password:e.target.password.value
    }).then(()=>{
      closeDetail();
      openAuth();
    }));
  };
}

refreshMe().then(()=>load(true)).catch(e=>{
  $('#catalog').innerHTML=`<div class="empty">${esc(e.message)}</div>`;
});