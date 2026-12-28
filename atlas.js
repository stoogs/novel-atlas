"use strict";
const data = window.ATLAS;
const main = document.querySelector("#main");
const splitReader = matchMedia("(min-width: 901px) and (min-height: 660px)");
const works = new Map(data.works.map(work => [work.id, work]));
const authors = new Map(data.authors.map(author => [author.id, author]));
const guideIds = Object.keys(data.guides).sort((left,right) => (data.guides[left].year ?? Infinity) - (data.guides[right].year ?? Infinity));
const palette = ["#1829c3","#162070","#152057","#071130"];
const PAGE = 24;
const facets = [
  ["collection","Reading list"],["genre","Genre"],["region","Literary country"],
  ["place","Story setting"],["status","Guide status"],["author","Author"],["kind","Form"],["lens","Literary lens"],
  ["theme","Theme"],["difficulty","Difficulty"],["effort","Effort"],["depth","Depth"],
];
const defaultShelf = {query:"", ...Object.fromEntries(facets.map(([id])=>[id,""])),
  sort:"title", dated:false, view:"grid", page:1, scroll:0};
const scoreFields = ["difficulty","effort","depth"];
const bands = {
  difficulty:["Accessible","Measured","Demanding"],
  effort:["Lighter commitment","Steady commitment","Sustained commitment"],
  depth:["A focused question","Several lines of inquiry","Rich on rereading"],
};
const scoreLabel = (field,value)=>bands[field][Number(value)-1];
const sortLabels = {
  title:"Title (A–Z)", written:"Written (earliest first)", "written-late":"Written (latest first)",
  published:"Published (earliest first)", "published-late":"Published (latest first)",
  difficulty:"Difficulty (accessible first)", effort:"Effort (shorter first)", depth:"Depth (richest first)",
  pages:"Book length (shortest first)", duration:"Reading time (shortest first)",
};
const listCount = data.works.length;
const writtenCount = data.counts.metadata.written;
const storeKey = "novel-atlas-review-v1"+(browserStorage ? ":"+atlasPath : "");
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storeKey) || "{}"); } catch {}
const shelf = {...defaultShelf, ...saved.shelf};
let resume = saved.resume || "";
let active = "";
let libraryQuery;
let scrollTimer;
let lastRoute = "";
let readingPositions = new Map(Object.entries(saved.positions || {}));
const openSections = new Map();
history.scrollRestoration = "manual";

function persist() {
  try { localStorage.setItem(storeKey, JSON.stringify({shelf,resume,positions:Object.fromEntries(readingPositions)})); } catch {}
}

const s = value => String(value ?? "").replace(/[&<>"']/g, symbol => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[symbol]));
const normal = value => String(value ?? "").toLocaleLowerCase().replaceAll("ł","l").normalize("NFKD")
  .replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const book = id => "#/book/" + id;
const person = id => "#/author/" + id;
const href = (url,label,cls="") => '<a class="' + cls + '" href="' + url + '">' + s(label) + '</a>';
const button = (label, id) => '<button class="button outline" id="' + id + '">' + s(label) + '</button>';
const meta = text => '<p class="metadata">' + s(text) + '</p>';
const eyebrow = text => '<p class="eyebrow">' + s(text) + '</p>';
const colour = id => palette[Array.from(id).reduce((sum,c)=>sum+c.codePointAt(0),0)%palette.length];
const status = work => work.coverStatus === "guide" ? "Guide" : work.disposition === "pending" ? "Pending" : "Indexed";
const title = id => works.get(id)?.title;
const guide = id => data.guides[id];
const readingLength = id => data.readingLengths[id];
const durationText = length => length.minHours === length.maxHours
  ? length.minHours+" h" : length.minHours+"–"+length.maxHours+" h";
const lengthText = length => "About "+length.roundedPages.toLocaleString()+" pages · "+durationText(length)+" to read";
const searchable = data.works.map(work => {
  const author = authors.get(work.authorId);
  const g = guide(work.id);
  const parts = [work.title, work.raw, ...work.aliases, author?.name, ...(author?.aliases || []),
    work.kind, g?.original, g?.setting, g?.language, ...(g?.tags || []), ...work.regions, ...work.places, ...work.genres, ...work.lenses];
  return {work, text:normal(parts.join(" "))};
});
const alphabetic = [...searchable].sort((a,b) => a.work.title.localeCompare(b.work.title,"en",{sensitivity:"base",numeric:true}));
const allKinds = [...new Set(data.works.map(work => work.kind))].sort();
const allTags = [...new Set(Object.values(data.guides).flatMap(g => g.tags))].sort();
const facetValues = {
  genre:"genres", region:"regions",place:"places",lens:"lenses",
};
const optionsFor = field => [...new Set(data.works.flatMap(work=>work[facetValues[field]]))].sort()
  .map(value=>[value,value]);
const allAuthors = [...data.authors].sort((a,b) => a.name.localeCompare(b.name,"en",{sensitivity:"base"}));

function byAuthor(entries) {
  const groups = new Map();
  for (const {work} of entries) {
    const id = work.authorId || "";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(work);
  }
  return [...groups].sort(([a],[b]) =>
    (authors.get(a)?.name || "Collective work").localeCompare(authors.get(b)?.name || "Collective work", "en"));
}

function authorTree(groups) {
  return '<div class="author-tree">'+groups.map(([id,books]) =>
    '<details'+(groups.length <= 3 ? ' open' : '')+'><summary>'+
    s(authors.get(id)?.name || "Collective work")+' <small>'+books.length+'</small></summary>'+
    (id ? href(person(id),"Author profile","text-link") : '')+
    '<ul>'+books.map(work => '<li>'+thumb(work.id)+href(book(work.id),work.title)+tagsFor(work)+'</li>').join("")+'</ul></details>'
  ).join("")+'</div>';
}

function sculpture(){
  return '<canvas class="sculpture" aria-hidden="true"></canvas>';
}

// Draw a stack of page edges that turns as the pointer travels across the exhibition.
function mountArt(){
  const canvas = main.querySelector(".sculpture");
  if (!canvas) return;
  const host = canvas.parentElement, ctx = canvas.getContext("2d");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let tx=0,ty=0,x=0,y=0,frame=0,visible=false,last=0;
  host.addEventListener("pointermove",e=>{
    const box=host.getBoundingClientRect();
    tx=(e.clientX-box.left)/box.width-.5;
    ty=(e.clientY-box.top)/box.height-.5;
  });
  host.addEventListener("pointerleave",()=>{tx=ty=0;});
  function draw(now){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const scale=Math.min(devicePixelRatio,2);
    if(canvas.width!==Math.round(w*scale) || canvas.height!==Math.round(h*scale)){
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    }
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.clearRect(0,0,w,h);
    const t=motion.matches ? 0 : now*.00036;
    x+=(tx-x)*.085; y+=(ty-y)*.085;
    ctx.translate(w*.53,h*.49);
    ctx.scale(w/800,h/380);
    ctx.globalCompositeOperation="lighter";
    for(let i=0;i<155;i++){
      const u=i/154;
      const a= u*3.95-1.35+.25*Math.sin(t)+x*.64;
      const cx=(u-.5)*660,cy=Math.sin(6.1*u+.65)*60-18+Math.sin(t+u*4)*20+y*52;
      const rx=110*Math.cos(a),ry=186*Math.sin(a);
      const vx=153*Math.sin(a+.5),vy=-146*Math.cos(a+.25);
      const light=Math.pow(.5+.5*Math.cos(13*u-1.1+t*.6),3);
      ctx.strokeStyle='rgba('+Math.floor(22+80*light)+','+Math.floor(58+100*light)+',255,'+(.48+.32*light)+')';
      ctx.lineWidth=1.25;
      ctx.beginPath();
      ctx.moveTo(cx-rx-vx,cy-ry-vy);
      ctx.bezierCurveTo(cx-rx*.55-vx+45,cy-ry*.55-vy-30,cx+rx*.55-vx,cy+ry*.55-vy+38,cx+rx-vx,cy+ry-vy);
      ctx.lineTo(cx+rx+vx,cy+ry+vy);
      ctx.bezierCurveTo(cx+rx*.55+vx,cy+ry*.55+vy+38,cx-rx*.55+vx+45,cy-ry*.55+vy-30,cx-rx+vx,cy-ry+vy);
      ctx.closePath();
      ctx.stroke();
    }
  }
  function tick(now){
    if (!canvas.isConnected || !visible || motion.matches) return;
    if(now-last>=32){ draw(now);last=now; }
    frame=requestAnimationFrame(tick);
  }
  function sync(){
    cancelAnimationFrame(frame);
    if (!visible) return;
    draw(performance.now());
    if(!motion.matches) frame=requestAnimationFrame(tick);
  }
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  const resize=new ResizeObserver(sync);
  observer.observe(canvas);resize.observe(canvas);
  motion.addEventListener("change",sync);
  unmountArt=()=>{ cancelAnimationFrame(frame); observer.disconnect(); resize.disconnect(); motion.removeEventListener("change",sync); };
}
let unmountArt=()=>{};

function thumb(id) {
  const art = data.covers[id];
  return art ? '<img class="record-art" src="'+art.asset+'" alt="" loading="lazy">' : "";
}

function folio(id, extra="") {
  const work = works.get(id);
  const cover = data.covers[id];
  if (cover?.url || cover?.source) {
    return '<div class="folio illustrated historical '+extra+'" aria-hidden="true"><img src="./'+cover.asset+'" alt="" loading="lazy" decoding="async"></div>';
  }
  const art = cover ? '<img src="./'+cover.asset+'" alt="" loading="lazy" decoding="async">' : "";
  return '<div class="folio '+extra+(cover?.source ? " illustrated historical" : cover ? " illustrated" : "")+'" style="--cloth:'+colour(id)+'" aria-hidden="true">'+art+
    '<span class="ornament">✧</span><b>'+s(work.title)+'</b><span class="folio-by">'+s(work.author)+'</span></div>';
}
function paragraphs(text){
  return text.split(/\n\s*\n/).map(p => '<p'+(p.startsWith("Pause for ") ? ' class="pause"' : '')+'>'+s(p)
    .replace(/\[([a-z0-9 -]+)\]/g,(_,ids) => ids.split(" ").map(id =>
      '<a class="cite" href="#/sources/'+id+'" aria-label="Source: '+s(data.sources[id].title)+'">['+(Object.keys(data.sources).indexOf(id)+1)+']</a>').join(""))+'</p>').join("");
}
function pageHead(label,heading,desc=""){
  return '<div class="page-head">'+eyebrow(label)+'<h1>'+s(heading)+'</h1>'+(desc ? '<p>'+s(desc)+'</p>' : '')+'</div>';
}
function footer(){
  return '<footer class="atlas-footer"><nav class="wrap footer-nav" aria-label="Footer navigation">'+
    href("#/library","Library")+href("#/lists","Lists")+href("#/influences","Influences")+href("#/tracker","Tracker")+href("#/club","WC Book Club")+href("#/paths","Reading paths")+
    href("#/sources","Sources")+'<button type="button" data-back-top>Back to top ↑</button></nav></footer>';
}

let picks=[], featured=0;
const discoveryKey=storeKey+":last-twelve";
function drawNovels(){
  let last=picks;
  try { last=JSON.parse(localStorage.getItem(discoveryKey)||"null") || last; } catch {}
  const previous=new Set(Array.isArray(last) ? last.slice(0,12) : []);
  const pool=guideIds.filter(id=>!previous.has(id) && /\bnovel\b/i.test(guide(id).form) &&
    /^novel( candidate)?$/i.test(works.get(id).kind));
  picks=[];
  while(picks.length<12 && pool.length) {
    const id=pool.splice(Math.floor(Math.random()*pool.length),1)[0];
    if(!picks.some(other=>works.get(other).authorId===works.get(id).authorId)) picks.push(id);
  }
  featured=0;
  try { localStorage.setItem(discoveryKey,JSON.stringify(picks)); } catch {}
}
function invitation(id,short=false){
  const intro=guide(id).parts["Why open it?"].replace(/\[[^\]]+\]/g,"").trim();
  if(!short) return s(intro);
  const sentences=Array.from(new Intl.Segmenter("en",{granularity:"sentence"}).segment(intro),x=>x.segment);
  return s(sentences[0].length<55 ? sentences.slice(0,2).join("") : sentences[0]);
}
function spotlight(){
  const id=picks[featured], w=works.get(id);
  return '<a class="focus-art" href="'+book(id)+'" aria-label="Open '+s(w.title)+'">'+coverMark(id)+folio(id)+'</a>'+
    '<div class="focus-copy">'+eyebrow('Discover · '+String(featured+1).padStart(2,"0")+' / 12')+
    '<h1>'+href(book(id),w.title)+'</h1><p class="focus-by">'+byline(w)+' · '+s(publicationDate(w))+'</p>'+
    '<p class="focus-blurb">'+invitation(id)+'</p><div class="cluster">'+href(book(id),"Open guide →","button")+
    '<span class="metadata">'+durationText(readingLength(id))+' · '+s(scoreLabel("difficulty",data.readings[id].difficulty))+'</span></div></div>';
}
function shelfLanding(){
  const state=readingSnapshots.get("tracker")?.state;
  const owned=Object.entries(state?.holdings||{}).filter(([,h])=>h.status==="owned").reverse();
  if(!owned.length) return "";
  owned.sort(([a],[b])=>Number(state.books[b]?.status==="reading")-Number(state.books[a]?.status==="reading"));
  return '<section class="landing-shelf wrap"><div class="draw-head"><h2>My shelf <small>'+owned.length+'</small></h2>'+
    href("#/tracker/shelf","Manage shelf ↗","text-link")+'</div><div class="shelf-reel">'+owned.map(([id,item])=>{
      const w=works.get(id);
      return '<a href="'+(w?book(id):"#/tracker/shelf")+'">'+coverMark(id)+
        (w?folio(id):'<div class="manual-spine">'+s(item.title)+'</div>')+'<span>'+s(w?.title||item.title)+'</span></a>';
    }).join("")+'</div></section>';
}
function home(){
  drawNovels();
  const tiles=picks.map((id,i)=>'<article class="pick"><a href="'+book(id)+'">'+coverMark(id)+
    '<div class="pick-art">'+folio(id)+'</div><h3>'+s(title(id))+'</h3></a>'+
    '<div class="metadata">'+byline(works.get(id))+' · '+durationText(readingLength(id))+'</div>'+
    '<p>'+invitation(id,true)+'</p><button class="peek" data-peek="'+i+'">Preview ↑</button></article>').join("");
  return shelfLanding()+'<section class="discover dark">'+sculpture()+
    '<div class="wrap"><div class="spotlight" aria-live="polite">'+spotlight()+'</div>'+
    '<div class="spot-controls"><button data-turn="-1" aria-label="Previous novel">←</button>'+
    '<button data-turn="1" aria-label="Next novel">→</button><button data-draw>Shuffle twelve ↻</button>'+
    (works.has(resume)?href(book(resume),"Resume "+title(resume),"resume-guide"):"")+'</div></div></section>'+
    '<section class="wrap selection"><div class="draw-head"><h2>Twelve to explore</h2>'+href("#/library","Browse all novels","text-link")+
    '</div><div class="picks">'+tiles+'</div><div class="draw-head"><button class="button" data-draw>Another twelve ↻</button>'+
    href("#/compare","Compare two narrators","text-link")+'</div></section>'+footer();
}
document.addEventListener("click",event=>{
  const target=event.target.closest("[data-turn],[data-peek],[data-draw],.brand");
  if(!target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if(target.matches(".brand")){
    if(active!=="")return;
    event.preventDefault();
    render();
  } else if(target.matches("[data-draw]")){
    render();
    main.querySelector(".discover").scrollIntoView();
  } else {
    featured=target.hasAttribute("data-peek")?Number(target.dataset.peek):(featured+Number(target.dataset.turn)+12)%12;
    main.querySelector(".spotlight").innerHTML=spotlight();
    if(target.hasAttribute("data-peek")){
      main.querySelector(".discover").scrollIntoView();
      main.querySelector(".focus-art").focus({preventScroll:true});
    }
  }
});

function facet([id,label]){
  return '<label class="label" for="'+id+'">'+label+'<select id="'+id+'"></select></label>';
}

function library(){
  const sorting=Object.entries(sortLabels).map(([id,label])=>
    '<option value="'+id+'"'+(id===shelf.sort?' selected':'')+'>'+s(label)+'</option>').join("");
  const advanced=facets.slice(5).some(([id])=>shelf[id]);
  return '<section class="wrap">'+pageHead("The index","Library","Explore by composition, publication, literary country or genre.")+
    '<div class="filters"><div class="filter-fields"><label class="label search-label" for="query">Search<input id="query" type="search" placeholder="Title, author, genre, theme or place" value="'+s(shelf.query)+'"></label>'+
    '<label class="label" for="sort">Order by<select id="sort">'+sorting+'</select></label>'+
    facets.slice(1,5).map(facet).join("")+'</div>'+
    '<div class="cluster filter-hint">'+facet(facets[0])+'<label class="label"><input type="checkbox" id="dated"'+(shelf.dated?' checked':'')+
    '> Sourced writing dates only</label>'+href("#/paths","Reading paths →","text-link")+'</div>'+
    '<details class="advanced"'+(advanced?' open':'')+'><summary>More filters</summary><div class="filter-fields">'+
    facets.slice(5).map(facet).join("")+'</div></details>'+
    '<p class="metadata" id="sort-note"></p><div class="filter-bottom"><div class="cluster" id="selections"></div>'+
    '<div class="cluster"><span class="metadata" id="results-count" role="status" aria-live="polite"></span>'+
    button("Reset filters","reset")+button("List view","view")+button("Authors and books","author-view")+'</div></div></div>'+
    '<div class="results" id="results"></div></section>'+footer();
}

function facetSpecs(){
  return [
    ["collection",Object.entries(data.lists).map(([id,g])=>[id,g.name]),x=>x.lists],
    ["status",["Guide","Indexed","Pending"].map(x=>[x,x]),status],
    ["author",allAuthors.map(x=>[x.id,x.name]),x=>x.authorId],
    ["kind",allKinds.map(x=>[x,x]),x=>x.kind],
    ["theme",allTags.map(x=>[x,x]),x=>guide(x.id)?.tags || []],
    ...Object.entries(facetValues).map(([field,key])=>[field,optionsFor(field),x=>x[key]]),
    ...scoreFields.map(field=>[field,bands[field].map((label,index)=>[String(index+1),label]),
      x=>String(data.readings[x.id]?.[field] ?? "")]),
  ];
}

function orderValue(work){
  if(shelf.sort.startsWith("written")){
    const edge=shelf.sort.endsWith("-late")?"end":"start";
    return work.written?.[edge];
  }
  if(shelf.sort.startsWith("published")) return work.publication?.year ?? undefined;
  if(shelf.sort==="pages") return readingLength(work.id)?.pages;
  if(shelf.sort==="duration") return readingLength(work.id)?.maxHours;
  return data.readings[work.id]?.[shelf.sort];
}

function publicationDate(work){
  const publication=work.publication;
  if(!publication) return "";
  return publication.label ?? (publication.year<0 ? Math.abs(publication.year)+" BCE" : String(publication.year));
}

function dateLine(work){
  const publication=work.publication;
  if(shelf.sort.startsWith("written") || shelf.dated){
    return work.written ? "Written "+work.written.dates : "Writing date unverified";
  }
  if(shelf.sort.startsWith("published")){
    return publication ? publicationDate(work)+(publication.basis==="provisional"?" · provisional":"") : "Publication date open";
  }
  if(scoreFields.includes(shelf.sort)){
    return scoreLabel(shelf.sort,data.readings[work.id]?.[shelf.sort]) ?? "Reading profile unassessed";
  }
  if(["pages","duration"].includes(shelf.sort)){
    const length=readingLength(work.id);
    return length ? lengthText(length) : "Reading estimate pending";
  }
  return work.genres.slice(0,2).join(" · ");
}

function results(resetPage=false, moveFocus=false){
  if(resetPage) shelf.page=1;
  const specs=facetSpecs();
  const constraints = {
    query: x=>normal(shelf.query).split(" ").every(term=>x.text.includes(term)),
    dated: x=>!shelf.dated || x.work.written,
    ...Object.fromEntries(specs.map(([field,,read])=>[field,x=>!shelf[field] || [read(x.work)].flat().includes(shelf[field])])),
  };
  const matching = except => alphabetic.filter(x=>Object.entries(constraints).every(([name,check])=>except===name || check(x)));
  for(const [field,options,read] of specs){
    const counts = new Map();
    const pool = matching(field);
    for(const x of pool) {
      for(const value of [read(x.work)].flat()) counts.set(value, (counts.get(value)||0)+1);
    }
    document.getElementById(field).innerHTML='<option value="">All ('+pool.length+')</option>'+
      options.filter(([id])=>counts.has(id) || id===shelf[field]).map(([id,name])=>
        '<option value="'+s(id)+'"'+(id===shelf[field]?' selected':'')+'>'+s(name)+' ('+(counts.get(id)||0)+')</option>').join("");
  }
  const selected = ["query",...facets.map(([field])=>field)].filter(field=>shelf[field]);
  document.getElementById("selections").innerHTML=selected.map(field=>{
    const name = field==="collection" ? data.lists[shelf[field]]?.name : field==="author" ? authors.get(shelf[field])?.name : scoreFields.includes(field) ? scoreLabel(field,shelf[field]) : shelf[field];
    return '<button class="button outline" data-remove="'+field+'" aria-label="Remove filter '+s(name)+'">'+s(name)+' ×</button>';
  }).join("");
  const found = matching();
  if(shelf.sort!=="title"){
    const reverse=shelf.sort.endsWith("-late") || shelf.sort==="depth";
    found.sort((a,b)=>{
      const x=orderValue(a.work),y=orderValue(b.work);
      if(x===undefined) return y===undefined?0:1;
      if(y===undefined) return -1;
      return reverse?y-x:x-y;
    });
  }
  const explanation = shelf.sort.startsWith("written") || shelf.dated ?
    writtenCount+" sourced writing dates. Unknown composition dates appear last." :
    shelf.sort.startsWith("published") ? "A provisional year is an index lead. Undated works appear last." :
    scoreFields.includes(shelf.sort) ? "Reading estimates are available for books with guides. Unassessed books appear last." :
    shelf.sort==="pages" ? "Lengths are rounded from a reference edition. Unassessed entries appear last." :
    shelf.sort==="duration" ? "Ordered by the slower end of each full-book estimate. Unassessed entries appear last." :
    "Literary country follows the author’s associations. Story setting follows the book.";
  document.getElementById("sort-note").textContent=explanation;
  const groups = shelf.view === "authors" ? byAuthor(found) : null;
  const pages = Math.max(1,Math.ceil((groups?.length ?? found.length)/PAGE));
  shelf.page=Math.max(1,Math.min(shelf.page,pages));
  const firstIndex = (shelf.page - 1) * PAGE;
  const lastIndex = shelf.page * PAGE;
  const shown = found.slice(firstIndex,lastIndex);
  document.getElementById("results-count").textContent=found.length+" "+(found.length===1?"entry":"entries");
  document.getElementById("view").textContent=shelf.view==="grid" ? "List view" : "Shelf view";
  document.getElementById("author-view").setAttribute("aria-pressed", String(!!groups));
  const renders = shown.map(({work})=>catalogueTile(work,dateLine(work),shelf.view));
  const listing = !found.length ? '<p>No matches. Remove a filter or try a different spelling.</p>' :
    groups ? authorTree(groups.slice(firstIndex,lastIndex)) :
    shelf.view==="grid" ? '<div class="grid">'+renders.join("")+'</div>' : '<ul class="list">'+renders.join("")+'</ul>';
  document.getElementById("results").innerHTML=listing+(pages>1?
    '<nav class="pager" aria-label="Result pages"><button class="button outline" data-page="-1" '+(shelf.page<=1?"disabled":"")+
    '>Previous</button><span class="metadata">Page '+shelf.page+' of '+pages+'</span><button class="button outline" data-page="1" '+
    (shelf.page>=pages?"disabled":"")+'>Next</button></nav>':"");
  if(moveFocus) {
    const first = document.querySelector("#results a");
    first?.focus();
    first?.scrollIntoView({block:"nearest"});
  }
  persist();
}

function attachment(label,body,classes=""){
  return '<details class="'+classes+'"><summary>'+s(label)+'</summary><div class="detail-body">'+body+'</div></details>';
}
function bibliography(ids, target=""){
  return '<ul class="sources-list">'+ids.map(id=>{
    const ref=data.sources[id];
    return '<li id="source-'+id+'" tabindex="-1"><strong>'+s(ref.creator)+'</strong><p>'+
      '<a href="'+s(ref.url)+'" target="_blank" rel="noreferrer">'+s(ref.title)+'</a> · '+s(ref.date)+'</p>'+
      meta(ref.scope+' · Accessed '+ref.access)+'</li>';
  }).join("")+'</ul>';
}
function readingBands(id){
  const reading=data.readings[id];
  if(!reading) return "";
  return '<dl class="reading-bands">'+scoreFields.map(field=>'<div><dt>'+s(field)+'</dt><dd>'+
    s(scoreLabel(field,reading[field]))+'</dd></div>').join("")+'</dl>';
}
function readingProfile(id){
  const length=readingLength(id);
  return (length?meta(lengthText(length)):"")+readingBands(id);
}
function readingNotes(id){
  const reading=data.readings[id];
  const length=readingLength(id);
  const basis=length?'<p class="metadata edition-basis">'+s(length.edition)+'. '+
    href("#/sources/"+length.source,"Edition source","text-link")+
    ' · '+s(length.minPace+"–"+length.maxPace+" pages/hour. Planning estimate for a first reading.")+'</p>':"";
  return '<p>'+s(reading.note)+'</p>'+basis;
}
function workIndexDetails(w,includeDate=true){
  const facts = [
    ["Literary country",w.regions.join(" · ")],
    [includeDate?"Country or region of setting":"Location",w.places.join(" · ")],
    ["Genre",w.genres.join(" · ")],
    ["Literary lens",w.lenses.join(" · ")],
  ].filter(([,value])=>value);
  if(includeDate && w.publication) facts.unshift([w.publication.field??"Publication",publicationDate(w)+(w.publication.basis==="provisional"?" · provisional index date":"")]);
  if(w.written) facts.unshift(["Composition",w.written.dates+" · "+w.written.note]);
  const cite=w.written?href("#/sources/"+w.written.source,"Composition source","text-link"):"";
  return facts.length?'<dl class="index-facts">'+facts.map(([label,value])=>'<dt>'+label+'</dt><dd>'+s(value)+'</dd>').join("")+'</dl>'+cite:"";
}
function seriesReading(id){
  const route = data.seriesReading?.[id];
  if (!route) return "";
  const volumes = route.volumes.map(volume =>
    '<h3>'+s(volume.title)+' · '+volume.year+'</h3>'+
    meta(lengthText(volume))+
    '<p>'+s(volume.edition)+' · '+href("#/sources/"+volume.source,"Reference edition","text-link")+'</p>'+
    paragraphs(volume.notes)
  ).join("");
  return attachment(route.title,meta("Full trilogy · "+lengthText(route.total))+paragraphs(route.intro)+volumes);
}
function bookRoom(id){
  const w=works.get(id);
  const g=guide(id);
  const name=w.author ? href(person(w.authorId),w.author) : "Collective work";
  const cover = data.covers[id];
  const jacketLabel = cover ? cover.credit : "Typographic title page · "+publicationDate(w);
  const jacketCredit = cover?.url
    ? '<p class="metadata">'+href(cover.url,jacketLabel)+'</p>' : cover?.source
    ? '<p class="metadata">'+href("#/sources/"+cover.source,jacketLabel)+'</p>'
    : meta(jacketLabel);
  const mobileThumb = cover ? '<button class="mobile-thumb" type="button" aria-label="View full cover">'+coverMark(id)+thumb(id)+'</button>' : '';
  const metadataLinks='<div class="origin-line">'+tagsFor(w)+clubLogs(w)+'</div>';
  const heading = mobileThumb+'<div class="cluster">'+href("#/library","← Library","text-link")+'</div>'+
    '<h1 id="book-title">'+s(w.title)+'</h1><p class="byline">'+name+'</p>'+bookBadges(id);
  const info = '<div class="book-meta metadata">'+[publicationDate(w),g?.setting,g?.form].filter(Boolean).map(x=>'<span>'+s(x)+'</span>').join("")+'</div>';
  const groups = data.series.filter(group=>group.members.includes(id));
  const groupNotes=groups.length ? '<section class="series-links"><h2>Series and relationships</h2>'+groups.map(group=>'<p><strong>'+s(group.name)+
    '</strong> · '+s(group.scope)+'</p><p>'+s(group.note)+'</p><ul>'+
    group.members.filter(member=>member!==id).map(member=>'<li>'+href(book(member),title(member))+'</li>').join("")+'</ul>').join("")+'</section>' : "";
  const log = bookLog(id);
  const panel = bookAnchor(id);
  const jump = '<button type="button" class="log-jump" data-log-jump aria-controls="book-log">'+
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M16 5l3 3M9 15l4-1L22 5l-3-3-9 9z"/></svg>Reading log</button>';
  const readerStart='<section class="reader" tabindex="0" aria-labelledby="book-title">';
  if(!g) return '<article class="book">'+panel+'<aside class="gallery">'+coverMark(id)+folio(id)+jacketCredit+jump+'</aside>'+readerStart+heading+
    '<div class="book-meta metadata">'+status(w)+' · '+s(w.kind)+'</div>'+metadataLinks+'<p class="invite">'+(w.note?s(w.note):"This entry is available in the catalogue. Its reading guide is pending.")+'</p>'+
    (w.raw!==w.title ? meta("Listed as "+w.raw) : "")+(cover?'<aside class="mobile-jacket">'+coverMark(id)+folio(id)+jacketCredit+'</aside>':"")+workIndexDetails(w)+log+groupNotes+footer()+'</section></article>';
  const length=readingLength(id);
  const editionLink = length ? href("#/sources/"+length.source,"Reference edition","text-link") : "";
  const estimate = length ? '<div class="reading-estimate">'+
    (w.kind==="series" ? eyebrow("Full series") : "")+meta("About "+length.roundedPages.toLocaleString()+" pages · "+durationText(length))+'</div>' : "";
  const mobileEstimate = '<div class="inline-estimate">'+estimate+editionLink+'</div>';
  const editions = data.editions.filter(edition=>edition.work===id);
  const glance='<section class="glance" aria-label="At a glance" tabindex="0"><h2>At a glance</h2>'+
    '<dl><dt>'+s(w.publication.field??"Publication")+'</dt><dd>'+s(publicationDate(w))+'</dd>'+
    (g.original!==w.title?'<dt>Original title</dt><dd>'+s(g.original)+'</dd>':'')+
    '<dt>Language</dt><dd>'+s(g.language)+'</dd><dt>Form</dt><dd>'+s(g.form)+'</dd>'+
    '<dt>Setting</dt><dd>'+s(g.setting)+'</dd></dl>'+workIndexDetails(w,false)+
    '<div class="edition-links">'+editionLink+jacketCredit+'</div><p>'+s(g.edition)+'</p>'+
    (editions.length?'<ul>'+editions.map(edition=>'<li>'+s(edition.label)+' · '+s(edition.contributors.map(x=>x.join(", ")).join(", "))+ '</li>').join("")+'</ul>':"")+
    (w.note && w.disposition!=="addition" ? '<p>'+s(w.note)+'</p>' : "")+'</section>';
  const sections='<div class="essay">'+Object.entries(g.parts).slice(1,6).map(([label,text])=>
    '<section><h2>'+s(label)+'</h2>'+paragraphs(text.replace(/\n+/g,"\n\n"))+'</section>').join("")+'</div>';
  const notes='<section class="reading-advice"><h2>Reading notes and edition</h2>'+readingNotes(id)+'</section>';
  const related = '<section class="links"><h3>Where next?</h3>'+g.links.map(link=>'<p>'+href(book(link.id),title(link.id))+
    '<br>'+s(link.why)+'</p>').join("")+'<p><strong>For discussion</strong> '+s(g.parts.Discuss)+'</p></section>';
  const career = guideIds.filter(other=>works.get(other).authorId===w.authorId);
  const at=career.indexOf(id);
  const adjacent = [career[at-1],career[at+1]].filter(Boolean);
  const careerNav=adjacent.length?'<section class="links"><h3>By '+s(w.author)+'</h3>'+adjacent.map(workId=>
    '<p>'+href(book(workId),title(workId))+' · '+s(publicationDate(works.get(workId)))+'</p>').join("")+'</section>':"";
  return '<article class="book">'+panel+'<aside class="gallery">'+coverMark(id)+folio(id)+
    '<div class="jacket-tools">'+estimate+jump+'</div>'+
    '<div class="jacket-profile">'+readingBands(id)+'</div>'+glance+'</aside>'+readerStart+
    heading+(localTracker ? mobileEstimate : "")+info+'<div class="invite">'+paragraphs(g.parts["Why open it?"])+'</div>'+
    metadataLinks+(localTracker ? "" : mobileEstimate)+
    '<div class="inline-profile">'+readingBands(id)+'</div>'+sections+
    notes+groupNotes+seriesReading(id)+log+
    '<div class="mobile-facts">'+(cover?'<aside class="mobile-jacket">'+coverMark(id)+folio(id)+'</aside>':"")+glance+'</div>'+
    '<section class="spoiler"><button class="button outline" id="spoiler-toggle" aria-expanded="false" aria-controls="spoiler-panel" data-book="'+id+
    '">Show spoiler analysis</button><div id="spoiler-panel" hidden></div></section>'+
    related+careerNav+attachment("Notes and sources · external references may contain spoilers",bibliography([...new Set([...g.refs,...(w.written?[w.written.source]:[]),...(length?[length.source]:[])])]))+footer()+'</section></article>';
}
function authorRoom(id,filter){
  const author=authors.get(id);
  return '<section class="wrap profile author-page">'+pageHead("Author room",author.name)+
    (author.aliases.length?meta("Also indexed as "+author.aliases.join(" · ")):"")+
    relatedAuthors(id)+(data.profiles[id]?attachment("About "+author.name,'<div class="prose">'+paragraphs(data.profiles[id])+'</div>'):"")+
    authorShelf(id,filter)+'</section>'+footer();
}
function pathsRoom(){
  return '<section class="wrap profile paths">'+pageHead("Reading paths","Find your next book",
    "Compare difficulty, effort and depth. Full-book times use a conservative pace and a named reference edition.")+
    '<div class="paths-grid">'+data.readingPaths.map(path=>'<article id="path-'+path.id+'"><h2>'+s(path.name)+'</h2>'+
      '<p>'+s(path.intro)+'</p><ol>'+path.stops.map(stop=>'<li>'+thumb(stop.id)+href(book(stop.id),title(stop.id))+
      '<p>'+s(stop.note)+'</p>'+readingProfile(stop.id)+'</li>').join("")+'</ol></article>').join("")+'</div>'+
    href("#/library","Browse by difficulty, effort or depth →","button")+'</section>'+footer();
}
function compare(){
  const c=data.comparison;
  return '<section class="dark comparison"><div class="wrap">'+href("#/","← Discover","text-link")+
    pageHead("Side by side",c.title)+
    '<div class="compare-grid">'+c.views.map(v=>'<article>'+coverMark(v.id)+folio(v.id)+href(book(v.id),title(v.id),"text-link")+
      '<h3>'+s(v.heading)+'</h3>'+paragraphs(v.text)+'</article>').join("")+'</div>'+
    '<div class="prose">'+paragraphs(c.synthesis)+'<p><em>'+s(c.question)+'</em></p></div></div></section>'+footer();
}
function sources(target){
  const chosen = data.sources[target];
  return '<section class="wrap generic">'+pageHead("Research shelf","Sources and credits",
    "Original guides and edition jackets. References can be read here offline. Following an external source link requires a connection.")+
    (chosen?'<div class="prose">'+bibliography([target])+'<p>'+href("#/sources","View all references")+'</p></div>':
    '<div class="prose"><p>Jackets belong to their respective artists and publishers. Image sources are linked on book pages. EB Garamond is bundled under the SIL Open Font License. <a href="./OFL" target="_blank">Read the licence</a>.</p>'+
    '<p>Entries without guides are a working index. Series coverage, forms and identity notes there are provisional. Owned editions are unspecified.</p>'+
    '<div class="cluster" style="margin-block:16px">'+button("Reset guide position and filters","clear-progress")+
    '<span id="reset-status" role="status" class="metadata"></span></div>'+bibliography(Object.keys(data.sources))+'</div>')+'</section>'+footer();
}
function missing(){
  return '<section class="wrap generic">'+pageHead("The Novel Atlas","Page unavailable")+
    href("#/library","Browse the library","button")+'</section>';
}

function render(initial=false){
  unmountArt();
  clearTimeout(libraryQuery);
  const [,route="",id="",section=""]=location.hash.replace(/^#/,"").split("/");
  const routeKey=[route,id,section].filter(Boolean).join("/");
  const previous=lastRoute;
  if(previous && previous!==routeKey) rememberSections(previous);
  lastRoute=routeKey;
  active=route;
  for(const item of document.querySelectorAll(".top nav a")){
    if(item.hash==="#/"+route) item.setAttribute("aria-current","page");
    else item.removeAttribute("aria-current");
  }
  let pageName;
  if(route==="book" && works.has(id)){
    main.innerHTML=bookRoom(id);
    pageName=title(id);
    if(guide(id)) resume=id;
  }else if(route==="author" && authors.has(id)){
    main.innerHTML=authorRoom(id,section);
    pageName=authors.get(id).name;
  }else if(route==="library"){
    main.innerHTML=library();
    pageName="Library";
    results();
  }else if(route==="tracker" && (!id || Object.hasOwn(trackerTabs,id))){
    main.innerHTML=trackerPage(id || "reading");
    pageName="Reading tracker";
  }else if(route==="club" && data.club[id || "2026"]){
    main.innerHTML=clubPage(id || "2026",section);
    pageName="WC Book Club";
  }else if(route==="lists"){
    main.innerHTML=listsPage(id,section);
    pageName="Lists";
  }else if(route==="influences"){
    main.innerHTML=influencesPage(id);
    pageName="Author influences";
  }else if(route==="paths"){
    main.innerHTML=pathsRoom();
    pageName="Reading paths";
  }else if(route==="compare"){
    main.innerHTML=compare();
    pageName=data.comparison.title;
  }else if(route==="sources"){
    main.innerHTML=sources(id);
    pageName="Sources";
  }else if(!route){
    main.innerHTML=home();
  }else{
    main.innerHTML=missing();
    pageName="Page unavailable";
  }
  const opened=openSections.get(routeKey) || [];
  for(const detail of main.querySelectorAll("details:not(.spoiler)")){
    if(opened.includes(detail.firstElementChild.textContent)) detail.open=true;
  }
  mountArt();
  syncTrackerPage();
  document.title=(pageName?pageName+" · ":"")+"The Novel Atlas";
  persist();
  const pane=readerPane();
  if(!initial) (pane || main).focus({preventScroll:true});
  restorePosition();
  pane?.addEventListener("scroll",queuePositionSave,{passive:true});
  if(route==="sources" && id) document.getElementById("source-"+id)?.focus();
  if(previous!==routeKey && route==="library" && shelf.scroll===0) window.scrollTo(0,0);
}

function rememberSections(key){
  openSections.set(key,Array.from(main.querySelectorAll("details[open]:not(.spoiler)"),
    detail=>detail.firstElementChild.textContent));
}
function readerPane(){
  return splitReader.matches ? main.querySelector(".book .reader") : null;
}
function restorePosition(){
  const position=active==="library" ? shelf.scroll : readingPositions.get(lastRoute)||0;
  const pane=readerPane();
  window.scrollTo(0,pane?0:position);
  if(pane) pane.scrollTop=position;
}
function savePosition(){
  if(active==="library") shelf.scroll=window.scrollY;
  if(lastRoute) readingPositions.set(lastRoute,readerPane()?.scrollTop ?? window.scrollY);
}
function queuePositionSave(){
  savePosition();
  clearTimeout(scrollTimer);
  scrollTimer=setTimeout(persist,160);
}
window.addEventListener("hashchange",()=>render());
window.addEventListener("scroll",queuePositionSave,{passive:true});
splitReader.addEventListener("change",()=>{
  if(active!=="book") return;
  restorePosition();
  const pane=main.querySelector(".book .reader");
  if(!readerPane() && pane) pane.scrollTop=0;
  pane?.addEventListener("scroll",queuePositionSave,{passive:true});
});
window.addEventListener("pagehide",persist);

document.addEventListener("input",event=>{
  if(event.target.id!=="query") return;
  shelf.query=event.target.value;
  const field=event.target;
  clearTimeout(libraryQuery);
  libraryQuery=setTimeout(()=>{
    if(!field.isConnected) return;
    results(true);
  },85);
});
document.addEventListener("change",event=>{
  const field=event.target.id;
  if(active!=="library" || !["sort","dated",...facets.map(([id])=>id)].includes(field)) return;
  shelf[field]=field==="dated"?event.target.checked:event.target.value;
  results(true);
});
document.addEventListener("submit",event=>{
  if(event.target.id!=="home-search") return;
  event.preventDefault();
  Object.assign(shelf,defaultShelf,{query:document.getElementById("home-query").value});
  location.hash="#/library";
});
document.addEventListener("click",event=>{
  const control=event.target.closest("a,button");
  if(!control) return;
  if(control.matches(".mobile-thumb")){
    const target = main.querySelector(".mobile-jacket a") || main.querySelector(".mobile-jacket");
    target?.focus({preventScroll:true});
    target?.closest(".mobile-jacket")?.scrollIntoView({block:"center"});
    return;
  }
  if(control.matches(".skip")){
    event.preventDefault();
    if(control.getAttribute("href")==="#main") (readerPane() || main).focus();
    return;
  }
  if(control.getAttribute("href")?.startsWith("#/")) savePosition();
  if(control.hasAttribute("data-back-top")){
    const pane=readerPane();
    if(pane) pane.scrollTop=0;
    else window.scrollTo(0,0);
    (pane || main).focus({preventScroll:true});
  }else if(control.id==="spoiler-toggle"){
    const panel=document.getElementById("spoiler-panel");
    const show=control.getAttribute("aria-expanded")==="false";
    panel.hidden=!show;
    panel.innerHTML=show?'<div class="prose">'+paragraphs(guide(control.dataset.book).parts["A closer reading"])+'</div>':"";
    control.setAttribute("aria-expanded",String(show));
    control.textContent=show?"Hide spoiler analysis":"Show spoiler analysis";
  }else if(control.id==="surprise"){
    location.hash=book(guideIds[Math.floor(Math.random()*guideIds.length)]);
  }else if(control.id==="reset"){
    Object.assign(shelf,defaultShelf,{view:shelf.view});
    document.getElementById("query").value="";
    document.getElementById("dated").checked=false;
    document.getElementById("sort").value="title";
    results(true);
    document.getElementById("query").focus();
  }else if(control.id==="author-view"){
    shelf.view=shelf.view==="authors"?"grid":"authors";
    results(true);
  }else if(control.id==="view"){
    const grouped = shelf.view==="authors";
    shelf.view=shelf.view==="grid"?"list":"grid";
    results(grouped);
  }else if(control.id==="clear-progress"){
    resume="";
    readingPositions.clear();
    openSections.clear();
    Object.assign(shelf,defaultShelf);
    persist();
    document.getElementById("reset-status").textContent="Guide position and filters reset.";
  }else if(control.dataset.remove){
    const field=control.dataset.remove;
    shelf[field]="";
    if(field==="query") document.getElementById("query").value="";
    results(true);
    document.getElementById(field).focus();
  }else if(control.dataset.page){
    shelf.page+=Number(control.dataset.page);
    results(false,true);
  }
});
const quickInput = document.getElementById("top-query");
const quickResults = document.getElementById("quick-results");
const quickSearch = document.getElementById("top-search");

function closeQuickSearch() {
  quickResults.hidden = true;
}

function showQuickSearch() {
  const query = normal(quickInput.value);
  const terms = query.split(" ");
  const hits = query ? alphabetic.filter(({work}) => {
    const author = authors.get(work.authorId);
    const names = normal([work.title,work.raw,...work.aliases,author?.name,...(author?.aliases || [])].join(" "));
    return terms.every(term => names.includes(term));
  }).sort((a,b) => Number(normal(b.work.title).startsWith(query))-Number(normal(a.work.title).startsWith(query))) : [];
  const groups = byAuthor(hits.slice(0,8));
  quickResults.innerHTML = groups.map(([id,books]) =>
    '<section><p>'+ (id ? href(person(id),authors.get(id).name) : "Collective work") +'</p><ul>'+
    books.map(work => '<li>'+href(book(work.id),work.title)+'</li>').join("")+'</ul></section>'
  ).join("")+ (query && !hits.length ? '<p class="metadata">No matching titles or authors.</p>' : '')+
    '<button type="submit" class="quick-browse">'+(query ? "Search the full library" : "Browse all authors and books")+'</button>';
  quickResults.hidden = false;
}

quickInput.addEventListener("input",showQuickSearch);
quickInput.addEventListener("focus",showQuickSearch);
quickSearch.addEventListener("focusout",event => {
  if (!quickSearch.contains(event.relatedTarget)) closeQuickSearch();
});
quickSearch.addEventListener("keydown",event => {
  if (event.key === "Escape") {
    if (document.activeElement !== quickInput) quickInput.focus();
    closeQuickSearch();
  }
});
quickSearch.addEventListener("click",event => {
  if (event.target.closest("a")) closeQuickSearch();
});
quickSearch.addEventListener("submit",event => {
  event.preventDefault();
  savePosition();
  Object.assign(shelf,defaultShelf,{query:quickInput.value,view:"authors"});
  closeQuickSearch();
  if (active === "library") render();
  else location.hash="#/library";
});
window.addEventListener("hashchange", closeQuickSearch);
startAtlas();
