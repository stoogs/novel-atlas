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
  try { localStorage.setItem(storeKey, JSON.stringify({shelf,resume,paper:paperMode,fan:fanMode,positions:Object.fromEntries(readingPositions)})); } catch {}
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
const status = work => work.personal ? "Personal" : work.coverStatus === "guide" ? "Guide" : work.disposition === "pending" ? "Pending" : "Indexed";
const title = id => works.get(id)?.title;
const guide = id => data.guides[id];
const readingLength = id => ownedEdition.length(id);
// Reference counts and rounded planning estimates come from the same edition.
function pageCount(id){
  const length=readingLength(id);
  if(!length)return "";
  const approx=length.edition?.includes("approximate")?"≈":"";
  return approx+length.pages.toLocaleString()+" pages"+(length.assumed?" assumed":works.get(id)?.kind==="series"?" total":"");
}
function pageLabel(id){
  return readingLength(id)?'<span class="page-count">'+s(pageCount(id))+'</span>':"";
}
const durationText = length => length.minHours === length.maxHours
  ? length.minHours+" h" : length.minHours+"–"+length.maxHours+" h";
const estimatedPages = length => length.mine ? length.pages.toLocaleString()+" pages" :
  (length.assumed?"Assuming ":"About ")+length.roundedPages.toLocaleString()+" pages";
const lengthText = length => estimatedPages(length)+" · "+durationText(length)+" to read";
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
    const id = work.personal && !work.authorId ? "private:"+work.author : work.authorId || "";
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(work);
  }
  return [...groups].sort(([a],[b]) =>
    (authors.get(a)?.name || "Collective work").localeCompare(authors.get(b)?.name || "Collective work", "en"));
}

function authorTree(groups) {
  return '<div class="author-tree">'+groups.map(([id,books]) =>
    '<details'+(groups.length <= 3 ? ' open' : '')+'><summary>'+
    s(books[0].personal ? books[0].author||"Personal book" : authors.get(id)?.name || "Collective work")+' <small>'+books.length+'</small></summary>'+
    (authors.has(id) ? href(person(id),"Author profile","text-link") : '')+
    '<ul>'+books.map(work => '<li>'+thumb(work.id)+href(book(work.id),work.title)+pageLabel(work.id)+tagsFor(work)+'</li>').join("")+'</ul></details>'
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
      ctx.strokeStyle='rgba('+Math.floor(136+65*light)+','+Math.floor(102+130*light)+',255,'+(.32+.45*light)+')';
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
  return art ? '<img data-jacket="'+s(id)+'" class="record-art" src="'+art.asset+'" alt="" loading="lazy">' : "";
}

function folio(id, extra="") {
  const work = works.get(id);
  const cover = data.covers[id];
  if (work.personal || cover?.url || cover?.source) {
    return '<div class="folio illustrated historical '+extra+'" aria-hidden="true"><img data-jacket="'+s(id)+'" src="'+cover.asset+'" alt="" loading="lazy" decoding="async"></div>';
  }
  const art = cover ? '<img data-jacket="'+s(id)+'" src="'+cover.asset+'" alt="" loading="lazy" decoding="async">' : "";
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
    href("#/library","Library")+href("#/lists","Lists")+href("#/influences","Influences")+href("#/tracker","Tracker")+(localTracker?href("#/tracker/memory","Literary memory"):"")+href("#/club","WC Book Club")+href("#/paths","Reading paths")+
    href("#/sources","Sources")+'<button type="button" data-back-top>Back to top ↑</button></nav></footer>';
}

let picks=[], featured=0;
const discoveryKey=storeKey+":last-twelve";
function drawNovels(){
  let last=picks;
  try { last=JSON.parse(localStorage.getItem(discoveryKey)||"null") || last; } catch {}
  const previous=new Set(Array.isArray(last) ? last.slice(0,12) : []);
  const pool=guideIds.filter(id=>!previous.has(id) && /\bnovel\b/i.test(guide(id).form) &&
    (works.get(id).personal||/^novel( candidate)?$/i.test(works.get(id).kind)));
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
function shelfLanding(){
  const state=readingSnapshots.get("tracker")?.state;
  const owned=Object.entries(state?.holdings||{}).filter(([,h])=>h.status==="owned").reverse();
  if(!owned.length) return "";
  owned.sort(([a],[b])=>Number(state.books[b]?.status==="reading")-Number(state.books[a]?.status==="reading"));
  return '<section class="landing-shelf wrap"><div class="draw-head"><h2>My shelf <small>'+owned.length+'</small></h2>'+
    href("#/tracker/shelf","Manage shelf ↗","text-link")+'</div><div class="shelf-reel">'+owned.map(([id,item])=>{
      const w=works.get(id);
      return '<a href="'+(w?book(id):"#/tracker/shelf")+'">'+coverMark(id)+
        (w?folio(id):'<div class="manual-spine" data-jacket="'+s(id)+'">'+s(item.title)+'</div>')+'<span>'+s(w?.title||item.title)+'</span></a>';
    }).join("")+'</div></section>';
}
function discoveryTiles(items,filtered=false,canShuffle=true){
  const tiles=items.map((id,i)=>'<article class="pick"><a href="'+book(id)+'">'+coverMark(id)+
    '<div class="pick-art">'+folio(id)+'</div><h3>'+s(title(id))+'</h3></a>'+
    '<div class="metadata">'+byline(works.get(id))+' · '+pageLabel(id)+' · '+durationText(readingLength(id))+'</div>'+
    '<p>'+invitation(id,true)+'</p><button class="peek" data-peek="'+i+'"'+(filtered?' data-match-id="'+id+'"':"")+'>Preview ↑</button></article>').join("");
  const heading=filtered?(items.length?items.length+" to explore":"No matching books"):"Twelve to explore";
  return '<div class="draw-head"><h2>'+heading+'</h2>'+href("#/library","Browse all novels","text-link")+'</div>'+
    (items.length?'<div class="picks">'+tiles+'</div>':'<p>Try removing a filter to widen the selection.</p>')+
    '<div class="draw-head">'+(canShuffle?'<button class="button" data-draw>'+(filtered?"Shuffle matches":"Another twelve ↻")+'</button>':"")+
    href("#/compare","Compare two narrators","text-link")+'</div>';
}
function home(){
  if(!picks.length)drawNovels();
  const scene=orbitMarkup(picks,"Discover",true);
  const trail=trails.get(orbitKey("Discover"));
  const desk=localTracker?readingDesk():"";
  return (localTracker?yearPath.home():"")+(desk||shelfLanding())+scene+(desk?shelfLanding():"")+literaryMemory.home()+'<section class="wrap selection">'+homeSelection(lensView(centre(trail),trail))+'</section>'+footer();
}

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
    ["status",["Guide","Indexed","Pending","Personal"].map(x=>[x,x]),status],
    ["author",allAuthors.map(x=>[x.id,x.name]),x=>x.authorId],
    ["kind",[...allKinds,"Personal book"].map(x=>[x,x]),x=>x.kind],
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
    shelf.sort==="pages" ? "Sorted by your page count when available, otherwise by the reference edition. Unassessed entries appear last." :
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
  document.getElementById("results").innerHTML=orbitOption(found.map(x=>x.work.id),"Library results")+listing+(pages>1?
    '<nav class="pager" aria-label="Result pages"><button class="button outline" data-page="-1" '+(shelf.page<=1?"disabled":"")+
    '>Previous</button><span class="metadata">Page '+shelf.page+' of '+pages+'</span><button class="button outline" data-page="1" '+
    (shelf.page>=pages?"disabled":"")+'>Next</button></nav>':"");
  restoreOrbits(document.getElementById("results"));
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
  const length=data.readingLengths[id];
  const basis=length?'<p class="metadata edition-basis">'+s(length.edition)+' · '+length.pages.toLocaleString()+' pages · '+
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
  const name=w.personal ? byline(w) : w.author ? href(person(w.authorId),w.author) : "Collective work";
  const cover = data.covers[id];
  const jacketLabel = cover ? cover.credit : "Typographic title page · "+publicationDate(w);
  const jacketCredit = cover?.url
    ? '<p class="metadata">'+href(cover.url,jacketLabel)+'</p>' : cover?.source
    ? '<p class="metadata">'+href("#/sources/"+cover.source,jacketLabel)+'</p>'
    : meta(jacketLabel);
  const mobileThumb = cover ? '<button class="mobile-thumb" type="button" aria-label="View full cover">'+coverMark(id)+thumb(id)+'</button>' : '';
  const metadataLinks='<div class="origin-line">'+tagsFor(w)+clubLogs(w)+'</div>';
  const heading = mobileThumb+'<div class="cluster">'+href("#/library","← Library","text-link")+orbitReturn(id)+
    (g?href("#/orbit/"+id,"Related books","text-link explore-related")+fiveLink(id):"")+
    '<button type="button" class="paper-switch" title="Toggle paper reading mode" data-paper aria-pressed="'+paperMode+'">Paper</button></div>'+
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
  if(w.personal)return '<article class="book personal-book'+(paperMode?' paper':'')+'">'+panel+
    '<aside class="gallery">'+skyArt()+coverMark(id)+folio(id)+jacketCredit+jump+'</aside>'+readerStart+heading+
    metadataLinks+personalBooks.details(w)+personalGuides.controls(w)+log+personalGuides.essay(w)+'<aside class="mobile-jacket">'+coverMark(id)+folio(id)+'</aside>'+footer()+'</section></article>';
  if(!g) return '<article class="book'+(paperMode?' paper':'')+'">'+panel+'<aside class="gallery">'+skyArt()+coverMark(id)+folio(id)+jacketCredit+jump+'</aside>'+readerStart+heading+
    '<div class="book-meta metadata">'+status(w)+' · '+s(w.kind)+'</div>'+metadataLinks+'<p class="invite">'+(w.note?s(w.note):"This entry is available in the catalogue. Its reading guide is pending.")+'</p>'+
    (w.raw!==w.title ? meta("Listed as "+w.raw) : "")+(cover?'<aside class="mobile-jacket">'+coverMark(id)+folio(id)+jacketCredit+'</aside>':"")+workIndexDetails(w)+log+groupNotes+footer()+'</section></article>';
  const length=readingLength(id);
  const editionLink = length ? href("#/sources/"+length.source,"Reference edition · "+data.readingLengths[id].pages.toLocaleString()+" pages","text-link") : "";
  const estimate = length ? '<div class="reading-estimate">'+
    (w.kind==="series" ? eyebrow("Full series") : "")+meta(ownedEdition.caption(length))+'</div>' : "";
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
  const related = '<section class="links"><h3>Where next?</h3>'+g.links.map(link=>'<p class="next-guide">'+thumb(link.id)+'<span>'+href(book(link.id),title(link.id))+
    ' · '+s(works.get(link.id).author)+'<br>'+s(link.why)+'</span></p>').join("")+'<p><strong>For discussion</strong> '+s(g.parts.Discuss)+'</p></section>';
  const career = guideIds.filter(other=>works.get(other).authorId===w.authorId);
  const at=career.indexOf(id);
  const adjacent = [career[at-1],career[at+1]].filter(Boolean);
  const careerNav=adjacent.length?'<section class="links"><h3>By '+s(w.author)+'</h3>'+adjacent.map(workId=>
    '<p>'+href(book(workId),title(workId))+' · '+s(publicationDate(works.get(workId)))+'</p>').join("")+'</section>':"";
  return '<article class="book'+(paperMode?' paper':'')+'">'+panel+'<aside class="gallery">'+skyArt()+coverMark(id)+folio(id)+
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
    (localTracker?href("#/tracker/year","Build my yearly path →","button annual-link"):"")+
    '<div class="paths-grid">'+data.readingPaths.map(path=>'<article id="path-'+path.id+'"><h2>'+s(path.name)+'</h2>'+
      '<p>'+s(path.intro)+'</p>'+orbitOption(path.stops.map(x=>x.id),path.name)+'<ol>'+path.stops.map(stop=>'<li>'+thumb(stop.id)+href(book(stop.id),title(stop.id))+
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
    if(guide(id)&&!works.get(id).personal) resume=id;
  }else if(route==="five" && works.has(id) && guide(id)){
    main.innerHTML=fivePage(id,section);
    pageName="More like "+title(id);
  }else if(route==="orbit" && works.has(id) && guide(id)){
    const group=[id,...data.related[id].map(edge=>edge[0])];
    main.innerHTML=orbitMarkup(group,"Connected books",true)+footer();
    pageName="Related to "+title(id);
  }else if(route==="author" && authors.has(id)){
    main.innerHTML=authorRoom(id,section);
    pageName=authors.get(id).name;
  }else if(route==="library"){
    main.innerHTML=library();
    pageName="Library";
    results();
  }else if(route==="tracker" && (!id || Object.hasOwn(trackerTabs,id))){
    main.innerHTML=trackerPage(id || "shelf");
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
  compareTray.mount();
  restoreOrbits();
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
    const names = normal([work.title,work.raw,work.author,...work.aliases,author?.name,...(author?.aliases || [])].join(" "));
    return terms.every(term => names.includes(term));
  }).sort((a,b) => Number(normal(b.work.title).startsWith(query))-Number(normal(a.work.title).startsWith(query))) : [];
  const groups = byAuthor(hits.slice(0,8));
  quickResults.innerHTML = groups.map(([id,books]) =>
    '<section><p>'+ (authors.has(id) ? href(person(id),authors.get(id).name) : byline(books[0])) +'</p><ul>'+
    books.map(work => '<li>'+href(book(work.id),work.title)+pageLabel(work.id)+'</li>').join("")+'</ul></section>'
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


/* The mixed recommendations retain their editorial ranking. Specific filters
   search every guide, including matches outside the original eleven. */
const orbitKinds={
  all:"All connections",theme:"Theme",style:"Writing style",before:"Earlier influences",after:"Later writers",writers:"Both directions",
  genre:"Genre",lens:"Literary lens",author:"Same author",series:"Series",
  path:"Reading path",guide:"Guide pairings",contact:"Author contacts"
};
const lensCache=new Map();
function orbitMatches(id){
  if(lensCache.has(id))return lensCache.get(id);
  const a=works.get(id);
  const byKind=Object.fromEntries(Object.keys(orbitKinds).map(k=>[k,[]]));
  byKind.all=data.related[id];
  const evidence=new Map();
  data.influences.forEach((edge,i)=>{
    if(edge.earlier===a.authorId||edge.later===a.authorId){
      const other=edge.earlier===a.authorId?edge.later:edge.earlier;
      if(!evidence.has(other))evidence.set(other,[]);
      evidence.get(other).push([isParallel(edge)?"contact":"writers",i]);
      if(!isParallel(edge))evidence.get(other).push([edge.earlier===other?"before":"after",i]);
    }
  });
  const facets=key=>({...data.orbitFacets[key],lens:works.get(key).lenses,genre:works.get(key).genres});
  const base=facets(id);
  const pairs=new Map(guide(id).links.map(x=>[x.id,id]));
  const groups=[];
  for(const series of data.series)if(series.members.includes(id))groups.push(["series",series.name,series.members]);
  for(const path of data.readingPaths)if(path.stops.some(x=>x.id===id))groups.push(["path",path.name,path.stops.map(x=>x.id)]);
  const ranked=[];
  for(const other of guideIds){
    if(id===other)continue;
    const b=works.get(other), theirs=facets(other);
    const proofs=[];
    for(const k of Object.keys(base)){
      for(const value of base[k])if(theirs[k].includes(value))proofs.push([k,value]);
    }
    if(a.authorId && a.authorId===b.authorId)proofs.push(["author",a.authorId]);
    if(pairs.has(other))proofs.push(["guide",id]);
    else if(guide(other).links.some(link=>link.id===id))proofs.push(["guide",other]);
    for(const [kind,name,ids] of groups)if(ids.includes(other))proofs.push([kind,name]);
    proofs.push(...(evidence.get(b.authorId)||[]));
    if(!proofs.length)continue;
    const pos=byKind.all.findIndex(t=>t[0]===other);
    ranked.push({other,proofs,rank:pos<0?proofs.length:100-pos});
  }
  ranked.sort((x,y)=>y.rank-x.rank || title(x.other).localeCompare(title(y.other)));
  for(const {other,proofs} of ranked){
    for(const [kind,key] of proofs)byKind[kind].push([other,["before","after","contact"].includes(kind)?"writers":kind,key]);
  }
  lensCache.set(id,byKind);
  return byKind;
}
function distinctEdges(edges){
  const seen=new Set();
  return edges.filter(([to])=>!seen.has(to)&&seen.add(to));
}
const directions=["Earlier voices","Later readers"];
const shelfScopes={any:"All books",owned:"Owned",future:"Future reading",either:"Owned or Future reading"};
function topicGroups(kind,values){
  const topics=new Map();
  const add=(name,edge)=>{
    if(!topics.has(name))topics.set(name,[]);
    topics.get(name).push(edge);
  };
  if(["theme","style","genre","lens","series","path"].includes(kind)){
    for(const edge of values)add(edge[2],edge);
  }
  if(["before","after","writers","contact"].includes(kind)){
    if(kind==="writers")for(const label of directions)topics.set(label,[]);
    for(const edge of values){
      const other=works.get(edge[0]).authorId;
      if(kind==="writers")add(directions[data.influences[edge[2]].earlier===other?0:1],edge);
      add(authors.get(other).name,edge);
    }
  }
  return topics;
}
function lensSettings(trail={}){
  return {filter:trail.filter||"all",topic:trail.topic||"",extras:trail.extras||[],
    scope:trail.scope||"any",hideRead:!!trail.hideRead,page:trail.page||0};
}
function writeRows(trail,rows){
  const [[filter="all",topic=""]=[],...extras]=rows;
  Object.assign(trail,{filter,topic,extras});
}
function personalMatch(state,id,scope,hideRead){
  const record=state?.books[id];
  if(hideRead && record && (record.status==="finished"||recordedFinish(record)))return false;
  const owned=state?.holdings?.[id]?.status==="owned";
  const future=record?.status==="future"||!!state?.future[id];
  return scope==="owned"?owned:scope==="future"?future:scope==="either"?owned||future:true;
}
function lensOption(key,label,current){
  return '<option value="'+s(key)+'"'+(key===current?' selected':'')+'>'+s(label)+'</option>';
}
function lensView(id,trail){
  const groups=orbitMatches(id);
  const writer=works.get(id).author||"this author";
  const labelFor=kind=>kind==="before"?"← Influenced "+writer:kind==="after"?"→ Influenced by "+writer:orbitKinds[kind];
  const {filter,topic,extras,scope,hideRead}=lensSettings(trail);
  const state=readingSnapshots.get("tracker")?.state;
  const personal=scope!=="any"||hideRead;
  const allowed=personal?new Set(guideIds.filter(other=>other!==id&&personalMatch(state,other,scope,hideRead))):null;
  const rows=(filter==="all"?[]:[[filter,topic],...extras]).map(([kind,requested])=>{
    const topics=topicGroups(kind,groups[kind]);
    const value=topics.has(requested)?requested:"";
    const edges=distinctEdges(topics.get(value)||groups[kind]);
    return {kind,value,topics,edges,ids:new Set(edges.map(edge=>edge[0]))};
  });
  writeRows(trail,rows.map(r=>[r.kind,r.value]));
  const matches=(target,except=-1)=>(!allowed||allowed.has(target))&&rows.every((r,i)=>i===except||r.ids.has(target));
  let base=rows[0]?.edges||groups.all;
  if(!rows.length&&personal){
    // Start with editorial neighbours, then look beyond the first eleven.
    const all=[...groups.all,...Object.values(groups).slice(1).flat()];
    if(scope!=="any")for(const other of allowed)all.push([other,"personal",state.holdings?.[other]?.status==="owned"?"On your shelf":"On your Future reading list"]);
    base=distinctEdges(all);
  }
  const result=base.filter(([to])=>matches(to));
  const pages=Math.max(1,Math.ceil(result.length/11));
  trail.page=((trail.page||0)+pages)%pages;
  const explained=result.map(edge=>{
    if(rows.length<2)return edge;
    return [...edge,rows.slice(1).map(row=>row.edges.find(([to])=>to===edge[0]))];
  });
  const edges=explained.slice(trail.page*11,trail.page*11+11);
  const count=(values,i)=>distinctEdges(values).filter(([to])=>matches(to,i)).length;
  function choices(i,inline=false){
    const row=rows[i], current=row?.kind||"all";
    const options=Object.entries(orbitKinds).filter(([k])=>k!=="all"&&!rows.some((r,j)=>i!==j&&(r.kind===k||(["writers","before","after"].includes(k)&&["writers","before","after"].includes(r.kind)))))
      .map(([k,name])=>lensOption(k,labelFor(k)+" · "+count(groups[k],i),current)).join("");
    const start=inline?lensOption("all",orbitKinds.all,current):row?"":'<option value="">+ Add a connection</option>';
    const attrs=inline?'data-filter-kind aria-label="Filter connections"':'data-rule="'+i+'" aria-label="'+(row?'Connection '+(i+1):'Add a connection')+'"';
    let html='<select '+attrs+'>'+start+options+'</select>';
    if(row?.topics.size>1){
      const rank=x=>directions.includes(x)?directions.indexOf(x):2;
      const topicOptions=Array.from(row.topics).sort(([a],[b])=>rank(a)-rank(b)||a.localeCompare(b))
        .map(([key,links])=>lensOption(key,key+" · "+count(links,i),row.value)).join("");
      const label=inline?'data-filter-topic aria-label="Narrow connections"':'data-narrow="'+i+'" aria-label="Narrow '+s(orbitKinds[row.kind])+'"';
      html+='<select '+label+'><option value="">All matches</option>'+topicOptions+'</select>';
    }
    return html;
  }
  const total=rows.length+Number(hideRead)+Number(scope!=="any");
  const amount=result.length+(result.length===1?" match":" matches");
  const icon='<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2"/><circle cx="12" cy="14" r="2"/></svg>';
  const control=choices(0,true)+
    '<button type="button" class="blend-toggle" data-blend aria-expanded="false" aria-label="Combine filters and reading lists">'+icon+'<span>Filters</span>'+(total?'<b>'+total+'</b>':"")+'</button>'+
    (pages>1?'<div class="match-pages"><button type="button" data-prev-matches aria-label="Previous set of connections">←</button>'+
      '<span aria-live="polite">'+(trail.page+1)+' / '+pages+'</span>'+
      '<button type="button" data-more-matches aria-label="Next set of connections">→</button></div>':"")+
    '<div class="blend-panel" role="group" aria-label="Combine filters" hidden></div>';
  function panel(){
    const checks=rows.map((row,i)=>'<div class="blend-row">'+choices(i)+'<button type="button" data-remove-rule="'+i+'" aria-label="Remove '+s(orbitKinds[row.kind])+'">×</button></div>').join("");
    return '<div class="blend-head"><span>Filter the constellation</span><button type="button" data-close-blend aria-label="Close filters">×</button></div>'+
      '<div class="blend-body"><p>Match every connection below.</p>'+checks+
      (rows.length<Object.keys(orbitKinds).length-1?choices(rows.length):"")+
      (state?'<label class="blend-scope">Show books from<select data-scope>'+Object.entries(shelfScopes).map(([k,label])=>lensOption(k,label,scope)).join("")+'</select></label>'+
        '<label class="blend-hide"><input type="checkbox" data-hide-read'+(hideRead?' checked':'')+'> Hide books I’ve read</label>':
        '<p>Open the desktop or hosted reader to filter by your shelf.</p>')+
      '</div><div class="blend-foot"><button type="button" data-reset-blend>Clear all</button><button type="button" data-favourites>☆ Favourites</button><button type="button" data-apply-blend aria-live="polite">Show '+amount+'</button></div>';
  }
  const labels=rows.map(({kind,value,topics})=>{
    const narrow=value||(topics.size===1?topics.keys().next().value:"");
    return labelFor(kind)+(narrow?" · "+narrow:"");
  });
  if(scope!=="any")labels.push(shelfScopes[scope]);
  if(hideRead)labels.push("Read hidden");
  const empty=directions.includes(trail.topic)&&total===1?"No "+trail.topic.toLowerCase()+" recorded here.":"No matches for these filters.";
  const message=!result.length?empty+' <button type="button" data-clear-lens>Clear filters</button>':
    total?s(labels.join(" + "))+" · "+amount:"";
  return {control,edges,message,panel,personal,filtered:total>0,result:explained,count:result.length};
}
function orbitTrail(el){
  return trails.get(orbitKey(el.getAttribute("aria-label")));
}
function showBlend(el,lens,focus,scroll=0){
  clearPreview(el);
  const panel=el.querySelector(".blend-panel");
  panel.innerHTML=lens.panel();
  panel.hidden=false;
  el.querySelector("[data-blend]").setAttribute("aria-expanded","true");
  panel.querySelector(".blend-body").scrollTop=scroll;
  const target=panel.querySelector(focus)||panel.querySelector("select");
  target.focus({preventScroll:true});
  if(target.closest(".blend-body"))target.scrollIntoView({block:"nearest"});
}
function closeBlend(el,restore=false){
  const panel=el.querySelector(".blend-panel");
  panel.hidden=true;
  const toggle=el.querySelector("[data-blend]");
  toggle.setAttribute("aria-expanded","false");
  if(restore)toggle.focus({preventScroll:true});
}
function redrawLens(el,action,target){
  const trail=orbitTrail(el);
  const panel=el.querySelector(".blend-panel");
  const scroll=panel.querySelector(".blend-body")?.scrollTop||0;
  let focus="";
  if(action==="more"||action==="previous")trail.page+=action==="more"?1:-1;
  else if(action!=="apply"){
    forgetActive(orbitKey(el.getAttribute("aria-label")));
    trail.page=0;
    const rows=trail.filter==="all"?[]:[[trail.filter,trail.topic],...trail.extras];
    if(action==="reset"||action==="clear"){
      Object.assign(trail,lensSettings());
      if(action==="clear")focus="[data-rule]";
    }else if(action==="kind"){
      const kind=el.querySelector("[data-filter-kind]").value;
      writeRows(trail,kind==="all"?[]:[[kind,""],...trail.extras]);
    }else if(action==="topic")trail.topic=el.querySelector("[data-filter-topic]").value;
    else if(action==="remove"){
      rows.splice(Number(target.dataset.removeRule),1);
      writeRows(trail,rows);
      focus="[data-rule]";
    }else if(target.hasAttribute("data-rule")){
      const i=Number(target.dataset.rule);
      if(!target.value)return;
      rows[i]=[target.value,""];
      writeRows(trail,rows);
      focus='[data-rule="'+i+'"]';
    }else if(target.hasAttribute("data-narrow")){
      const i=Number(target.dataset.narrow);
      rows[i]=[rows[i][0],target.value];
      writeRows(trail,rows);
      focus='[data-narrow="'+i+'"]';
    }else if(target.hasAttribute("data-scope")){
      trail.scope=target.value;
      focus="[data-scope]";
    }else{
      trail.hideRead=target.checked;
      focus="[data-hide-read]";
    }
  }
  clearPreview(el);
  const id=el.dataset.centre, lens=lensView(id,trail);
  el.querySelector(".orbit-filters").innerHTML=lens.control;
  el.querySelector(".moons").innerHTML=orbitMoons(el.dataset.ids.split(" "),Number(el.dataset.index),id,lens);
  updateHomeChoice(el,trail);
  refreshHomeSelection(el,lens);
  el.querySelector(".trail-note").innerHTML=lensNote(trail,lens);
  syncMatchTray(el,lens);
  if(focus)return showBlend(el,lens,focus,scroll);
  const controls={previous:"[data-prev-matches]",more:"[data-more-matches]",topic:"[data-filter-topic]"};
  el.querySelector(controls[action]||"[data-filter-kind]")?.focus({preventScroll:true});
}
document.addEventListener("change",event=>{
  const target=event.target, el=target.closest(".cosmos");
  if(!el)return;
  if(target.matches("[data-filter-kind],[data-filter-topic]"))
    redrawLens(el,target.matches("[data-filter-kind]")?"kind":"topic");
  else if(target.matches(".blend-panel select,[data-hide-read]"))redrawLens(el,"change",target);
});
document.addEventListener("click",event=>{
  for(const panel of document.querySelectorAll(".blend-panel:not([hidden])")){
    if(!panel.parentElement.contains(event.target))closeBlend(panel.closest(".cosmos"));
  }
  const button=event.target.closest(".orbit-filters button");
  if(!button)return;
  const el=button.closest(".cosmos");
  if(button.hasAttribute("data-blend")){
    if(button.getAttribute("aria-expanded")==="true")closeBlend(el,true);
    else showBlend(el,lensView(el.dataset.centre,orbitTrail(el)),"[data-rule]");
  }else if(button.matches("[data-close-blend],[data-apply-blend]"))closeBlend(el,true);
  else if(button.hasAttribute("data-reset-blend"))redrawLens(el,"clear");
  else if(button.hasAttribute("data-remove-rule"))redrawLens(el,"remove",button);
});
document.addEventListener("keydown",event=>{
  const panel=document.querySelector(".blend-panel:not([hidden])");
  if(!panel)return;
  if(event.key==="Escape"){
    event.preventDefault();
    closeBlend(panel.closest(".cosmos"),true);
  }else if(panel.contains(event.target))event.stopImmediatePropagation();
});

let lastSelection;
document.addEventListener("pointerdown",event=>{
  if(event.target.closest(".satellite,.orbit-strip button"))lastSelection={x:event.clientX,y:event.clientY};
  else lastSelection=null;
});
function clearPreview(el){
  delete el.dataset.previewId;
  el.classList.remove("previewing");
  el.querySelector(".raised")?.classList.remove("raised");
  el.querySelector(".peek-copy").replaceChildren();
}
function previewBook(event){
  if(document.body.classList.contains('shelf-dragging'))return;
  const button=event.target.closest(".satellite,.orbit-strip button");
  if(!button || !button.isConnected || (event.relatedTarget instanceof Node && button.contains(event.relatedTarget)))return;
  if(event.type==="pointermove" && lastSelection){
    if(Math.hypot(event.clientX-lastSelection.x,event.clientY-lastSelection.y)<6)return;
    lastSelection=null;
  }
  const el=button.closest(".cosmos");
  if(el.querySelector(".blend-panel:not([hidden])"))return;
  if(event.relatedTarget?.matches?.(".jacket-dots"))return;
  if(event.type==="focusout"||event.type==="pointerout"){clearPreview(el);return;}
  if(event.pointerType==="touch" || (event.type==="focusin" && !button.matches(":focus-visible")))return;
  if(el.dataset.previewId && el.dataset.previewId===button.dataset.previewBook)return;
  const from=el.dataset.centre;
  const edge=button.hasAttribute("data-neighbour")?visibleLinks(el)[Number(button.dataset.neighbour)]:null;
  const id=edge?edge[0]:el.dataset.ids.split(" ")[Number(button.dataset.star)];
  if(!id||id===from){clearPreview(el);return;}
  el.dataset.previewId=button.dataset.previewBook=id;
  const w=works.get(id);
  const reason=edge?whyRelated(from,edge):durationText(readingLength(id))+" to read";
  el.querySelector(".raised")?.classList.remove("raised");
  button.classList.add("raised");
  el.querySelector(".peek-copy").innerHTML='<div class="peek-label">Preview · '+s(pageCount(id))+(publicationDate(w)?" · "+s(publicationDate(w)):"")+'</div>'+
    '<div class="peek-title">'+s(w.title)+'</div><div class="peek-by">'+s(w.author||"Collective work")+'</div>'+
    '<p class="peek-excerpt">'+invitation(id,true)+'</p><p class="peek-reason">'+s(reason)+'</p>';
  el.querySelector(".orbit-actions").dataset.selected="Selected · "+title(from);
  el.classList.add("previewing");
  const copy=el.querySelector(".peek-copy");
  const bounds=()=>copy.getBoundingClientRect();
  const top=el.querySelector(".orbit-tools").getBoundingClientRect().bottom+3;
  const bottom=el.querySelector(".orbit-actions").getBoundingClientRect().top;
  if(bounds().top<top || bounds().bottom>bottom)copy.querySelector(".peek-excerpt").hidden=true;
  if(bounds().top<top || bounds().bottom>bottom)copy.querySelector(".peek-title").style.fontSize="calc(1.55rem + 2pt)";
}
for(const type of ["focusin","focusout","pointermove","pointerout"])document.addEventListener(type,previewBook);

/* Saved combinations live in this browser profile, separately from reading records. */
const favouriteKey=storeKey+":favourite-filters";
const hasFilters=trail=>!!trail&&((trail.filter||"all")!=="all"||(trail.scope||"any")!=="any"||trail.hideRead);
function favouriteState(){
  try{
    const value=JSON.parse(localStorage.getItem(favouriteKey));
    if(Array.isArray(value?.items)){
      value.items=value.items.filter(item=>{
        if(!item||!guideIds.includes(item.id)||typeof item.name!=="string"||!item.name.trim())return false;
        const settings=item.settings;
        return settings&&Object.hasOwn(shelfScopes,settings.scope)&&Array.isArray(settings.extras)&&
          [[settings.filter,settings.topic],...settings.extras].every(row=>Array.isArray(row)&&Object.hasOwn(orbitKinds,row[0])&&typeof row[1]==="string");
      });
      return value;
    }
  }catch{}
  return {items:[],active:null};
}
function writeFavourites(state){
  try{localStorage.setItem(favouriteKey,JSON.stringify(state));return true;}catch{return false;}
}
function activeFavourite(key){
  const {items,active:choice}=favouriteState();
  if(!choice||(key!=="|Discover"&&key!==choice.key)||!guideIds.includes(choice.id))return null;
  const item=items.find(item=>item.name===choice.name);
  return item?{...item,id:choice.id,fan:choice.fan}:null;
}
function forgetActive(key){
  const state=favouriteState();
  if(state.active&&(key==="|Discover"||key===state.active.key)){
    state.active=null;
    writeFavourites(state);
  }
}
function favouriteTools(){
  const {items}=favouriteState();
  return '<div class="favourite-tools"><div class="save-combination"><input type="text" maxlength="60" placeholder="Name this combination" aria-label="Favourite name">'+
    '<button type="button" data-save-combination>Save</button></div><div class="favourite-feedback" role="status"></div>'+
    items.map((item,i)=>'<div class="saved-combination" data-favourite-name="'+s(item.name)+'"><div><b>'+s(item.name)+'</b><small>'+s(title(item.id))+'</small></div>'+
      '<button type="button" data-use-combination="'+i+'">Use here</button>'+
      '<button type="button" data-open-combination="'+i+'">Open</button>'+
      '<button type="button" data-delete-combination="'+i+'" aria-label="Delete '+s(item.name)+'">×</button></div>').join("")+
      (items.length?'<p>Use here keeps the current book. Open returns to the saved book.</p>':'<p>Favourites are saved in this browser.</p>')+'</div>';
}
function showFavourites(el,message=""){
  const panel=el.querySelector(".blend-panel");
  const body=panel.querySelector(".blend-body");
  body.innerHTML=favouriteTools();
  panel.querySelector(".blend-head span").textContent="Favourite filters";
  panel.querySelector(".blend-foot").innerHTML='<button type="button" data-return-filters>← Filters</button><button type="button" data-close-blend>Done</button>';
  body.querySelector(".favourite-feedback").textContent=message;
  body.querySelector("input").focus({preventScroll:true});
}
function saveChoice(el,button){
  const trail=orbitTrail(el), state=favouriteState(), id=el.dataset.centre;
  const key=orbitKey(el.getAttribute("aria-label"));
  const feedback=msg=>{el.querySelector(".favourite-feedback").textContent=msg;};
  const failed="Couldn’t save. Check your browser’s storage settings.";
  if(button.hasAttribute("data-save-combination")){
    const name=el.querySelector(".save-combination input").value.trim();
    if(!name)return feedback("Give this combination a name.");
    if(!hasFilters(trail))return feedback("Choose at least one filter first.");
    if(state.items.some(item=>item.name.toLowerCase()===name.toLowerCase()))return feedback("That name is already saved. Try another name.");
    state.items.unshift({name,id,settings:{...lensSettings(trail),page:0}});
    state.active={name,id,key,fan:fanMode};
    if(!writeFavourites(state))return feedback(failed);
    showFavourites(el,"Saved “"+name+"” in this browser.");
    return;
  }
  const i=Number(button.dataset.deleteCombination??button.dataset.openCombination??button.dataset.useCombination);
  const item=state.items[i];
  if(!item||item.name!==button.closest(".saved-combination").dataset.favouriteName)return showFavourites(el,"Your saved filters changed. Choose again.");
  if(button.hasAttribute("data-delete-combination")){
    if(button.textContent!=="Delete?"){button.textContent="Delete?";return;}
    state.items.splice(i,1);
    if(state.active?.name===item.name)state.active=null;
    if(!writeFavourites(state))return feedback(failed);
    return showFavourites(el,"Removed “"+item.name+"”.");
  }
  const open=button.hasAttribute("data-open-combination");
  const destination="orbit/"+item.id;
  const nextKey=open?destination+"|Connected books":key;
  const settings=lensSettings(item.settings);
  if(!open){
    const checked={...settings};
    lensView(id,checked);
    if(JSON.stringify(checked)!==JSON.stringify(settings))return feedback("This book doesn’t share those choices. Choose Open to use the saved book.");
  }
  state.active={name:item.name,id:open?item.id:id,key:nextKey,fan:fanMode};
  if(!writeFavourites(state))return feedback(failed);
  if(open){
    trails.delete(nextKey);
    orbitMemory.delete(nextKey);
    if(lastRoute===destination)render();
    else location.hash="#/"+destination;
  }else{
    Object.assign(trail,settings);
    redrawLens(el,"apply");
  }
}
document.addEventListener("click",event=>{
  const button=event.target.closest(".blend-panel button");
  if(!button)return;
  const el=button.closest(".cosmos");
  if(button.hasAttribute("data-favourites"))showFavourites(el);
  else if(button.hasAttribute("data-return-filters"))showBlend(el,lensView(el.dataset.centre,orbitTrail(el)),"[data-rule]");
  else if(button.closest(".favourite-tools"))saveChoice(el,button);
});
document.addEventListener("keydown",event=>{
  if(event.target.matches(".save-combination input")&&event.key==="Enter"){
    event.preventDefault();
    event.target.nextElementSibling.click();
  }
},true);

// Reuse the complete filtered pool, including results beyond the current page.
let homeChoice=null, sampleKey="", sampled=[];
function updateHomeChoice(el,trail){
  if(el.closest(".orbit-option"))return;
  homeChoice=hasFilters(trail)?{id:el.dataset.centre,settings:lensSettings(trail)}:null;
}
function homeSelection(lens,force=false){
  if(!lens?.filtered)return discoveryTiles(picks);
  const pool=lens.result.map(edge=>edge[0]);
  const key=pool.join(" ");
  if(force||sampleKey!==key){
    const prior=new Set(sampled);
    const random=pool.map(id=>({id,rank:Math.random()+Number(prior.has(id))}));
    sampled=random.sort((a,b)=>a.rank-b.rank).slice(0,12).map(item=>item.id);
    sampleKey=key;
  }
  return discoveryTiles(sampled,true,pool.length>12);
}
function drawLabel(lens){
  if(!lens.filtered)return "Shuffle twelve ↻";
  if(lens.count>12)return "Shuffle matches ↓";
  if(!lens.count)return "Adjust filters";
  return "See "+lens.count+(lens.count===1?" pick ↓":" picks ↓");
}
function refreshHomeSelection(el,lens,force=false){
  if(active||el.closest(".orbit-option"))return;
  el.querySelector("[data-draw]").textContent=drawLabel(lens);
  const section=main.querySelector(".selection");
  if(section&&(force||lens.filtered||section.querySelector("[data-match-id]")||!section.querySelector(".pick")))section.innerHTML=homeSelection(lens,force);
}
let fiveOrigin;
function fiveLink(id){
  return '<a class="five-link text-link" href="#/five/'+id+'" aria-label="5 more like '+s(title(id))+'">5 more ↗</a>';
}
function fivePage(id,section){
  const origin=fiveOrigin?.id===id?fiveOrigin:null;
  const filtered=origin?.settings&&!section;
  const lens=lensView(id,filtered?{...origin.settings}:lensSettings());
  const offset=section==="next"?5:0;
  const rows=lens.result.slice(offset,offset+5);
  const back=origin?.url||book(id);
  const controls=filtered?href("#/five/"+id+"/all","Show all connections","text-link"):
    (lens.count>=10?href("#/five/"+id+(offset?"/all":"/next"),offset?"← First five":"Next five →","text-link"):"");
  return '<section class="wrap generic five-page"><div class="five-nav">'+href(back,"← "+(origin?.orbit?"Back to discovery":origin?.fromFive?"Previous matches":"Back to guide"),"text-link")+controls+'</div>'+
    '<header>'+eyebrow(filtered?"Your filtered matches":"Related reading")+'<h1>More like <em>'+s(title(id))+'</em></h1>'+
    '<p>'+s(works.get(id).author||"Collective work")+(filtered?' · '+lens.count+' matching '+(lens.count===1?'book':'books'):"")+'</p></header>'+
    (rows.length?'<div class="five-grid">'+rows.map(edge=>{
      const other=edge[0],w=works.get(other);
      return '<article><a class="five-art" aria-label="Open '+s(w.title)+'" href="'+book(other)+'">'+folio(other)+'</a>'+
        '<h2>'+href(book(other),w.title)+'</h2>'+byline(w)+'<p class="five-reason">'+s(whyRelated(id,edge))+'</p>'+
        '<p class="five-copy">'+invitation(other,true)+'</p><div class="five-bottom">'+meta(lengthText(readingLength(other)))+
        '<div class="orbit-marks">'+coverMark(other)+quickFuture(other)+'</div>'+fiveLink(other)+'</div></article>';
    }).join("")+'</div>':'<p>No other books match these filters. '+href("#/five/"+id+"/all","See five from the full collection","text-link")+'</p>')+'</section>'+footer();
}
document.addEventListener("click",event=>{
  const link=event.target.closest(".five-link");
  if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const el=link.closest(".cosmos"),trail=el&&orbitTrail(el);
  fiveOrigin={id:link.hash.split("/")[2],url:"#/"+lastRoute,orbit:!!el,fromFive:active==="five",settings:hasFilters(trail)?lensSettings(trail):null};
});

/* A temporary shortlist shared by Gallery, Orbit and the twelve homepage picks.
   This intentionally never writes to the personal reading record. */
const compareTray=(()=>{
  const limit=5;
  let ids=[],dock,dialog,folded=false;
  const count=()=>ids.length;
  const shortcut=()=>'<button type="button" class="compare-add" title="Add this book to the comparison tray">＋ Compare</button>';
  const jacket=id=>'<img alt="" src="'+s(data.covers[id].asset)+'">';
  const remove=id=>'<button type="button" data-unpin="'+s(id)+'" aria-label="Remove '+s(title(id))+' from comparison">×</button>';
  function paint(){
    if(!dock)return;
    dock.hidden=!ids.length;
    dock.classList.toggle("folded",folded);
    dock.innerHTML=ids.length?'<div class="compare-stack">'+ids.map(id=>
      '<span title="'+s(title(id))+'">'+jacket(id)+remove(id)+'</span>').join("")+'</div>'+
      '<button type="button" data-review>Compare <b>'+count()+' / '+limit+'</b></button>'+
      '<button type="button" data-fold aria-label="'+(folded?"Expand":"Collapse")+' comparison tray" aria-expanded="'+!folded+'">'+(folded?"＋":"−")+'</button>':"";
  }
  function mount(){
    dialog?.close();
    dock?.remove();
    dock=null;
    if(!main.querySelector(".discover"))return;
    ids=ids.filter(id=>works.has(id)&&readingLength(id)&&data.covers[id]);
    dock=document.createElement("aside");
    dock.className="compare-dock";
    dock.setAttribute("aria-label","Comparison tray");
    dock.setAttribute("aria-live","polite");
    paint();
    main.append(dock);
  }
  function add(id){
    if(!works.has(id)||!readingLength(id)||!data.covers[id])return;
    if(ids.includes(id))return shelfActions.notify(title(id)+" is already in the comparison tray.");
    if(ids.length===limit)return shelfActions.notify("The tray holds five books. Remove one to make room.");
    ids.push(id);
    folded=false;
    paint();
  }
  function traits(id,key){
    const labels=data.orbitFacets[id]?.[key]||[];
    return labels.map(label=>{
      const shared=ids.some(other=>other!==id&&data.orbitFacets[other]?.[key]?.includes(label));
      return '<span class="trait'+(shared?' shared':'')+'">'+(shared?'<span aria-label="Shared">✦ </span>':"")+s(label)+'</span>';
    }).join("")||"Unclassified";
  }
  function relations(id){
    const a=works.get(id).authorId;
    if(!a)return "No recorded link";
    const peers=new Set(ids.filter(other=>other!==id).map(other=>works.get(other).authorId));
    const links=data.influences.filter(e=>a===e.earlier||a===e.later).map(e=>{
      const other=a===e.earlier?e.later:e.earlier;
      // A review, portrait or correspondence does not establish influence.
      const outward=a===e.earlier;
      let label=e.kind;
      if(["Acknowledged influence","Acknowledged debt","Acknowledged model"].includes(e.kind))
        label=outward?"Influenced":"Influenced by";
      if(e.kind==="Visual response")label=outward?"Visual response by":"Visual response to";
      if(e.kind==="Critical appreciation")label=outward?"Appreciated by":"Admired";
      return {shared:peers.has(other),label,name:authors.get(other)?.name};
    }).filter(e=>e.name).sort((a,b)=>Number(b.shared)-Number(a.shared));
    const same=peers.has(a)?'<span class="trait shared">✦ Same author</span>':"";
    return same+links.slice(0,Math.max(2,links.filter(e=>e.shared).length)).map(e=>
      '<div class="writer-tie'+(e.shared?' shared':'')+'"><small>'+s(e.label)+'</small>'+(e.shared?"✦ ":"")+s(e.name)+'</div>').join("")||"No recorded link";
  }
  function scale(id,key){
    const value=data.readings[id]?.[key];
    if(!value)return "Not assessed";
    return '<span class="measure" aria-hidden="true">'+[1,2,3].map(n=>n<=value?"<i></i>":"<i class=dim></i>").join("")+'</span>'+s(scoreLabel(key,value));
  }
  function renderTable(){
    const row=(name,read)=>'<tr><th scope="row">'+name+'</th>'+ids.map(id=>
      '<td><small class="metric-name" aria-hidden="true">'+name+'</small>'+read(id)+'</td>').join("")+'</tr>';
    const columns=ids.map(id=>{
      const w=works.get(id);
      return '<th scope="col">'+remove(id)+jacket(id)+'<strong>'+s(w.title)+'</strong><span>'+s(w.author||"Collective work")+'</span></th>';
    }).join("");
    const metricRows=scoreFields.map(key=>row(key[0].toUpperCase()+key.slice(1),id=>scale(id,key))).join("");
    return '<header><div><h2 id="compare-heading">Compare books</h2><p>'+
      (ids.length===1?"Add another cover in Discover to compare.":"✦ Shared themes, styles and author connections")+'</p></div>'+
      '<button type="button" data-clear-tray>Clear all</button><button type="button" data-dismiss aria-label="Close comparison">×</button></header>'+
      '<div class="compare-scroll" tabindex="0" role="region" aria-label="Side-by-side book comparison">'+
      '<table style="--books:'+count()+'"><thead><tr><th scope="col">Reading profile</th>'+columns+'</tr></thead><tbody>'+
      row("Length",id=>'<b>'+pageCount(id)+'</b>')+
      row("Time",id=>'<b>'+durationText(readingLength(id))+'</b>')+metricRows+
      row("Themes",id=>traits(id,"theme"))+row("Writing style",id=>traits(id,"style"))+
      row("Author links",relations)+
      row("Edition",id=>s(readingLength(id).edition||"Personal copy"))+
      '</tbody></table></div><footer><span>First-read estimates · Page counts vary by edition.</span>'+
      '<nav aria-label="Scroll comparison"><button type="button" data-scroll="-1" aria-label="Previous column">←</button>'+
      '<button type="button" data-scroll="1" aria-label="Next column">→</button></nav></footer>';
  }
  function sizePanel(){
    if(!dialog?.open)return;
    const scroller=dialog.querySelector(".compare-scroll");
    dialog.style.setProperty("--columns",count());
    dialog.querySelector("nav").hidden=scroller.scrollWidth<=scroller.clientWidth+1;
  }
  window.addEventListener("resize",sizePanel);
  function review(){
    if(!ids.length)return;
    dialog=document.createElement("dialog");
    dialog.className="compare-panel";
    dialog.setAttribute("aria-labelledby","compare-heading");
    dialog.innerHTML=renderTable();
    dialog.addEventListener("close",e=>e.target.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
    sizePanel();
    dialog.querySelector("[data-dismiss]").focus({preventScroll:true});
  }
  document.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if(!button)return;
    if(button.matches(".compare-add"))return add(button.closest(".discover").dataset.centre);
    if(!button.closest(".compare-panel,.compare-dock"))return;
    if(button.hasAttribute("data-review"))return review();
    if(button.hasAttribute("data-dismiss"))return dialog.close();
    if(button.hasAttribute("data-fold")){
      folded=!folded;
      paint();
      return dock.querySelector("[data-fold]").focus({preventScroll:true});
    }
    if(button.hasAttribute("data-scroll")){
      const width=dialog.querySelector("td").getBoundingClientRect().width;
      dialog.querySelector(".compare-scroll").scrollBy({left:Number(button.dataset.scroll)*width});
      return;
    }
    if(button.hasAttribute("data-unpin")||button.hasAttribute("data-clear-tray")){
      ids=button.hasAttribute("data-clear-tray")?[]:ids.filter(id=>id!==button.dataset.unpin);
      paint();
      if(dialog?.open&&ids.length){
        const {scrollLeft,scrollTop}=dialog.querySelector(".compare-scroll");
        dialog.innerHTML=renderTable();
        sizePanel();
        dialog.querySelector(".compare-scroll").scrollTo(scrollLeft,scrollTop);
        dialog.querySelector("[data-dismiss]").focus({preventScroll:true});
      }else if(!ids.length){
        dialog?.close();
        main.querySelector(".compare-add")?.focus({preventScroll:true});
      }else dock.querySelector("[data-review]").focus({preventScroll:true});
    }
  });
  return {mount,add,count,shortcut};
})();

/* The map stays mounted during a save, including its current lens and centre. */
const discoverDrop=(()=>{
  const covers=".discover .focus-art,.discover .satellite,.discover .orbit-strip button,.selection .pick-art";
  const snapshot=()=>readingSnapshots.get("tracker");
  const {notify}=shelfActions;
  let drag,dialog;
  function shortcut(){
    return compareTray.shortcut()+(localTracker&&snapshot()?'<button type="button" class="discover-save" aria-haspopup="dialog" title="Drag a cover or choose a destination">⠿ Save to…</button>':"");
  }
  async function save(source,id,target,year){
    if(target==="compare")return compareTray.add(id);
    const before=snapshot(),name=title(id);
    if(!before||!source.isConnected||!works.has(id))return;
    const state=structuredClone(before.state);
    let result;
    if(target==="owned"){
      const holdings=state.holdings??={};
      if(holdings[id]?.status==="owned")return notify(name+" is already on your shelf.");
      holdings[id]={...holdings[id],status:"owned"};
      result="Marked as owned";
    }else if(target==="future"){
      const status=state.books[id]?.status||"unread";
      if(status==="future")return notify(name+" is already in To read.");
      if(status!=="unread"&&!confirm("Move “"+name+"” from "+readingStatus[status]+" to To read? Your reading history and notes will stay."))return;
      coverBacks.changeStatus(state,id,"future");
      reconcileQueue(state);
      result="Added to your future list";
    }else if(target==="path"){
      if(!readingLength(id))return notify("Add a page count before planning this book.");
      const plan=(state.plans??={})[year]??=yearPath.get(year);
      if(plan.ids.includes(id))return notify(name+" is already on your "+year+" path.");
      plan.ids.push(id);
      const forecast=yearPath.analyse(year,plan).prediction;
      result=year+" path"+(forecast?" · Estimated finish "+forecast:"");
    }else return;
    try{
      await yearPath.commit(state,before.revision);
      const saved=snapshot();
      if(!source.isConnected)return;
      coverBacks.refresh(id,{tracker:saved});
      notify(name+" · "+result,async()=>{
        if(snapshot().revision!==saved.revision)return notify("Your reading log has changed since this save. Undo is unavailable.");
        try{
          await yearPath.commit(before.state,saved.revision);
          if(source.isConnected){
            coverBacks.refresh(id,{tracker:snapshot()});
            notify("Undone · "+name);
          }
        }catch(error){notify(error.message);}
      });
    }catch(error){notify(error.message);}
  }

  function options(year){
    const places=localTracker&&snapshot()?[
      ["owned","My shelf","Mark owned"],["future","To read","Future list"],["path",year+" path","Add to year"]
    ]:[];
    places.push(["compare","Compare",compareTray.count()+" of 5"]);
    return '<div class="discover-targets">'+places.map(([key,label,help])=>'<button type="button" data-place="'+key+'">'+label+'<small>'+help+'</small></button>').join("")+'</div>';
  }
  document.addEventListener("click",event=>{
    const source=event.target.closest(".discover-save")?.closest(".discover");
    if(!source)return;
    const id=source.dataset.centre,year=yearPath.destination();
    dialog=document.createElement("dialog");
    dialog.className="discover-choices";
    dialog.setAttribute("aria-label","Save "+title(id));
    dialog.innerHTML='<button type="button" aria-label="Close">×</button><strong>'+s(title(id))+'</strong>'+
      '<label>Path year <select data-dock-year>'+yearPath.yearOptions(year)+'</select></label>'+options(year)+
      '<p>You can also drag a cover in Discover to see these destinations. On touchscreens, hold the cover first.</p>';
    dialog.onchange=()=>dialog.querySelector(".discover-targets").outerHTML=options(dialog.querySelector("select").value);
    dialog.onclick=e=>{
      const button=e.target.closest("button");
      if(!button)return;
      dialog.close();
      if(button.dataset.place)save(source,id,button.dataset.place,yearPath.destination());
    };
    dialog.addEventListener("close",e=>e.target.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  });

  function origin(event){
    if(event.target.closest(".jacket-dots"))return;
    return event.target.closest(covers);
  }
  function arm(event,point,pointer){
    const source=origin(event),img=source?.querySelector("img[data-jacket]");
    if(!img||drag)return;
    drag={source,img,id:img.dataset.jacket,x:point.clientX,y:point.clientY,pointer};
    if(pointer===null){
      drag.timer=setTimeout(begin,350);
      source.addEventListener("touchmove",touchMove,{passive:false});
    }
  }
  function begin(){
    if(!drag?.source.isConnected)return cancel();
    const d=drag;
    d.year=yearPath.destination();
    const deck=d.source.closest(".cosmos");
    if(deck)clearPreview(deck);
    if(d.pointer!==null)d.source.setPointerCapture(d.pointer);
    d.tray=document.createElement("div");
    d.tray.className="discover-tray"+(d.y>innerHeight*.62?" above":"");
    d.tray.innerHTML=options(d.year);
    d.ghost=document.createElement("div");
    d.ghost.className="drag-jacket";
    d.ghost.innerHTML='<img alt=""><span>'+s(title(d.id))+'</span>';
    d.ghost.firstChild.src=d.img.src;
    document.body.classList.add("shelf-dragging");
    document.body.append(d.tray,d.ghost);
    move(d.x,d.y);
  }
  function move(x,y){
    const d=drag;
    d.ghost.style.transform="translate("+Math.min(innerWidth-100,Math.max(0,x-50))+"px,"+(y<190?y+46:y-190)+"px)";
    const hit=document.elementFromPoint(x,y)?.closest(".discover-tray [data-place]");
    if(hit!==d.hit){
      d.hit?.classList.remove("ready");
      hit?.classList.add("ready");
      d.hit=hit;
    }
  }
  function cancel(){
    const d=drag;
    if(!d)return;
    drag=null;
    clearTimeout(d.timer);
    if(d.pointer===null)d.source.removeEventListener("touchmove",touchMove);
    if(!d.tray)return;
    if(d.pointer!==null&&d.source.hasPointerCapture(d.pointer))d.source.releasePointerCapture(d.pointer);
    d.tray.remove();d.ghost.remove();
    document.body.classList.remove("shelf-dragging");
    // Prevent the click generated by releasing a dragged link, even outside the tray.
    const block=e=>{
      if(e.detail&&d.source.contains(e.target)){e.preventDefault();e.stopImmediatePropagation();}
    };
    window.addEventListener("click",block,true);
    setTimeout(()=>window.removeEventListener("click",block,true),300);
  }
  function finish(point){
    const d=drag;
    if(d.tray)move(point.clientX,point.clientY);
    cancel();
    if(d.hit)save(d.source,d.id,d.hit.dataset.place,d.year);
  }
  document.addEventListener("dragstart",e=>{if(drag||origin(e))e.preventDefault();});
  document.addEventListener("contextmenu",e=>{if(drag?.pointer===null)e.preventDefault();});
  document.addEventListener("pointerdown",e=>{
    if(e.isPrimary&&e.pointerType!=="touch"&&e.button===0)arm(e,e,e.pointerId);
  });
  document.addEventListener("pointermove",e=>{
    if(drag?.pointer!==e.pointerId)return;
    if(!drag.tray&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>6)begin();
    if(drag?.tray)move(e.clientX,e.clientY);
  },true);
  document.addEventListener("pointerup",e=>{if(drag?.pointer===e.pointerId)finish(e);},true);
  for(const name of ["pointercancel","lostpointercapture"])document.addEventListener(name,e=>{
    if(drag?.pointer===e.pointerId)cancel();
  });
  document.addEventListener("touchstart",e=>{
    if(e.touches.length===1)arm(e,e.touches[0],null);
    else cancel();
  },{passive:true});
  function touchMove(e){
    if(drag?.pointer!==null)return;
    const {clientX:x,clientY:y}=e.touches[0];
    if(!drag.tray){
      if(Math.hypot(x-drag.x,y-drag.y)>8)cancel();
    }else{
      if(e.cancelable)e.preventDefault();
      move(x,y);
    }
  }
  document.addEventListener("touchend",e=>{
    if(drag?.pointer!==null)return;
    if(drag.tray&&e.cancelable)e.preventDefault();
    finish(e.changedTouches[0]);
  },{passive:false,capture:true});
  document.addEventListener("touchcancel",cancel);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")cancel();});
  window.addEventListener("blur",cancel);
  window.addEventListener("hashchange",()=>{cancel();dialog?.close();});
  return {shortcut};
})();

/* One explorer for the home draw or any ordered set of catalogue records.
   Only the current starting row and related covers are rendered. */
const orbitMemory = new Map();
const trails = new Map();
function whyRelated(from,[to,kind,key,more]){
  if(more)return [[to,kind,key],...more].map(edge=>whyRelated(from,edge)).join(" + ");
  if(kind==="personal")return key;
  const a=works.get(from);
  if(kind==="guide"){
    const other=key===from?to:from;
    return guide(key).links.find(link=>link.id===other).why;
  }
  if(kind==="writers"){
    const e=data.influences[key];
    return e.kind+" · "+authors.get(e.earlier).name+" "+(isParallel(e)?"↔":"→")+" "+authors.get(e.later).name;
  }
  if(kind==="via")return "Both books are paired with "+title(key)+" in the guides.";
  if(kind==="author")return "Another work by "+a.author;
  const labels={path:"Reading path",series:"Series or collection",genre:"Shared genre",lens:"Literary lens",theme:"Shared theme",style:"Craft focus"};
  return labels[kind]+" · "+key;
}
function trailNote(history){
  if(!history.length)return '<span class="trail-hint">Explore all '+guideIds.length+' guides through the surrounding covers.</span>';
  const {from,edge}=history.at(-1);
  const proof=[edge,...(edge[3]||[])].some(item=>item[1]==="writers")?href(influenceUrl(works.get(from).authorId),"Author evidence ↗","author-proof"):"";
  return '<button type="button" data-retrace aria-label="Back to '+s(title(from))+'">← '+s(title(from))+'</button> '+
    '<span>'+s(whyRelated(from,edge))+'</span> '+proof;
}
function relatedMoons(id,links){
  return links.map((edge,k)=>{
    const label=title(edge[0])+" · "+whyRelated(id,edge);
    return moon(edge[0],k,links.length,0,'data-neighbour="'+k+'"',label,k+1);
  }).join("");
}
function moon(id,k,count,side,attribute,label,number){
  const t=-Math.PI/2+(k+.5)*2*Math.PI/count;
  const turn=Math.round(8*Math.sin(2*t+1));
  const x=50+43*Math.cos(t), y=49+39*Math.sin(t);
  const style='--x:'+x.toFixed(2)+'%;--y:'+y.toFixed(2)+'%;--twist:'+turn+'deg;--side:'+side+';--distance:'+Math.abs(side);
  return '<button type="button" class="satellite'+(Math.abs(side)>2?' outer':'')+'" '+attribute+
    ' data-slot="'+side+'" aria-label="Explore '+s(label)+'" style="'+style+'">'+thumb(id)+'<small>'+orbitNumber(number)+'</small></button>';
}
function trailFor(key,seed){
  const trail=trails.get(key);
  if(trail?.seed===seed)return trail;
  const savedChoice=!trail&&activeFavourite(key);
  const choice=savedChoice||(!trail&&key==="|Discover"&&homeChoice);
  const fresh={seed,steps:[],...lensSettings(choice?.settings||trail),page:0};
  if(choice){
    fresh.anchor=choice.id;
    if(savedChoice&&key!=="|Discover")fanMode=!!savedChoice.fan;
  }
  trails.set(key,fresh);
  return fresh;
}
function centre(trail){
  return trail.steps.at(-1)?.edge[0]||trail.anchor||trail.seed;
}
const orbitNumber = n => String(n).padStart(2,"0");
let paperMode = !!saved.paper, fanMode = !!saved.fan && !location.hash.startsWith("#/orbit/");
const orbitKey = name => lastRoute+"|"+name;

let originOrbit;
function orbitReturn(id){
  const origin=originOrbit?.id===id?originOrbit.url:picks[featured]===id?"#/":null;
  return origin?href(origin,"Return to orbit ↗","text-link orbit-return"):"";
}
function skyArt(){
  const rings = Array.from({length:28},(_,i)=>
    '<ellipse cx="350" cy="300" rx="'+(212+3.4*i)+'" ry="'+(151+3.2*i)+'" transform="rotate('+(-38+i*2.7)+' 350 300)"/>').join("");
  const points = [[67,229],[213,86],[482,80],[608,151],[651,335],[553,481],[387,539],[144,477],[47,358]];
  return '<svg class="sky" viewBox="0 0 700 600" preserveAspectRatio="none" aria-hidden="true" fill="none">'+
    '<g stroke="currentColor" stroke-width=".66">'+rings+'</g><ellipse cx="350" cy="300" rx="305" ry="244" stroke="#ded5ff66"/>'+
    points.map(([x,y],i)=>'<circle cx="'+x+'" cy="'+y+'" r="'+(i%3===0?3:1.9)+'" fill="'+(i%2?'#b2ffed':'#ebdfff')+'"/>').join("")+'</svg>';
}
function orbitOption(items,name,year=""){
  const ids = [...new Set(items.filter(id=>works.has(id) && guide(id)))];
  if(ids.length<2) return "";
  return '<div class="orbit-option" data-name="'+s(name)+'" data-ids="'+s(ids.join(" "))+'" data-year="'+s(year)+'">'+
    '<button type="button" class="open-orbit" aria-expanded="false"><span aria-hidden="true">✧</span> Explore in orbit <small>'+ids.length+' guides</small></button></div>';
}
function expandOrbit(el,open){
  const button=el.querySelector(".open-orbit"), label=el.dataset.name;
  button.setAttribute("aria-expanded",String(open));
  button.firstElementChild.nextSibling.textContent=open?" Close orbit ":" Explore in orbit ";
  el.querySelector(".cosmos")?.remove();
  if(open) el.insertAdjacentHTML("beforeend",orbitMarkup(el.dataset.ids.split(" "),label,false,el.dataset.year));
  else orbitMemory.delete(orbitKey(label));
}
function restoreOrbits(root=main){
  root.querySelectorAll(".orbit-option").forEach(el=>{
    if(orbitMemory.has(orbitKey(el.dataset.name))) expandOrbit(el,true);
  });
}
function orbitSlice(ids,n){
  const start = Math.floor(n/12)*12;
  return ids.slice(start,start+12).map((_,i)=>start+i);
}
function orbitScene(ids,n,homePage,year,id){
  const w=works.get(id), item=data.club[year]?.find(x=>x.guide===id);
  const length=item?ownedEdition.club(item):readingLength(id), level=item||data.readings[id];
  const heading=homePage?"h1":"h2";
  const label=publicationDate(w);
  const teaser = item?.note ? s(item.note) : invitation(id,true);
  return {
    art:'<a class="focus-art" aria-label="Open '+s(w.title)+'" href="'+book(id)+'">'+folio(id)+'</a>',
    copy:'<div class="orbit-kicker">'+(id===ids[n]?orbitNumber(n+1)+' / '+orbitNumber(ids.length):"Related reading")+(label?'<i></i>'+s(label):'')+'</div>'+
      '<'+heading+' class="orbit-title" style="--size:'+(w.title.length>46?3.5:w.title.length>24?4.4:5.7)+'vw">'+href(book(id),w.title)+'</'+heading+'>'+
      '<p class="focus-by">'+byline(w)+'</p><p class="focus-blurb">'+teaser+'</p>'+
      '<div class="orbit-meta"><span>'+pageCount(id)+'</span><span>'+durationText(length)+'</span><span>'+
      s(scoreLabel("difficulty",level.difficulty))+'</span></div>'+
      (item?.scope?meta(item.scope):""),
    links:href(book(id),"Read the guide ↗","button read-guide")+fiveLink(id)+(item?href("#/club/"+year+"/"+item.id,"Journal","text-link"):"")
  };
}
function orbitMoons(ids,n,id,lens){
  const slice=orbitSlice(ids,n);
  const others=slice.filter(i=>i!==n);
  const count=others.length;
  if(fanMode&&lens.filtered)return lens.edges.map((edge,k)=>{
    const side=(k%2?-1:1)*(1+Math.floor(k/2));
    return moon(edge[0],k,lens.edges.length,side,'data-neighbour="'+k+'"',title(edge[0])+" · "+whyRelated(id,edge),k+1);
  }).join("");
  const moons=fanMode?others.map((index,k)=>{
    const offset=(index-n+slice.length)%slice.length;
    const side=offset<=slice.length/2?offset:offset-slice.length;
    return moon(ids[index],k,count,side,'data-star="'+index+'"',title(ids[index]),index+1);
  }).join(""):relatedMoons(id,lens.edges);
  return moons;
}
function orbitTray(ids,n,lens,homeDraw,homePage){
  if(lens.filtered){
    const hits=lens.edges.map(([id],index)=>'<button type="button" data-neighbour="'+index+'" aria-label="Select '+s(title(id))+'">'+thumb(id)+'</button>').join("");
    return '<span>Matches</span><div class="orbit-strip">'+hits+'</div><span class="orbit-count">'+lens.count+'</span>';
  }
  const pages=ids.length>12;
  const strip=orbitSlice(ids,n).map(index=>'<button type="button" data-star="'+index+'" aria-pressed="'+(index===n)+'" aria-label="Select '+s(title(ids[index]))+
    '" title="'+s(title(ids[index]))+'">'+thumb(ids[index])+'</button>').join("");
  return (pages?'<button type="button" data-batch="-1" aria-label="Previous group">‹</button>':'<span>'+(homeDraw?'Start here':homePage?'First circle':'In order')+'</span>')+
    '<div class="orbit-strip">'+strip+'</div>'+(pages?'<button type="button" data-batch="1" aria-label="Next group">›</button>':'<span class="orbit-count">'+orbitNumber(n+1)+' / '+orbitNumber(ids.length)+'</span>');
}
function syncMatchTray(el,lens){
  const tray=el.querySelector(".orbit-tray");
  const homePage=el.classList.contains("discover");
  const personal=lens.filtered;
  tray.innerHTML=orbitTray(el.dataset.ids.split(" "),Number(el.dataset.index),lens,homePage&&!active,homePage);
  for(const arrow of el.querySelectorAll("[data-turn]"))arrow.disabled=personal&&!lens.edges.length;
  const strip=tray.querySelector(".orbit-strip");
  const selected=strip.querySelector("[aria-pressed=true]");
  if(selected&&strip.scrollWidth>strip.clientWidth)strip.scrollLeft=selected.offsetLeft-strip.offsetLeft-(strip.clientWidth-selected.offsetWidth)/2;
}
function orbitMarkup(ids,name,homePage,year=""){
  const prior=orbitMemory.get(orbitKey(name));
  const homeDraw=homePage && !active;
  const n=homeDraw?featured:Math.max(ids.indexOf(prior),0);
  orbitMemory.set(orbitKey(name),ids[n]);
  const trail=trailFor(orbitKey(name),ids[n]);
  const id=centre(trail);
  const lens=lensView(id,trail);
  const scene=orbitScene(ids,n,homePage,year,id), moons=orbitMoons(ids,n,id,lens);
  return '<section class="cosmos dark '+(homePage?'discover':'embedded')+(fanMode?' fan':'')+'" data-index="'+n+'" data-centre="'+s(id)+'" data-ids="'+s(ids.join(" "))+'" aria-label="'+s(name)+'">'+
    '<div class="orbit-inner"><div class="orbit-tools"><strong>'+s(name)+'</strong>'+
    (homeDraw && works.has(resume)?href(book(resume),"Resume "+title(resume)+" ↗","resume-guide"):"")+
    (active==="orbit" && homePage?href(book(ids[0]),"← Guide","text-link"):"")+
    '<div class="orbit-filters">'+lens.control+'</div><div class="mode-pair">'+
    '<button type="button" data-mode="orbit" aria-pressed="'+!fanMode+'">Orbit</button><button type="button" data-mode="fan" aria-pressed="'+fanMode+'">Gallery</button></div>'+
    (homeDraw?'<button type="button" data-draw>'+drawLabel(lens)+'</button>':'')+'</div>'+
    '<div class="orbit-layout"><div class="star-map">'+skyArt()+'<div class="moons">'+moons+'</div><div class="sun">'+scene.art+'</div></div>'+
    '<div class="orbit-text"><div class="copy-stage"><div class="focus-copy" aria-live="polite" aria-atomic="true">'+scene.copy+'</div><aside class="peek-copy" aria-live="polite"></aside></div>'+
    '<div class="orbit-actions"><div class="guide-actions">'+scene.links+'</div>'+
    '<div class="turn-pair"><button type="button" data-turn="-1" aria-label="Previous novel">←</button><button type="button" data-turn="1" aria-label="Next novel">→</button></div></div>'+
    '<div class="orbit-marks">'+coverMark(id)+quickFuture(id)+(homePage?discoverDrop.shortcut():"")+'</div><div class="trail-note" aria-live="polite">'+lensNote(trail,lens)+'</div></div></div>'+
    '<div class="orbit-tray">'+orbitTray(ids,n,lens,homeDraw,homePage)+
    '</div></div></section>';
}
function orbitMarks(el,id){
  return coverMark(id)+quickFuture(id)+(el.classList.contains("discover")?discoverDrop.shortcut():"");
}
function lensNote(trail,lens){
  return (lens.message?'<span class="lens-result">'+lens.message+'</span> ':"")+
    (trail.steps.length||!lens.message?trailNote(trail.steps):"");
}
function visibleLinks(el){
  const trail=trails.get(orbitKey(el.getAttribute("aria-label")));
  return lensView(el.dataset.centre,trail).edges;
}
function orbitMove(el,step,fromBatch=false,absolute=false,action="seed"){
  clearPreview(el);
  const option=el.closest(".orbit-option"), ids=el.dataset.ids.split(" ");
  if(action==="seed"&&!absolute){
    const trail=orbitTrail(el);
    if(hasFilters(trail)&&step<0&&trail.steps.length)return orbitMove(el,0,false,false,"back");
    if(hasFilters(trail)){
      const hits=visibleLinks(el);
      if(!hits.length)return;
      action="follow";
      step=step<0?hits.length-1:0;
    }
  }
  const current=Number(el.dataset.index);
  let next=absolute?step:current+step;
  if(fromBatch){
    const groups=Math.ceil(ids.length/12);
    next=((Math.floor(current/12)+step+groups)%groups)*12;
  }
  const n=action==="seed"?(next+ids.length)%ids.length:current;
  const key=orbitKey(el.getAttribute("aria-label"));
  const trail=trailFor(key,ids[n]);
  let source;
  if(action==="follow"){
    const from=centre(trail), edge=typeof step==="string"?
      lensView(from,trail).result.find(row=>row[0]===step):visibleLinks(el)[step];
    if(!edge)return;
    trail.steps.push({from,edge,settings:lensSettings(trail)});
    trail.page=0;
    source=el.querySelector('[data-neighbour="'+step+'"]');
  }else if(action==="back"){
    Object.assign(trail,trail.steps.pop().settings);
  }
  else if(action==="seed"){
    delete trail.anchor;
    trail.steps=[];
    trail.page=0;
    source=el.querySelector('.satellite[data-star="'+n+'"]');
  }
  const id=centre(trail);
  const from=source?.getBoundingClientRect();
  if(!option && !active) featured=n;
  orbitMemory.set(key,ids[n]);
  const scene=orbitScene(ids,n,!option,option?.dataset.year,id);
  const lens=lensView(id,trail);
  const moons=orbitMoons(ids,n,id,lens);
  el.querySelector(".orbit-filters").innerHTML=lens.control;
  el.dataset.centre=id;
  if(action!=="mode"){
    updateHomeChoice(el,trail);
    refreshHomeSelection(el,lens);
  }
  el.querySelector(".trail-note").innerHTML=lensNote(trail,lens);
  const focus=el.contains(document.activeElement)?document.activeElement:null;
  const refocus=focus?.closest(".orbit-strip,.moons,.sun,.focus-copy,.guide-actions");
  el.dataset.index=n;
  el.querySelector(".moons").innerHTML=moons;
  el.querySelector(".sun").innerHTML=scene.art;
  if(from?.width && !matchMedia("(prefers-reduced-motion: reduce)").matches){
    const art=el.querySelector(".focus-art img");
    const to=art.getBoundingClientRect();
    const x=from.left+from.width/2-to.left-to.width/2;
    const y=from.top+from.height/2-to.top-to.height/2;
    art.animate([{transform:"translate("+x+"px,"+y+"px) scale(.38)"},{transform:"none"}],
      {duration:420,easing:"cubic-bezier(.16,.76,.26,1)"});
  }
  el.querySelector(".focus-copy").innerHTML=scene.copy;
  el.querySelector(".guide-actions").innerHTML=scene.links;
  el.querySelector(".orbit-marks").innerHTML=orbitMarks(el,id);
  syncMatchTray(el,lens);
  if(action==="back") (el.querySelector("[data-retrace]")||el.querySelector(".focus-art")).focus({preventScroll:true});
  else if(refocus) el.querySelector(refocus.matches(".orbit-strip")&&!lens.filtered?'.orbit-strip [aria-pressed=true]':'.focus-art').focus({preventScroll:true});
}
document.addEventListener("click",event=>{
  const target=event.target.closest("button,a");
  if(!target||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return;
  const el=target.closest(".cosmos");
  if(target.matches('a[href^="#/book/"]')){
    originOrbit=el?{url:"#/"+lastRoute,id:target.hash.slice(7)}:null;
    const tile=target.closest(".pick");
    if(tile&&!tile.querySelector("[data-match-id]")){
      featured=picks.indexOf(target.hash.slice(7));
      trails.delete(orbitKey("Discover"));
    }
  }
  if(target.matches(".brand,[data-draw]")){
    originOrbit=null;
    const discovery=main.querySelector(".discover");
    if(discovery)updateHomeChoice(discovery,orbitTrail(discovery));
    if(!active&&discovery&&hasFilters(orbitTrail(discovery))){
      event.preventDefault();
      const lens=lensView(discovery.dataset.centre,orbitTrail(discovery));
      refreshHomeSelection(discovery,lens,true);
      if(target.matches(".brand"))window.scrollTo(0,0);
      else if(!lens.count)showBlend(discovery,lens,"[data-rule]");
      else main.querySelector(".selection").scrollIntoView({block:"start"});
      return;
    }
    trails.delete("|Discover");
    picks=[];
    readingPositions.delete("");
    if(active!=="")return;
    event.preventDefault();
    render();
    if(!target.matches(".brand")){
      main.querySelector(".discover").scrollIntoView();
      main.querySelector(".discover [data-draw]").focus({preventScroll:true});
    }
  } else if(target.matches(".explore-related")){
    fanMode=false;
    const key="orbit/"+target.hash.slice(8)+"|Connected books";
    trails.delete(key);
    orbitMemory.delete(key);
    persist();
  } else if(target.matches("[data-paper]")){
    paperMode=!paperMode;
    target.setAttribute("aria-pressed",String(paperMode));
    target.closest(".book").classList.toggle("paper",paperMode);
    persist();
  } else if(target.matches(".open-orbit")){
    const option=target.parentElement, open=target.getAttribute("aria-expanded")==="false";
    expandOrbit(option,open);
    if(open) option.scrollIntoView({block:"start"});
  } else if(target.matches("[data-peek]")){
    const home=main.querySelector(".discover");
    if(target.dataset.matchId)orbitMove(home,target.dataset.matchId,false,false,"follow");
    else orbitMove(home,Number(target.dataset.peek),false,true);
    home.scrollIntoView();
    home.querySelector(".focus-art").focus({preventScroll:true});
  } else if(el){
    if(target.hasAttribute("data-prev-matches"))redrawLens(el,"previous");
    if(target.hasAttribute("data-more-matches"))redrawLens(el,"more");
    if(target.hasAttribute("data-clear-lens"))redrawLens(el,"reset");
    if(target.hasAttribute("data-neighbour")) orbitMove(el,Number(target.dataset.neighbour),false,false,"follow");
    if(target.hasAttribute("data-retrace")) orbitMove(el,0,false,false,"back");
    if(target.hasAttribute("data-star")) orbitMove(el,Number(target.dataset.star),false,true);
    if(target.hasAttribute("data-turn")) orbitMove(el,Number(target.dataset.turn));
    if(target.hasAttribute("data-batch")) orbitMove(el,Number(target.dataset.batch),true);
    if(target.hasAttribute("data-mode")){
      fanMode=target.dataset.mode==="fan";
      main.querySelectorAll(".cosmos").forEach(node=>{
        node.classList.toggle("fan",fanMode);
        orbitMove(node,0,false,false,"mode");
        node.querySelectorAll("[data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===target.dataset.mode)));
      });
      persist();
    }
  }
});
document.addEventListener("keydown",event=>{
  if(event.defaultPrevented||event.ctrlKey||event.altKey||event.shiftKey||event.metaKey||event.target.closest("input,textarea,select,[contenteditable]")) return;
  const el=event.target.closest(".cosmos")||event.target.closest(".orbit-option")?.querySelector(".cosmos")||
    (["BODY","MAIN"].includes(event.target.tagName)?main.querySelector(".discover"):null);
  if(!el||el.getBoundingClientRect().bottom<100)return;
  if(event.key==="Escape"&&el.closest(".orbit-option")){
    const option=el.closest(".orbit-option");
    expandOrbit(option,false);
    option.querySelector("button").focus();
  }
  if(["ArrowLeft","ArrowRight"].includes(event.key)){
    event.preventDefault();
    orbitMove(el,event.key==="ArrowLeft"?-1:1);
  }
});
let swipe;
document.addEventListener("touchstart",event=>{
  const el=event.target.closest(".star-map");
  swipe=el&&event.touches.length===1?{el,x:event.touches[0].clientX,y:event.touches[0].clientY}:null;
},{passive:true});
document.addEventListener("touchend",event=>{
  if(event.defaultPrevented)swipe=null;
  if(!swipe)return;
  const {el,x,y}=swipe;
  swipe=null;
  const dx=event.changedTouches[0].clientX-x,dy=event.changedTouches[0].clientY-y;
  if(el.isConnected&&Math.abs(dx)>Math.max(42,Math.abs(dy)*1.6)){
    if(event.cancelable)event.preventDefault();
    orbitMove(el.closest(".cosmos"),dx<0?1:-1);
  }
},{passive:false});
startAtlas();
