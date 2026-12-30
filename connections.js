"use strict";

const listsUrl = key => "#/lists/"+key;
const influenceUrl = id => "#/influences/"+id;
const byline = w => w.personal && !w.authorId ? s(w.author||"Personal book") : w.authorId ? href(person(w.authorId),w.author,"author-link") : "Collective work";
const linksBar = () => '<div class="discovery-nav">'+href("#/lists","All lists","text-link")+
  href("#/influences","Influence tree","text-link")+href("#/library","Library","text-link")+'</div>';
function tagsFor(w){
  return '<div class="origin-tags" data-tag-work="'+s(w.id)+'">'+w.lists.map(k=>href(listsUrl(k),data.lists[k].name,"origin")).join("")+'</div>';
}
function clubLogs(w){
  return Object.entries(data.club).map(([year,items])=>{
    const item=items.find(x=>x.guide===w.id);
    return item ? href("#/club/"+year+"/"+item.id,"WC "+year.slice(-2)+" journal ↗","text-link") : "";
  }).join(" ");
}
function catalogueTile(w,detail,view){
  const path=book(w.id);
  const caption='<div class="metadata">'+byline(w)+' · '+status(w)+(readingLength(w.id)&&!["pages","duration"].includes(shelf.sort)?' · '+pageLabel(w.id):"")+'</div>';
  if(view==="grid") return '<article class="tile"><a class="card" href="'+path+'">'+coverMark(w.id)+folio(w.id)+
    '<div class="card-body"><b>'+s(w.title)+'</b></div></a>'+caption+(detail?meta(detail):"")+tagsFor(w)+'</article>';
  return '<li><a class="row-book" href="'+path+'"><span>'+coverMark(w.id)+thumb(w.id)+'</span><span class="list-title">'+s(w.title)+
    (detail?'<span class="metadata">'+s(detail)+'</span>':"")+'</span></a><div>'+caption+tagsFor(w)+'</div></li>';
}
function listRow(w,key){
  const list=data.lists[key], sec=list?.seconds?.[w.id];
  const time=sec==null?"":'<a class="timecode" href="https://www.youtube.com/watch?v='+list.video+'&amp;t='+sec+
    's" target="_blank" rel="noreferrer">'+Math.floor(sec/60)+':'+String(sec%60).padStart(2,"0")+' ↗</a>';
  return '<li class="title-row"><div>'+coverMark(w.id)+thumb(w.id)+'</div><div class="row-copy">'+href(book(w.id),w.title,"row-title")+
    '<div class="metadata">'+byline(w)+' · '+(publicationDate(w)?s(publicationDate(w))+' · ':"")+(readingLength(w.id)?pageLabel(w.id)+" · ":"")+(guide(w.id) ? durationText(readingLength(w.id))+" · Full guide" : w.personal ? durationText(readingLength(w.id))+" · Personal book" : "Index entry")+
    '</div>'+tagsFor(w)+'</div><div class="row-actions">'+time+clubLogs(w)+'</div></li>';
}

function listDirectory(){
  const cards=Object.entries(data.lists).map(([key,list])=>{
    const covers=list.ids.slice(0,3).map(thumb).join("");
    return '<a class="collection-tile" href="'+listsUrl(key)+'"><span class="collection-art">'+(covers||'＋')+'</span><span>'+
      eyebrow(list.video?"Write Conscious · Video":list.personal?"Personal":list.year?"WC Book Club":"Library")+
      '<h2>'+s(list.name)+'</h2>'+meta(list.ids.length+" "+(list.ids.length===1?"entry":"entries")+
      (list.pending?.length?" · "+list.pending.length+" unmatched":""))+'</span></a>';
  }).join("");
  return '<section class="wrap directory">'+pageHead("Explore the collection","Reading lists",
    "Follow a tag to find every book on that list. Each title keeps one catalogue entry across lists.")+
    '<div class="cluster">'+(localTracker?href("#/lists/new","Add a list +","button"):"")+
    href("#/influences","Explore author influences →","text-link")+'</div>'+
    (listError?meta(listError):"")+'<div class="collection-grid">'+cards+'</div></section>'+footer();
}
function listsPage(key,edit){
  if (!key) return listDirectory();
  if (key==="new" && localTracker) return listEditor();
  const group=data.lists[key];
  if (!Object.hasOwn(data.lists,key)) return missing();
  if (edit==="edit" && group.personal && localTracker) return listEditor(key);
  const source=group.video?'<a class="text-link" href="https://www.youtube.com/watch?v='+group.video+
    '" target="_blank" rel="noreferrer">'+s(group.title)+' ↗</a>'+meta("Write Conscious · Chapter order. External discussions may contain spoilers."):"";
  return '<section class="wrap directory">'+linksBar()+pageHead(group.video?"Video selections":"Collection",group.name,group.description || "")+
    source+'<div class="cluster list-actions">'+
    (group.year?href("#/club/"+group.year,"Open club tracker →","button"):"")+
    (group.ids.length?'<button class="button outline" data-filter-list="'+s(key)+'">Filter in library</button>':"")+
    (group.personal?href(listsUrl(key)+"/edit","Edit list","text-link"):"")+'</div>'+
    orbitOption(group.ids,group.name)+(group.ids.length?'<ol class="title-list">'+group.ids.map(id=>listRow(works.get(id),key)).join("")+'</ol>':meta("No catalogue books yet."))+
    (group.pending?.length?'<h2>Waiting for a match</h2><ul>'+group.pending.map(t=>'<li>'+s(t)+'</li>').join("")+'</ul>':"")+
    '</section>'+footer();
}

function authorShelf(id,key){
  const all=data.works.filter(w=>w.authorId===id);
  const groups=Object.entries(data.lists).filter(([,g])=>g.ids.some(wid=>works.get(wid).authorId===id));
  const current=groups.find(([k])=>key===k)?.[1];
  const items=current?current.ids.map(wid=>works.get(wid)).filter(w=>w.authorId===id):
    all.sort((a,b)=>(guide(a.id)?.year??Infinity)-(guide(b.id)?.year??Infinity));
  const chip=(k,name,count)=>'<a href="'+person(id)+(k?"/"+k:"")+'"'+
    (k===(current?key:"")?' aria-current="page"':'')+'>'+s(name)+' <span>'+count+'</span></a>';
  return '<div class="author-selection"><h2>'+(current?s(current.name):"Selected works, by publication")+'</h2>'+
    '<nav class="author-filters" aria-label="Author lists">'+chip("","All books",all.length)+
    groups.map(([k,g])=>chip(k,g.name,all.filter(w=>w.lists.includes(k)).length)).join("")+'</nav>'+
    orbitOption(items.map(w=>w.id),"Author shelf")+'<ul class="title-list">'+items.map(w=>listRow(w,key)).join("")+'</ul></div>';
}
// These are relationships with no claim about the direction of influence.
const parallelKinds=new Set(["Critical comparison","Correspondence","Public dispute","Teaching colleagues","Literary contact"]);
const isParallel=e=>parallelKinds.has(e.kind);
function relatedAuthors(id){
  const edges=data.influences.filter(e=>e.earlier===id || e.later===id);
  if(!edges.length) return "";
  return '<div class="lineage-summary">'+href(influenceUrl(id),"View influence tree →","text-link")+
    edges.map(e=>'<span>'+href(person(e.earlier===id?e.later:e.earlier),
      isParallel(e)?"↔ "+authors.get(e.earlier===id?e.later:e.earlier).name:
      e.earlier===id?"→ "+authors.get(e.later).name:authors.get(e.earlier).name+" →")+'</span>').join("")+'</div>';
}
function influencesPage(selected){
  const all=data.influences;
  const connected=new Set(all.flatMap(e=>[e.earlier,e.later]));
  const id=connected.has(selected)?selected:"knut-hamsun";
  const name=aid=>authors.get(aid).name;
  const edges=all.filter(e=>!isParallel(e));
  function branch(items){
    if(!items.length) return "";
    return '<ul class="twigs">'+items.map(e=>{
      const other=e.earlier===id?e.later:e.earlier;
      return '<li><article class="influence-card">'+eyebrow(e.kind)+
        '<h3>'+href(influenceUrl(other),name(other))+'</h3>'+
        '<p>'+s(e.note)+'</p><div class="cluster">'+href(person(other),"Books & lists","text-link")+
        '<a class="text-link" target="_blank" rel="noreferrer" href="'+s(e.url)+'">'+s(e.label)+' ↗</a></div></article></li>';
    }).join("")+'</ul>';
  }
  // A compact lineage follows one longest path. Each step opens its own immediate neighbours.
  function path(root,up,visited=[]){
    const candidates=edges.filter(e=>e[up?"later":"earlier"]===root)
      .map(e=>e[up?"earlier":"later"]).filter(a=>!visited.includes(a));
    const longest=candidates.map(a=>path(a,up,[...visited,root])).sort((a,b)=>b.length-a.length)[0] || [];
    return [root,...longest];
  }
  const chain=path(id,true).reverse().slice(0,-1).concat(path(id,false));
  const route=chain.length<2?'':'<nav class="lineage-route" aria-label="One path through the tree">'+chain.map(a=>
    '<a href="'+influenceUrl(a)+'"'+(a===id?' aria-current="page"':'')+'>'+s(name(a))+'</a>').join('<span aria-hidden="true">→</span>')+'</nav>';
  const trail=chain.flatMap(author=>guideIds.filter(wid=>works.get(wid).authorId===author));
  const incoming=branch(edges.filter(e=>e.later===id));
  const outgoing=branch(edges.filter(e=>e.earlier===id));
  const other=branch(all.filter(e=>isParallel(e)&&(e.earlier===id||e.later===id)));
  const options=allAuthors.filter(a=>connected.has(a.id)).map(a=>'<option value="'+a.id+'"'+
    (a.id===id?' selected':'')+'>'+s(a.name)+'</option>').join("");
  return '<section class="wrap genealogy">'+pageHead("Literary genealogy","Author influences",
    "Select a writer to see their direct connections. Follow a name to continue the trail. Labels distinguish acknowledged influences from teaching, criticism and favourite books.")+
    '<div class="tree-tools"><label class="label">Explore a writer <select id="focus-author">'+options+'</select></label>'+
    meta(connected.size+' writers · '+all.length+' documented connections')+'</div>'+
    '<div class="tree-center">'+eyebrow("In focus")+'<h2>'+s(name(id))+'</h2>'+href(person(id),"Books & lists →","text-link")+route+'</div>'+
    (route?orbitOption(trail,"Books along this influence path"):"")+
    (incoming||outgoing?'<div class="branches">'+
      (incoming?'<section><h2>← Earlier voices</h2>'+incoming+'</section>':'')+
      (outgoing?'<section><h2>Later readers →</h2>'+outgoing+'</section>':'')+'</div>':'')+
    (other?'<section class="other-links"><h2>Comparisons &amp; literary contacts</h2>'+meta("These connections leave the question of influence open.")+other+'</section>':'')+
    '<p class="metadata">Select a name to centre the tree on that writer. Source links may discuss endings.</p></section>'+footer();
}
document.addEventListener("change",e=>{
  if(e.target.id==="focus-author")location.hash=influenceUrl(e.target.value);
});
document.addEventListener("click",e=>{
  const b=e.target.closest("[data-filter-list]");
  if(b){Object.assign(shelf,defaultShelf,{collection:b.dataset.filterList});location.hash="#/library";}
});

let customSnapshot=null, listError="";
function useLists(result){
  if(Object.values(result.state).some(item=>item.ids.some(id=>!works.has(id))))throw new Error("Missing personal book. Reload your library.");
  customSnapshot=result;
  for(const [key,list] of Object.entries(data.lists)) if(list.personal) delete data.lists[key];
  for(const w of works.values()) w.lists=w.lists.filter(k=>Object.hasOwn(data.lists,k));
  for(const [uuid,item] of Object.entries(result.state)){
    const key="user-"+uuid;
    data.lists[key]={...item,personal:true};
    for(const id of item.ids) works.get(id).lists.push(key);
  }
}
async function startAtlas(){
  if(localTracker){
    await Promise.allSettled([readSnapshot("tracker"),readSnapshot("club")]);
    try {useLists(await trackerRequest("lists"));}
    catch {listError="Personal lists unavailable. Reload to try again.";}
  }
  if(localTracker)await weeklyBackup.start();
  if(!Object.hasOwn(data.lists,shelf.collection))shelf.collection="";
  render(true);
  coverBacks.start();
}
function listEditor(key=""){
  if (!customSnapshot) return '<div class="wrap">'+meta(listError)+'</div>';
  const old=data.lists[key];
  const lines=old?[...old.ids.map(id=>title(id)+(works.get(id).author?" | "+works.get(id).author:"")),...old.pending].join("\n"):"";
  return '<section class="wrap directory">'+linksBar()+pageHead("Personal collection",old?"Edit list":"Add a list",
    "Paste one title per line. Add | Author to distinguish books with the same title. Unmatched lines stay on the list for later review.")+
    '<form id="edit-list" class="tracker-body" data-key="'+s(key)+'"><label>List name<input name="name" maxlength="80" required value="'+s(old?.name||"")+'"></label>'+
    '<label>Book titles<textarea rows="9" name="titles" required>'+s(lines)+'</textarea></label>'+
    '<div id="matches" role="status"></div><button class="button" type="submit">Save list</button></form></section>'+footer();
}
function matchTitles(form){
  const ids=new Set(),pending=new Set();
  for(const line of form.elements.titles.value.split(/\r?\n/).map(t=>t.trim()).filter(Boolean)){
    const parts=line.replace(/^([-*•]|\d+[.)])\s+/,"").split(/\s*\|\s*/);
    const hits=parts.length>2?[]:data.works.filter(w=>[w.title,w.raw,...w.aliases].some(t=>normal(t)===normal(parts[0]))&&
      (!parts[1] || normal(parts[1])===normal(w.author)));
    if(hits.length===1) ids.add(hits[0].id);
    else pending.add(line);
  }
  return {ids:[...ids],pending:[...pending]};
}
document.addEventListener("input",e=>{
  if(!e.target.closest("#edit-list"))return;
  const {ids,pending}=matchTitles(e.target.form);
  document.getElementById("matches").textContent=ids.length+" matched · "+pending.length+" unmatched"+(pending.length?" — "+pending.join(", "):"");
});
document.addEventListener("submit",async e=>{
  const form=e.target;
  if(form.id!=="edit-list") return;
  e.preventDefault();
  const output=form.querySelector("#matches"),name=form.elements.name.value.trim(),key=form.dataset.key;
  const id=key?key.slice(5):newId(), parsed=matchTitles(form);
  if(!name||!parsed.ids.length&&!parsed.pending.length){output.textContent="Enter a list name and at least one title.";return;}
  if(Object.entries(data.lists).some(([k,l])=>k!==key&&normal(l.name)===normal(name))){
    output.textContent="That list name is already used.";return;
  }
  const button=form.querySelector("button");
  button.disabled=true;
  try{
    const result=await trackerRequest("lists",{method:"PUT",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({revision:customSnapshot.revision,state:{...customSnapshot.state,[id]:{name,...parsed}}})});
    useLists(result);
    if(form.isConnected) location.hash=listsUrl("user-"+id);
  } catch(err){output.textContent=err.message+" Check your entries or reload to see the latest lists.";}
  finally{button.disabled=false;}
});
