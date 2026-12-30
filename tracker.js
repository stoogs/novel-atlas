"use strict";

const readingStatus = {
  unread: "Unread", future: "Want to read", reading: "Reading",
  finished: "Finished", paused: "Paused", stopped: "Stopped",
};
const trackerTabs = {reading:"Current reading", finished:"Completed", future:"Future reading", shelf:"My shelf", shopping:"Shopping list", all:"All records", year:"Year path", memory:"Literary memory"};
const readingSnapshots = new class extends Map {
  set(scope,result){
    if(scope==="tracker"){
      checkDocument(scope,result.state);
      personalBooks.install(result.state);
    }
    return super.set(scope,result);
  }
}();
const readingLoads = new Map();
const trackerScope = body => body.dataset.trackerScope || "tracker";
let readingSaving = false;

const newId = () => crypto.randomUUID().replaceAll("-", "");
const localDate = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const emptyBook = () => ({status:"unread", reads:{}, journal:{}});
const recordedFinish = record => Object.values(record.reads).some(read => read.completed || read.finish);
const trackerNotice = () => '<p class="tracker-notice" role="status"></p>';
const unavailableTracker = () =>
  '<p>Open <strong>Launch Novel Atlas.command</strong> to use your project reading database.</p>';

function bookAnchor(id) {
  const art = data.covers[id];
  const thumbnail = art ? '<img data-jacket="'+s(id)+'" src="'+s(art.asset)+'" alt="">' :
    '<span aria-hidden="true" style="background:'+colour(id)+'">✧</span>';
  return '<div class="book-anchor">'+thumbnail+'<span class="book-anchor-title">'+s(title(id))+'</span>'+
    '<button type="button" data-log-jump>Reading log</button></div>';
}

const holdingLabels = {"":"Set ownership", owned:"Owned", unowned:"Not owned", buy:"To buy"};
const progressLabel = status => status === "future" ? "To read" : readingStatus[status || "unread"];

function markText(id){
  const state=readingSnapshots.get("tracker")?.state, record=state?.books[id];
  const status=record?.status || (state?.future[id] ? "future" : "");
  const holding=state?.holdings?.[id]?.status;
  const last=Object.values(record?.reads||{}).at(-1);
  const tags=[];
  if(status==="finished" || (record && recordedFinish(record))) tags.push(["finished","Read"]);
  if(status && status!=="finished" && status!=="unread") tags.push([status,progressLabel(status)]);
  if(!tags.length && works.has(id)) tags.push(["unread","Unread"]);
  if(holding) tags.push([holding,holdingLabels[holding]]);
  if(last?.rating) tags.push(["rated","★ "+last.rating.toFixed(1)]);
  const club=readingSnapshots.get("club")?.state.books;
  if(club) for(const entry of clubEntries(id)){
    const st=club[entry.id]?.status;
    if(st && st!=="unread") tags.push(["wc","WC "+entry.year.slice(-2)+" · "+progressLabel(st)]);
  }
  return tags.map(([key,label])=>'<span class="mark-'+key+'">'+s(label)+'</span>').join("");
}
function coverMark(id){
  return localTracker ? '<span class="cover-mark" data-mark="'+s(id)+'">'+markText(id)+'</span>' : "";
}
function refreshMarks(){
  for(const node of document.querySelectorAll("[data-mark]")) node.innerHTML=markText(node.dataset.mark);
}

// Quick saves use the personal queue and the same revision check as the tracker,
// even when the explorer is embedded in the independent WC reading list.
function quickFuture(id){
  if(!localTracker)return "";
  const snapshot=readingSnapshots.get("tracker");
  if(!snapshot)return '<span class="small">Tracker unavailable</span>';
  const status=snapshot.state.books[id]?.status||"unread";
  if(status==="future")return '<span class="future-added" role="status">✓ In Future reading</span>';
  if(status!=="unread")return "";
  return '<div class="quick-future tracker-body" data-quick-id="'+s(id)+'"><form data-reading-action="queue">'+
    '<input type="hidden" name="work" value="'+s(id)+'">'+
    '<button type="submit" class="save-future" aria-label="Add '+s(title(id))+' to Future reading">＋ Future reading</button></form>'+
    trackerNotice()+'</div>';
}
function showQuickSave(id,state){
  readingShelf.update(state);
  for(const item of document.querySelectorAll(".quick-future")){
    if(item.dataset.quickId===id)item.outerHTML=quickFuture(id);
  }
  // Update the visible list separately so the current trail and any unsaved
  // manual-entry form remain exactly where the reader left them.
  for(const tab of ["future","all"]){
    const list=document.querySelector('[data-tracker-tab="'+tab+'"] .tracker-list');
    if(!list)continue;
    const temp=document.createElement("div");
    temp.innerHTML=trackerRows(state,tab);
    list.replaceWith(temp.querySelector(".tracker-list"));
  }
}

function bookBadges(id) {
  return localTracker ? '<div class="tracker-body book-badges" data-badges="'+s(id)+'"></div>' : "";
}

function clubEntries(id) {
  return Object.entries(data.club).flatMap(([year,items]) =>
    items.filter(item=>item.guide===id).map(item=>({year,id:item.id})));
}

function holdingForm(id, value = "") {
  const manual = !works.has(id);
  const options = Object.entries(holdingLabels).filter(([key])=>!manual || key!=="unowned").map(([key,label])=>
    '<option value="'+key+'"'+(key===value ? " selected" : "")+'>'+(!key && value ? "Clear mark" : label)+'</option>').join("");
  const destination = value==="owned" ? "shelf" : value==="buy" ? "shopping" : "";
  const action = destination ? href("#/tracker/"+destination, trackerTabs[destination]+" ↗","holding-link") :
    '<button type="submit" value="buy" class="buy-shortcut">+ Shopping list</button>';
  return '<form data-reading-action="hold" data-item="'+s(id)+'" class="holding-form">'+
    '<select name="holding" aria-label="Ownership" class="holding-'+value+'">'+options+'</select>'+action+'</form>';
}

function fillBadges(body,state) {
  const id = body.dataset.badges;
  const status = state.books[id]?.status || "unread";
  const personal = body.closest(".club-log")
    ? href(book(id),"Personal · "+progressLabel(status),"read-tag "+status)
    : '<button type="button" class="read-tag '+status+'" data-log-jump title="Open personal reading log">'+progressLabel(status)+'</button>';
  const clubBooks = readingSnapshots.get("club")?.state.books;
  const club = !clubBooks ? "" : clubEntries(id).map(entry =>
    href("#/club/"+entry.year+"/"+entry.id,"WC "+entry.year.slice(-2)+" · "+progressLabel(clubBooks[entry.id]?.status),"read-tag wc")).join("");
  body.innerHTML = personal+club+holdingForm(id,state.holdings?.[id]?.status)+ownedEdition.button(id)+
    '<span class="tracker-notice" aria-live="polite"></span>';
}

function bookLog(id) {
  return '<details id="book-log" class="attachment tracker-book" data-work="'+s(id)+'">'+
    '<summary>Reading log &amp; journal</summary><div class="tracker-body">'+unavailableTracker()+'</div></details>';
}

function trackerPage(tab) {
  const detail=["reading","finished","future"];
  const nav=["shelf","year","memory","shopping","all",...(detail.includes(tab)||tab==="all"?detail:[])];
  return '<section class="wrap tracker-page"><header class="tracker-heading"><h1>Reading tracker</h1>'+
    '<nav class="tracker-tabs" aria-label="Reading lists">'+nav.map(id=>
      '<a href="#/tracker/'+id+'"'+(tab===id?' aria-current="page"':'')+'>'+trackerTabs[id]+'</a>').join("")+
    '</nav></header><div class="tracker-body" data-tracker-tab="'+tab+'">'+unavailableTracker()+'</div>'+footer()+'</section>';
}

function backupFooter(){
  return '<section class="backup-footer" aria-label="Reading backup">'+readingArchive.controls()+
    (browserStorage ? '<p class="local-note">Saved in this browser profile on this device. Use separate profiles on a shared computer. Export a backup before clearing site data or switching devices.</p>' : '')+ '</section>';
}

function syncBookAnchor() {
  const anchor = document.querySelector(".book-anchor");
  if (!anchor || splitReader.matches) return;
  const titleLine = document.getElementById("book-title");
  const header = document.getElementById("top");
  anchor.classList.toggle("pinned", titleLine.getBoundingClientRect().bottom <= header.offsetHeight);
}

function syncTrackerPage() {
  syncBookAnchor();
  const dashboard = document.querySelector("[data-tracker-tab], [data-club-year], .club-log [data-tracker-scope=club]");
  const badges = document.querySelector("[data-badges]");
  if (badges) loadTracker(badges);
  const panel = document.querySelector("#book-log");
  if (dashboard) loadTracker(dashboard);
  if (panel) {
    panel.addEventListener("toggle", () => {
      if (panel.open) loadTracker(panel.querySelector(".tracker-body"));
    });
    if (panel.open) loadTracker(panel.querySelector(".tracker-body"));
  }
}

async function readSnapshot(scope) {
  if (!readingLoads.has(scope)) {
    readingLoads.set(scope,trackerRequest(scope).finally(() => readingLoads.delete(scope)));
  }
  const result = await readingLoads.get(scope);
  if (result.revision >= (readingSnapshots.get(scope)?.revision ?? -1)) readingSnapshots.set(scope,result);
}

async function loadTracker(body) {
  if (!localTracker) return;
  if (body.dataset.loaded) return;
  if (!body.dataset.clubYear && !body.dataset.badges) body.textContent = "Opening your reading records…";
  body.setAttribute("aria-busy", "true");
  const scope = trackerScope(body);
  try {
    const withClub = ["year","memory"].includes(body.dataset.trackerTab) || body.dataset.badges && clubEntries(body.dataset.badges).length;
    const club = withClub ? readSnapshot("club").catch(()=>readingSnapshots.delete("club")) : null;
    await readSnapshot(scope);
    if (club) await club;
    if (body.isConnected) {
      fillTracker(body);
      if(location.hash==="#/tracker/all/backup")body.querySelector(".backup-footer")?.scrollIntoView({block:"start"});
      refreshMarks();
      if (body.closest("#book-log")) refreshBadges();
    }
  } catch {
    if (body.dataset.clubYear) {
      body.querySelector(".club-count").textContent = "Reading records unavailable";
      return;
    }
    body.innerHTML = '<p>Your reading database is unavailable.</p><button type="button" class="button outline" data-tracker-retry>Try again</button>';
  } finally {
    body.removeAttribute("aria-busy");
  }
}

function refreshBadges() {
  const badges = document.querySelector("[data-badges][data-loaded]");
  if (badges) fillTracker(badges);
}

// Suggest today only on a new completion. Leave explicit edits and old records alone.
document.addEventListener("input",event=>{
  if (event.target.matches('input[name="finish"]')) delete event.target.dataset.suggested;
});
document.addEventListener("change",event=>{
  const field = event.target;
  if (field.matches('.holding-form select')) field.form.requestSubmit();
  if (!field.matches('[data-reading-action="read"] select[name="status"]')) return;
  const finish = field.form.elements.finish;
  if (field.value==="finished" && !finish.value) {
    finish.dataset.suggested = finish.value = localDate();
  } else if (field.value!=="finished" && finish.dataset.suggested) {
    if (finish.value === finish.dataset.suggested) finish.value = "";
    delete finish.dataset.suggested;
  }
});

function statusOptions(selected) {
  return Object.entries(readingStatus).map(([value,label]) =>
    '<option value="'+value+'"'+(selected === value ? ' selected' : '')+'>'+label+'</option>').join("");
}

function readingFields(record = {}) {
  return '<div class="tracker-fields">'+
    '<label>Start date<input type="date" name="start" value="'+s(record.start)+'"></label>'+
    '<label>Finish date<input type="date" name="finish" value="'+s(record.finish)+'"></label>'+
    '<label>Rating<select name="rating"><option value="">Unrated</option>'+
    Array.from({length:41},(_,i)=>(10+i)/10).map(number => '<option value="'+number+'"'+(record.rating === number ? ' selected' : '')+
        '>'+number.toFixed(1)+' / 5</option>').join("")+'</select></label></div>';
}

function confirmRemove(label) {
  return '<button type="submit" name="remove" formnovalidate class="button subtle">'+s(label)+'</button>';
}

function readingForm(entryId, value, primary, state) {
  return '<form data-reading-action="read" data-item="'+s(entryId)+'">'+
    (primary ? '<label>Read status<select name="status">'+statusOptions(state)+'</select></label>' : '')+
    readingFields(value)+'<details class="progress-edit"'+(value?.progress?' open':'')+'><summary>Page &amp; reading goal</summary>'+
    '<div class="tracker-fields">'+planFields(value?.progress)+'</div></details>'+'<div class="tracker-actions"><button class="button" type="submit">'+
    (entryId || primary ? "Save reading record" : "Add reading record")+'</button>'+
    (entryId ? confirmRemove("Remove this reading record") : '')+'</div></form>';
}

function journalForm(entryId, entry) {
  return '<form data-reading-action="journal" data-item="'+s(entryId)+'"><label>Entry date'+
    '<input type="date" name="date" required value="'+s(entry?.date ?? localDate())+'"></label>'+
    '<label>Journal note<textarea name="text" maxlength="24000" rows="5" required>'+s(entry?.text)+'</textarea></label>'+
    '<div class="tracker-actions"><button class="button" type="submit">'+
    (entryId ? "Save journal edit" : "Add journal entry")+'</button>'+
    (entryId ? confirmRemove("Delete entry") : '')+'</div></form>';
}

function bookTracker(record) {
  const readings = Object.entries(record.reads).reverse();
  const [latestId, latest] = readings[0] || [];
  const previous = readings.slice(1).map(([id, value], index) =>
    '<details class="tracker-card"><summary>Earlier reading '+(index+1)+
    (value.finish ? ' · '+s(value.finish) : '')+'</summary>'+readingForm(id,value,false)+'</details>').join("");
  const entries = Object.entries(record.journal).reverse().sort((a,b) => b[1].date.localeCompare(a[1].date));
  const journal = entries.map(([id,entry]) =>
    '<article class="tracker-card"><time datetime="'+s(entry.date)+'">'+s(entry.date)+'</time>'+
    '<p class="journal-entry">'+s(entry.text)+'</p><details><summary>Edit entry</summary>'+
    journalForm(id,entry)+'</details></article>').join("");
  return trackerNotice()+'<section aria-label="Reading record"><h3>Reading record</h3>'+
    readingForm(latestId,latest,true,record.status)+
    (readings.length ? '<details class="tracker-card"><summary>Add another reading</summary>'+readingForm("",{},false)+'</details>' : '')+
    previous+'</section><section aria-label="Book journal"><h3>Book journal</h3>'+journal+
    '<details class="tracker-card"'+(entries.length ? '' : ' open')+'><summary>New journal entry</summary>'+
    journalForm("",null)+'</details></section>';
}

function catalogueRows(state, tab) {
  return Object.entries(state.books).filter(([,record]) => {
    if (tab === "all") return true;
    if (tab === "reading") return ["reading","paused"].includes(record.status);
    if (tab === "finished") return record.status === "finished" || recordedFinish(record);
    return record.status === "future";
  }).map(([id,record]) => ({id, title:title(id), author:works.get(id).author, record}));
}

function readingOrder(item) {
  const profile = data.readings[item.id];
  const length = readingLength(item.id);
  return profile && length && !length.assumed ? [profile.difficulty, profile.effort, length.maxHours, -(profile.depth||0)] : [Infinity];
}

function compareFuture(a,b) {
  const left = readingOrder(a), right = readingOrder(b);
  for (let i=0; i<left.length && i<right.length; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return a.title.localeCompare(b.title, "en");
}

// Until the reader arranges their queue, the editorial ranking stays live.
function futureSort(state){
  if(!state.futureOrder)return compareFuture;
  const rank=new Map(state.futureOrder.map((id,i)=>[id,i]));
  return (a,b)=>((rank.get(a.id)??rank.size)-(rank.get(b.id)??rank.size))||compareFuture(a,b);
}
function reconcileQueue(state){
  if(!state.futureOrder)return;
  const pending=new Set(Object.keys(state.books).filter(id=>state.books[id].status==="future"));
  const retained=state.futureOrder.filter(id=>pending.delete(id));
  state.futureOrder=retained.concat([...pending]);
  if(!state.futureOrder.length)delete state.futureOrder;
}

function trackerRows(state, tab) {
  const entries = catalogueRows(state,tab);
  if (tab === "future") entries.push(...Object.entries(state.future).map(([id,item]) => ({...item,id})));
  const future = tab === "future";
  entries.sort(future ? futureSort(state) : (a,b) => a.title.localeCompare(b.title, "en"));
  const empty = {reading:"Your current reading will appear here.", finished:"Your completed books will appear here.",
    future:"Add books you want to read.", all:"Your reading records and book journals will appear here."};
  const guidance = future && state.futureOrder
    ? '<h3>Your reading order</h3>'+href("#/tracker/shelf","Rearrange on My shelf ↗","text-link")
    : future && entries.some(item => data.readings[item.id])
    ? '<h3>Suggested reading order</h3>'+meta("Starts with easier books, then compares effort and the slower reading estimate. Greater depth breaks ties.")
    : "";
  return entries.length ? guidance+orbitOption(entries.map(x=>x.id),trackerTabs[tab])+'<ol class="tracker-list">'+entries.map((item,index) => {
    const last = Object.values(item.record?.reads || {}).at(-1);
    const tags = [pageCount(item.id),item.record ? readingStatus[item.record.status] : "Added by you",
      !future && holdingLabels[state.holdings?.[item.id]?.status],
      last?.start ? "Started "+last.start : "", last?.finish ? "Finished "+last.finish : "",
      last?.rating ? last.rating.toFixed(1)+" / 5" : ""].filter(Boolean);
    const name = item.record ? href(book(item.id),item.title) : s(item.title);
    const profile = data.readings[item.id], length = readingLength(item.id);
    const basis = !future ? "" : profile && length && !length.assumed
      ? meta([scoreLabel("difficulty",profile.difficulty),scoreLabel("effort",profile.effort),
              durationText(length),scoreLabel("depth",profile.depth)].filter(Boolean).join(" · "))
      : meta("Reading estimate open");
    const number = future && (state.futureOrder || profile && length && !length.assumed) ? '<span class="future-rank">'+(index+1)+'.</span> ' : '';
    const jacket = data.covers[item.id];
    const thumbnail = jacket ? '<a href="'+book(item.id)+'" tabindex="-1" aria-hidden="true"><img data-jacket="'+s(item.id)+'" class="record-art" src="'+jacket.asset+'" alt=""></a>' : '';
    return '<li>'+thumbnail+'<div class="record-copy"><h3>'+number+name+'</h3><div class="metadata">'+(item.record ? byline(works.get(item.id)) : s(item.author))+
      ' · '+s(tags.join(" · "))+'</div>'+basis+(item.record ? tagsFor(works.get(item.id)) : "")+'</div>'+
      (future ? holdingForm(item.id,state.holdings?.[item.id]?.status) : '')+
      (tab === "future" ? '<form data-reading-action="remove-future" data-item="'+s(item.id)+'">'+
        '<button class="button outline" type="submit" aria-label="Remove '+s(item.title)+' from future reading">Remove</button></form>' : '')+
      '</li>';
  }).join("")+'</ol>' : '<p class="tracker-empty">'+empty[tab]+'</p>';
}

function shelfRows(state, tab) {
  if(tab==="shelf")return readingShelf.view(state);
  const shopping = tab==="shopping";
  const holdings = Object.entries(state.holdings || {}).filter(([,entry]) =>
    entry.status === (shopping ? "buy" : "owned"));
  const ordered = holdings.map(([id,entry]) => ({id,work:works.get(id) || entry}))
    .sort((a,b)=>a.work.title.localeCompare(b.work.title,"en"));
  const cards = ordered.map(({id,work})=>{
      const known = works.has(id);
      const art = known ? '<a href="'+book(id)+'" tabindex="-1" aria-hidden="true">'+folio(id)+'</a>' :
        '<div class="manual-spine" data-jacket="'+s(id)+'" aria-hidden="true">'+s(work.title.slice(0,80))+'</div>';
      const status = known ? progressLabel(state.books[id]?.status) : state.future[id] ? "To read" : "Added by you";
      return '<li>'+coverMark(id)+'<div class="shelf-art">'+art+'</div><div class="shelf-caption">'+
        '<div class="shelf-state">'+status+'</div><h3>'+(known ? href(book(id),work.title) : s(work.title))+'</h3>'+
        '<div class="metadata">'+(known ? byline(work) : s(work.author))+'</div></div>'+
        '<form data-reading-action="hold" data-item="'+s(id)+'">'+
        (shopping ? '<button class="button" value="owned" type="submit">Mark owned</button>' : '')+
        '<button class="holding-link" type="submit" value="" aria-label="Remove '+s(work.title)+' from '+trackerTabs[tab]+'">Remove</button></form></li>';
    }).join("");
  const count = holdings.length;
  return '<div class="shelf-head"><h2>'+trackerTabs[tab]+' <span>'+count+'</span></h2>'+
    '<button class="button outline" type="button" data-add-title>+ Add book</button></div>'+
    orbitOption(ordered.map(x=>x.id),trackerTabs[tab])+(cards ? '<ul class="personal-shelf">'+cards+'</ul>' :
      '<p class="tracker-empty">'+(shopping ? 'Choose <strong>To buy</strong> on a book page or add a title below.' :
      'Choose <strong>Owned</strong> on a book page or add a title below.')+'</p>');
}

function futureForms(tab) {
  const future = tab === "future";
  const action = future ? "queue" : "add-holding";
  const label = future ? "Add to future reading" : tab==="shopping" ? "Add to shopping list" : "Add to my shelf";
  const choices = [...works.values()].sort((a,b) => a.title.localeCompare(b.title, "en")).map(work =>
    '<option value="'+s(work.id)+'">'+s(work.title+(work.author ? " · "+work.author : ""))+'</option>').join("");
  return '<div class="future-forms" id="add-title"><form data-reading-action="'+action+'"><h3>From your library</h3>'+
    '<label>Catalogue book<select name="work" required><option value="">Choose a book</option>'+choices+
    '</select></label><button class="button" type="submit">'+label+'</button></form>'+
    '<form class="edition-form" data-reading-action="'+(future ? "manual" : action)+'"><h3>Add another title</h3>'+
    personalBooks.fields()+
    '<button class="button" type="submit">Add title</button></form></div>';
}

function fillTracker(body) {
  body.dataset.loaded = "true";
  const work = body.closest("[data-work]")?.dataset.work;
  const state = readingSnapshots.get(trackerScope(body)).state;
  if (body.classList.contains("desk-row")) {
    body.innerHTML=deskCard(journalBooks().find(b=>b.scope===trackerScope(body)&&b.id===work));
    return;
  }
  if (body.dataset.badges) {
    fillBadges(body,state);
    return;
  }
  if (body.dataset.clubYear) {
    updateClub(body, state.books);
    return;
  }
  if (work) {
    body.innerHTML = bookTracker(state.books[work] || emptyBook());
    if(trackerScope(body)==="tracker")ownedEdition.refreshBook(work);
  } else {
    const tab = body.dataset.trackerTab;
    if(tab==="year"){
      body.innerHTML=trackerNotice()+yearPath.view()+backupFooter();
      yearPath.mount(body);
      return;
    }
    if(tab==="memory"){
      body.innerHTML=trackerNotice()+(!readingSnapshots.has("club")?'<p>Club data unavailable. Reload to include both journals.</p>':'')+literaryMemory.view()+backupFooter();
      literaryMemory.mount(body);
      return;
    }
    const personal = tab==="shelf" || tab==="shopping";
    body.innerHTML = trackerNotice()+(personal ? shelfRows(state,tab) : trackerRows(state,tab))+
      (personal || tab==="future" ? futureForms(tab) : '')+backupFooter();
    restoreOrbits(body);
  }
}

function mergeBackup(state, backup, known = works) {
  if (backup?.schema !== 1 || !backup.books || Array.isArray(backup.books) ||
      !backup.future || Array.isArray(backup.future) ||
      typeof backup.books !== "object" || typeof backup.future !== "object") {
    throw new Error("Choose a Novel Atlas reading backup.");
  }
  for (const [id, imported] of Object.entries(backup.books)) {
    if (!known.has(id)) throw new Error("This backup contains an unknown catalogue book.");
    if (!imported || !imported.reads || !imported.journal ||
        typeof imported.reads !== "object" || typeof imported.journal !== "object" ||
        !(imported.status in readingStatus)) throw new Error("A reading record in this backup is incomplete.");
    const current = state.books[id];
    state.books[id] = current ? {status:current.status,
      reads:{...imported.reads,...current.reads},journal:{...imported.journal,...current.journal}} : imported;
  }
  state.future = {...backup.future,...state.future};
  if (Object.hasOwn(backup,"holdings")) {
    if (!backup.holdings || typeof backup.holdings!=="object" || Array.isArray(backup.holdings))
      throw new Error("The shelf in this backup is incomplete.");
    state.holdings = {...backup.holdings,...state.holdings};
  }
}

async function applyReadingAction(state, form, submitter) {
  const action = form.dataset.readingAction;
  const fields = new FormData(form);
  const work = form.closest("[data-work]")?.dataset.work;
  const id = form.dataset.item;
  const remove = submitter?.name === "remove";
  const record = work && action!=="hold" ? (state.books[work] ??= emptyBook()) : null;
  switch (action) {
    case "add-holding": {
      const key = fields.has("work") ? fields.get("work") : personalBooks.save(state,form,fields);
      const status = form.closest("[data-tracker-tab]").dataset.trackerTab==="shopping" ? "buy" : "owned";
      if (state.holdings?.[key]?.status==="owned" && status==="buy")
        throw new Error("You already own this book. It’s on My shelf.");
      if(state.holdings?.[key]?.status!==status)(state.holdings ??= {})[key] = {status};
      break;
    }
    case "hold": {
      const status = submitter?.value ?? fields.get("holding");
      state.holdings ??= {};
      if (!status) delete state.holdings[id];
      else {
        state.holdings[id] = {...(state.holdings[id] || state.future[id]),status};
        if(status!=="owned")delete state.holdings[id].pages;
      }
      break;
    }
    case "read": {
      if (remove) {
        delete record.reads[id];
        break;
      }
      const start = fields.get("start"), finish = fields.get("finish");
      if (start && finish && start > finish) throw new Error("The finish date must fall on or after the start date.");
      const rating = fields.get("rating") ? Number(fields.get("rating")) : null;
      if (fields.has("status")) record.status = fields.get("status");
      const completed = fields.has("status")
        ? record.status === "finished" || (record.status !== "unread" && !!record.reads[id]?.completed)
        : !!record.reads[id]?.completed;
      const plan=readPlan(fields,work,start);
      if (id || start || finish || rating || completed || plan.progress || !fields.has("status")) {
        record.reads[id || newId()] = {start,finish,rating,completed,...plan};
      }
      break;
    }
    case "desk": {
      const start=fields.get("start"),text=fields.get("text").trim();
      const plan=readPlan(fields,work,start);
      if(start||id||plan.progress)record.reads[id||newId()]={start,finish:"",rating:record.reads[id]?.rating??null,completed:false,...plan};
      if(text)record.journal[newId()]={date:localDate(),text};
      if(!start&&!id&&!plan.progress&&!text)throw new Error("Enter a page, date or note first.");
      break;
    }
    case "journal":
      if (remove) delete record.journal[id];
      else record.journal[id || newId()] = {date:fields.get("date"),text:fields.get("text").trim()};
      break;
    case "queue": {
      const chosen = fields.get("work");
      if(form.closest(".quick-future") && (state.books[chosen]?.status||"unread")!=="unread")
        throw new Error("This book already has a reading status. Open its guide to change it.");
      (state.books[chosen] ??= emptyBook()).status = "future";
      break;
    }
    case "edition": personalBooks.save(state,form,fields,id);break;
    case "manual": {
      const key = personalBooks.save(state,form,fields);
      const entry=state.books[key]??=emptyBook();
      if(!["unread","future"].includes(entry.status))throw new Error("Already in your reading log. Use its status control to change it.");
      entry.status="future";
      break;
    }
    case "remove-future":
      if (works.has(id)) state.books[id].status = recordedFinish(state.books[id]) ? "finished" : "unread";
      else delete state.future[id];
      break;

  }
}

document.addEventListener("submit", async event => {
  const form = event.target;
  if (!form.matches("[data-reading-action]")) return;
  event.preventDefault();
  const body = form.closest(".tracker-body");
  const scope = trackerScope(body);
  if (readingSaving || !readingSnapshots.has(scope)) {
    if (form.elements.holding) form.reset();
    body.querySelector(".tracker-notice").textContent = "Please wait for the current save, then try again.";
    return;
  }
  if ((event.submitter?.name === "remove") && !window.confirm("Remove this saved entry?")) return;
  readingSaving = true;
  body.querySelector(".tracker-notice").textContent = "Saving…";
  body.setAttribute("aria-busy","true");
  const submitter = event.submitter;
  if (submitter) submitter.disabled = true;
  try {
    const {revision,state} = structuredClone(readingSnapshots.get(scope));
    const work=body.closest("[data-work]")?.dataset.work;
    const previous=work&&state.books[work]&&deskReading(state.books[work])[1].progress?.total;
    await applyReadingAction(state,form,submitter);
    if(scope==="tracker"&&work&&form.elements.total?.value&&submitter?.name!=="remove"&&
      (form.elements.status||form.dataset.readingAction==="desk"))
      ownedEdition.fromLog(state,work,previous??readingLength(work)?.pages);
    if(scope==="tracker")reconcileQueue(state);
    const saved = await trackerRequest(scope,{
      method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({revision,state}),
    });
    readingSnapshots.set(scope,saved);
    yearPath.refresh();
    refreshMarks();
    const guideId=body.dataset.badges||work;
    if(guideId&&scope==="tracker")ownedEdition.refreshBook(guideId);
    if(form.dataset.readingAction==="edition"){
      const log=document.querySelector("#book-log");
      // Keep any unsaved journal draft and the existing toggle listener.
      if(log&&location.hash===book(form.dataset.item)){
        render();
        document.querySelector("#book-log").replaceWith(log);
        ownedEdition.refreshBook(form.dataset.item);
      }
      return;
    }
    if(body.dataset.quickId){
      showQuickSave(body.dataset.quickId,saved.state);
      return;
    }
    if (!body.dataset.badges) refreshBadges();
    if (body.isConnected) {
      fillTracker(body);
      const notice = body.querySelector(".tracker-notice");
      if (body.dataset.badges) {
        notice.textContent = "Saved";
        body.querySelector("select").focus({preventScroll:true});
        setTimeout(()=>notice.textContent="",1800);
        return;
      }
      notice.textContent = browserStorage ? "Saved in this browser." : "Saved to the project.";
      notice.tabIndex = -1;
      notice.focus({preventScroll:true});
    }
  } catch (error) {
    if (form.elements.holding) form.reset();
    const notice = body.querySelector(".tracker-notice");
    notice.textContent = error.message;
    notice.scrollIntoView({block:"nearest"});
  } finally {
    readingSaving = false;
    body.removeAttribute("aria-busy");
    if (submitter?.isConnected) submitter.disabled = false;
  }
});

document.addEventListener("click", async event => {
  const control = event.target.closest("button");
  if (control?.matches("[data-add-title]")) {
    const target = document.querySelector("#add-title");
    target.scrollIntoView({block:"center"});
    target.querySelector("select").focus({preventScroll:true});
  } else if (control?.matches("[data-log-jump]")) {
    const panel = document.getElementById("book-log");
    panel.open = true;
    panel.scrollIntoView({block:"start"});
    panel.querySelector("summary").focus({preventScroll:true});
  } else if (control?.matches("[data-tracker-retry]")) {
    loadTracker(control.closest(".tracker-body"));

  }
});

window.addEventListener("scroll", syncBookAnchor, {passive:true});
window.addEventListener("resize", syncBookAnchor);

// Array order is the editorial route. Sorting and filtering never change the saved keys.
const clubViews = new Map();
function clubShelf(year, books, mode, remaining) {
  const list = data.club[year].map((item,index) => {
    const record = books[item.id];
    const done = record && (record.status === "finished" || recordedFinish(record));
    return {...ownedEdition.club(item), rank:index+1, done, status:record?.status || "unread"};
  });
  if (mode === "az") list.sort((a,b) => a.title.localeCompare(b.title,"en"));
  if (mode === "hours") list.sort((a,b) => a.maxHours-b.maxHours || a.rank-b.rank);
  const visible = list.filter(item => !remaining || !item.done);
  const cards = visible.map(item =>
    '<li class="club-item"><a href="#/club/'+year+'/'+item.id+'" aria-label="'+s(item.title)+'">'+
    coverMark(item.guide)+'<div class="plinth"><span class="ordinal">'+String(item.rank).padStart(2,"0")+'</span>'+
    folio(item.cover)+'<span class="enter" aria-hidden="true">↗</span></div>'+
    '<div class="club-caption"><div class="club-line"><span class="status-dot '+item.status+'">'+
    readingStatus[item.status]+'</span><span>'+durationText(item)+'</span></div>'+
    '<h3>'+s(item.title)+'</h3></div></a><div class="club-info"><div class="metadata">'+byline(works.get(item.guide))+
    (item.scope?' · '+s(item.scope):'')+' · '+pageLabel(item.guide)+'</div>'+
    '<div class="attributes">'+s(scoreLabel("difficulty",item.difficulty))+' · '+s(scoreLabel("depth",item.depth))+'</div>'+
    '<p class="club-note">'+s(item.note)+'</p><div class="club-guide">'+href(book(item.guide),"Reading guide →","text-link")+
    href("#/club/"+year+"/"+item.id,"Journal","text-link")+'</div>'+tagsFor(works.get(item.guide))+'</div></li>').join("");
  return orbitOption(visible.map(item=>item.guide),"WC "+year,year)+
    '<ol class="club-grid">'+(cards || '<li class="tracker-empty">You’ve finished this collection.</li>')+'</ol>';
}

function updateClub(body, books) {
  const year = body.dataset.clubYear;
  const list = data.club[year];
  const done = list.filter(({id}) => books[id] && (books[id].status === "finished" || recordedFinish(books[id]))).length;
  body.querySelector(".club-count").textContent = done+" of "+list.length+" readings completed";
  body.querySelector("progress").value = done;
  const mode = body.querySelector("[data-club-sort][aria-pressed=true]").dataset.clubSort;
  const remaining = body.querySelector("#remaining").checked;
  clubViews.set(year,{mode,remaining});
  body.querySelector(".club-results").innerHTML = clubShelf(year,books,mode,remaining);
  restoreOrbits(body);
}

document.addEventListener("click",event => {
  const button = event.target.closest("[data-club-sort]");
  if (!button) return;
  const body = button.closest("[data-club-year]");
  for (const tab of body.querySelectorAll("[data-club-sort]")) tab.setAttribute("aria-pressed",String(tab===button));
  updateClub(body,readingSnapshots.get("club")?.state.books || {});
});
document.addEventListener("change",event => {
  if (event.target.id === "remaining") updateClub(event.target.closest("[data-club-year]"),readingSnapshots.get("club")?.state.books || {});
});

function clubPage(year, identifier) {
  const list = data.club[year];
  const choices = '<nav class="years" aria-label="Book club years">'+Object.keys(data.club).sort().map(value =>
    '<a href="#/club/'+value+'"'+(year === value ? ' aria-current="page"' : '')+'>'+value+'</a>').join("")+'</nav>';
  if (!identifier) {
    const {mode,remaining}=clubViews.get(year) || {mode:"route",remaining:false};
    const progress = list.length ? '<div class="club-progress"><progress aria-label="Reading progress" value="0" max="'+list.length+'"></progress>'+
      '<span class="club-count">'+(localTracker ? 'Loading progress…' : list.length+' books · Open the local app to track progress')+'</span></div>' : "";
    return '<section class="club-page"'+(list.length ? ' data-tracker-scope="club" data-club-year="'+year+'"' : '')+'>'+
      '<header class="club-hero dark">'+sculpture()+'<div class="wrap"><div class="club-edition">'+eyebrow("Solo reading")+choices+
      '</div><h1>WC Book <em>Club</em></h1>'+progress+'</div></header>'+
      '<div class="wrap">'+(list.length ?
      '<div class="club-tools"><div role="group" aria-label="Reading order">'+
      [["route","Suggested reading order"],["az","Title A–Z"],["hours","Shortest first"]].map(([id,label])=>
        '<button type="button" data-club-sort="'+id+'" aria-pressed="'+(id===mode)+'">'+label+'</button>').join("")+
      '</div><label><input type="checkbox" id="remaining"'+(remaining?" checked":"")+'> Hide finished</label></div>'+
      '<p class="route-intro">The numbers trace a path from accessible prose to more demanding forms. Short, layered books break up the longer reads.</p>'+
      '<div class="club-results">'+clubShelf(year,readingSnapshots.get("club")?.state.books || {},mode,remaining)+'</div>' :
      '<p class="tracker-empty">Your '+year+' collection is ready for its first book.</p>')+'</div>'+footer()+'</section>';
  }
  const index = list.findIndex(item => item.id === identifier);
  if (index<0) return missing();
  const item = ownedEdition.club(list[index]);
  const guideLink = item.guide ? href(book(item.guide),
    "Read the full guide →", "button") : "";
  const facts = '<div class="solo-facts">'+meta([item.scope,ownedEdition.caption(item)].filter(Boolean).join(' · '))+
    meta(scoreLabel('difficulty',item.difficulty)+' · '+scoreLabel('depth',item.depth))+
    href(item.url || "#/sources/"+item.source,"Reference edition","text-link")+'</div>';
  const adjacent = [list[index-1],list[index+1]].map((other,i) => other ?
    href("#/club/"+year+"/"+other.id,(i ? "Next → " : "← Previous · ")+other.title,"text-link") : "").join("");
  return '<section class="wrap club-log" data-work="'+s(identifier)+'"><div class="club-back">'+
    href("#/club/"+year,"← WC Book Club "+year,"text-link")+'</div><div class="log-layout"><aside>'+coverMark(item.guide)+folio(item.cover)+facts+
    '</aside><div class="log-copy">'+pageHead('Suggested reading order · '+(index+1)+' / '+list.length,item.title)+
    '<div class="log-author">'+byline(works.get(item.guide))+'</div>'+tagsFor(works.get(item.guide))+
    bookBadges(item.guide)+'<p class="log-note">'+s(item.note)+'</p>'+guideLink+
    '<div class="tracker-body" data-tracker-scope="club">'+unavailableTracker()+'</div>'+
    '<nav class="adjacent" aria-label="Suggested reading order">'+adjacent+'</nav></div></div>'+footer()+'</section>';
}

/* Private lengths are resolved at read time. Never modify catalogue references. */
const ownedEdition=(()=>{
  const snapshot=()=>readingSnapshots.get("tracker");
  const holding=id=>snapshot()?.state.holdings?.[id];
  function resize(base,pages){
    return {...base,pages,roundedPages:Math.max(50,Math.round(pages/50)*50),
      minHours:Math.ceil(pages/base.maxPace),maxHours:Math.ceil(pages/base.minPace),
      assumed:false,mine:true,edition:"My edition"};
  }
  function length(id){
    const base=data.readingLengths[id],copy=holding(id);
    return base&&copy?.status==="owned"&&copy.pages?resize(base,copy.pages):base;
  }
  function club(item){
    const custom=item&&!item.scope&&length(item.guide);
    return custom?.mine?{...item,...custom}:item;
  }
  const caption=l=>(l.mine?"My copy · ":"")+estimatedPages(l)+" · "+durationText(l);
  function button(id,compact=false){
    const l=length(id);
    if(!l||holding(id)?.status!=="owned")return "";
    const text=compact?pageCount(id):"My edition";
    return '<button type="button" class="copy-edit" data-edit-copy="'+s(id)+'" aria-haspopup="dialog" aria-label="Edit pages for '+s(title(id))+'">'+
      '<svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 14l1-4L12 1l3 3-9 9zM10 3l3 3"/></svg>'+s(text)+'</button>';
  }
  function progress(state,id){
    const record=state.books[id];
    if(!["reading","paused"].includes(record?.status))return;
    return deskReading(record)[1].progress;
  }
  function adjustProgress(state,id,total,page=progress(state,id)?.page){
    const p=progress(state,id);
    if(!p)return;
    if(!Number.isInteger(page)||page<0||page>total)
      throw new Error("Your bookmark is outside this edition. Enter a page between 0 and "+total+".");
    Object.assign(p,{total,page});
  }
  function storePages(state,id,total){
    if(state.personal?.[id])state.personal[id].pages=total;
    else if(total===data.readingLengths[id].pages)delete state.holdings[id].pages;
    else state.holdings[id].pages=total;
  }
  // An explicitly changed total on an active personal reading also edits this copy.
  function fromLog(state,id,oldTotal){
    const p=progress(state,id);
    if(p&&state.holdings?.[id]?.status==="owned"&&data.readingLengths[id]&&p.total!==oldTotal)
      storePages(state,id,p.total);
  }
  function refreshBook(id){
    const l=length(id);
    if(!l||main.querySelector("[data-badges]")?.dataset.badges!==id)return;
    for(const node of main.querySelectorAll(".book .reading-estimate .metadata"))node.textContent=caption(l);
    const facts=main.querySelector(".club-log .solo-facts .metadata");
    if(facts){
      const item=club(Object.values(data.club).flat().find(x=>x.id===facts.closest("[data-work]").dataset.work));
      if(item)facts.textContent=[item.scope,caption(item)].filter(Boolean).join(" · ");
    }
    const summary=main.querySelector(".edition-summary");
    if(summary){
      summary.querySelector("strong").textContent=pageCount(id)+" · "+durationText(l)+" to read";
      const field=summary.querySelector('[name="pages"]');
      if(field&&field.value===field.defaultValue)field.defaultValue=l.assumed?"":l.pages;
    }
    // Update only the saved bookmark fields. Keep unsaved notes and dates intact.
    const record=snapshot()?.state.books[id],p=progress(snapshot().state,id);
    for(const form of main.querySelectorAll('#book-log [data-reading-action="read"]')){
      const f=form.elements;
      f.total.placeholder=l.pages+" pages";
      if(p&&form.dataset.item===deskReading(record)[0]){
        for(const name of ["page","total"]){
          const field=f[name];
          if(field.value===field.defaultValue)field.value=field.defaultValue=p[name];
        }
      }
    }
  }
  function updateViews(id,state){
    refreshBook(id);
    refreshBadges();
    readingShelf.updateCopy(id,state);
    yearPath.refresh();
    main.querySelector(".year-room")?.dispatchEvent(new Event("editionchange"));
    for(const el of main.querySelectorAll(".cosmos")){
      if(el.dataset.centre!==id)continue;
      const spans=el.querySelectorAll(".focus-copy .orbit-meta span");
      if(spans.length>=2){spans[0].textContent=pageCount(id);spans[1].textContent=durationText(length(id));}
    }
    main.querySelector('[data-edit-copy="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
  }
  let dialog;
  function open(id,trigger){
    const before=snapshot(),base=data.readingLengths[id],l=length(id);
    if(!l||holding(id)?.status!=="owned"||dialog?.open)return;
    const personal=before.state.personal?.[id],p=progress(before.state,id);
    const panel=dialog=document.createElement("dialog");
    panel.className="copy-editor";
    panel.setAttribute("aria-labelledby","copy-title");
    const start=p?.total??(l.assumed?"":l.pages);
    const plans=Object.keys(before.state.plans||{}).filter(y=>before.state.plans[y].ids.includes(id));
    panel.innerHTML='<form><header><img src="'+s(data.covers[id].asset)+'" alt=""><div><small>My edition</small><h2 id="copy-title">'+s(title(id))+'</h2>'+
      '<p>'+s(works.get(id).author)+'</p></div></header>'+
      '<div class="copy-fields"><label>Pages in my copy<input name="pages" type="number" step="1" inputmode="numeric" min="1" max="999999" required value="'+start+'"></label>'+
      (p?'<label>Current page<input name="page" type="number" step="1" inputmode="numeric" min="0" required value="'+p.page+'"></label>':"")+'</div>'+
      (personal?"":'<button type="button" data-reset-copy>Use reference edition · '+base.pages.toLocaleString()+' pages</button>')+
      '<output aria-live="polite"></output><p class="copy-message" role="alert"></p>'+
      '<footer><button type="button" data-cancel-copy>Cancel</button><button type="submit" class="button">Save edition</button></footer></form>';
    const form=panel.querySelector("form"),f=form.elements,out=form.querySelector("output");
    const message=form.querySelector(".copy-message"),submit=form.querySelector("[type=submit]");
    function preview(){
      const total=f.pages.valueAsNumber,page=p?f.page.valueAsNumber:0;
      message.textContent="";
      out.replaceChildren();
      if(!f.pages.validity.valid)return;
      if(p&&(!f.page.validity.valid||page>total)){
        message.textContent="Enter a current page between 0 and "+total+" to keep your place.";
        return;
      }
      const next=resize(base,total),pct=Math.floor(100*page/total);
      const delta=next.maxHours-l.maxHours;
      const left=total-page,remaining=Math.ceil(next.maxHours*left/total);
      out.innerHTML='<div><strong>'+durationText(next)+'</strong><span>Full book'+(delta?' · '+Math.abs(delta)+' h '+(delta<0?"less":"more")+' at the slower pace':"")+'</span></div>'+
        (p?'<progress value="'+page+'" max="'+total+'" aria-label="Preview progress"></progress><div><b>'+pct+'% read</b><span>'+left.toLocaleString()+' pages left'+(left?' · ~'+remaining+' h':'')+'</span></div>':"")+
        (plans.length?'<p>Updates your reading path for '+s(plans.join(", "))+'.</p>':"");
    }
    form.oninput=preview;
    form.querySelector("[data-reset-copy]")?.addEventListener("click",()=>{f.pages.value=base.pages;preview();});
    form.querySelector("[data-cancel-copy]").onclick=()=>panel.close();
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled)return;
      try{
        if(snapshot().revision!==before.revision)throw new Error("Your shelf changed. Reopen this edition to see the latest count.");
        const state=structuredClone(before.state),total=f.pages.valueAsNumber;
        adjustProgress(state,id,total,p?f.page.valueAsNumber:undefined);
        storePages(state,id,total);
        submit.disabled=true;
        form.querySelector("[data-cancel-copy]").disabled=true;
        await yearPath.commit(state,before.revision);
        panel.close();
        if(trigger.isConnected){
          updateViews(id,snapshot().state);
          shelfActions.notify("Edition saved · "+pageCount(id)+" · "+durationText(length(id)));
        }
      }catch(error){message.textContent=error.message;}
      finally{submit.disabled=false;form.querySelector("[data-cancel-copy]").disabled=false;}
    };
    panel.oncancel=e=>{if(submit.disabled)e.preventDefault();};
    panel.onclose=()=>panel.remove();
    document.body.append(panel);
    preview();
    panel.showModal();
    f.pages.focus();f.pages.select();
  }
  document.addEventListener("click",e=>{
    const button=e.target.closest("[data-edit-copy]");
    if(button)open(button.dataset.editCopy,button);
  });
  window.addEventListener("hashchange",()=>dialog?.close());
  return {length,club,button,caption,adjustProgress,fromLog,refreshBook};
})();

/* The reading shelf is a view. A change of reading status never changes ownership. */
const readingShelf=(()=>{
  const labels={reading:"Currently reading",finished:"Completed",future:"To read",stopped:"Set aside",unread:"Unread"};
  const glyph={
    reading:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    finished:'M4 12l5 5L20 6',
    future:'M5 3h14M5 21h14M7 3v3q0 3 5 6-5 3-5 6v3m10-18v3q0 3-5 6 5 3 5 6v3M9 17.5h6M10 7.5h4',
    stopped:'M8 5v14M16 5v14',
    unread:'M6 3h12v18l-6-4-6 4Z'
  };
  const icon=k=>'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="'+(k==="finished"?2.8:1.7)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+glyph[k]+'"/></svg>';
  const ornament='<span class="shelf-rule" aria-hidden="true"><svg viewBox="0 0 58 18" width="58" height="18" fill="none" stroke="currentColor"><path d="M0 9h19m20 0h19M29 1q1 7 8 8-7 1-8 8-1-7-8-8 7-1 8-8Z"/><path fill="currentColor" d="M29 7l2 2-2 2-2-2Z"/><circle cx="12" cy="9" r="1.3"/><circle cx="46" cy="9" r="1.3"/></svg></span>';
  function groups(state){
    const rows=Object.fromEntries(Object.keys(labels).map(k=>[k,[]]));
    for(const id of new Set([...Object.keys(state.books),...Object.keys(state.holdings||{})])){
      const record=state.books[id]||emptyBook(),status=record.status;
      const owned=state.holdings?.[id]?.status==="owned";
      const group=status==="reading"||status==="paused"?"reading":status==="future"?"future":
        status==="stopped"?"stopped":status==="finished"?"finished":"unread";
      if(group==="unread"&&!owned)continue;
      const finish=Object.values(record.reads).reduce((date,v)=>v.finish>date?v.finish:date,"");
      rows[group].push({id,record,status,owned,finish,title:title(id)});
    }
    for(const [key,items] of Object.entries(rows)){
      items.sort(key==="future"?futureSort(state):(a,b)=>{
        if(key==="finished"&&a.finish!==b.finish)return b.finish.localeCompare(a.finish);
        if(key==="reading"&&a.status!==b.status)return a.status==="reading"?-1:1;
        return a.title.localeCompare(b.title,"en");
      });
    }
    return Object.entries(rows).filter(([,items])=>items.length);
  }
  function page(item){
    const {record,status,id}=item;
    const [,read]=deskReading(record);
    const p=read.progress;
    const length=readingLength(id);
    const total=p?.total??(length?.assumed?"":length?.pages||"");
    const meter='<div class="leaf-progress">'+(p?'<progress aria-label="Pages read" value="'+p.page+'" max="'+p.total+'"></progress>':
      '<small>'+(read.start?"Started "+s(read.start):length?durationText(length)+" to read":"Start a reading log")+(total?" · "+pageCount(id):"")+'</small>')+
      '<button class="edit-page" type="button" aria-expanded="false" aria-label="Update page for '+s(item.title)+'">'+
      (p?'p. '+p.page.toLocaleString()+' of '+p.total.toLocaleString():'Set page')+' <span aria-hidden="true">✎</span></button></div>'+
      '<form class="leaf-editor" hidden data-item="'+s(id)+'"><div>'+
      '<label>Page<input type="number" inputmode="numeric" name="page" min="0" max="999999" required value="'+(p?.page??0)+'"></label>'+
      '<label>Of<input type="number" inputmode="numeric" name="total" min="1" max="999999" required value="'+total+'"></label></div>'+
      '<button type="submit">Save</button><button type="button" data-cancel-page>Cancel</button><small role="alert"></small></form>';
    return '<div class="shelf-caption right-leaf"><span class="leaf-label">'+(status==="paused"?"Paused":"Reading")+'</span>'+
      '<h3>'+href(book(id),item.title)+'</h3><div class="metadata">'+byline(works.get(id))+'</div>'+meter+
      ownedEdition.button(id)+href(book(id),"Open book ↗","leaf-open")+'</div>';
  }
  // This is a local display choice, independent of the reading record.
  const layoutKey="novel-atlas:shelf-view:"+location.pathname;
  let layout="covers";
  try{if(localStorage.getItem(layoutKey)==="spines")layout="spines";}catch{}
  function switcher(){
    const choices={covers:"M3 3h7v8H3z M14 3h7v8h-7z M3 14h7v7H3z M14 14h7v7h-7z",
      spines:"M2 3h5v18H2z M9 6h4v15H9z M14 4l4-1 4 17-4 1z"};
    return '<div class="shelf-mode" role="group" aria-label="Shelf view">'+Object.entries(choices).map(([name,path])=>
      '<button type="button" data-layout="'+name+'" aria-pressed="'+(layout===name)+'"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="'+path+'"/></svg>'+
      (name==="covers"?"Covers":"Spines")+'</button>').join("")+'</div>';
  }
  const cloth=["#264f85","#993c54","#266058","#694586","#a6472c","#3c497f","#196677","#672744","#495e3d","#464066","#874226","#284766"];
  function binding(key,item,index){
    const {id,title}=item,author=works.get(id).author,length=readingLength(id);
    const pages=length?.pages||0;
    // Keep colours and trim sizes stable when reordering or editing an edition.
    let seed=0;
    for(const c of id)seed=(Math.imul(seed,31)+c.codePointAt(0))>>>0;
    const n=pages||300;
    // Compress only the tails of the scale for thin pamphlets and boxed sets.
    const width=n<250?34+n*.024:Math.min(110,n*.16);
    const height=244+seed%5*9;
    const info=[title,author,pageCount(id),length&&durationText(length)].filter(Boolean).join(" · ");
    const stamp=key==="future"?String(index+1).padStart(2,"0"):icon(key);
    const style="--binding:"+cloth[(seed>>>8)%cloth.length]+";--thickness:"+width+"px;--trim:"+height+"px";
    return '<button type="button" class="backstrip" style="'+style+'" data-blurb="'+s(info)+'" aria-label="'+s("Show cover for "+info)+'" aria-expanded="false">'+
      '<span class="cloth style-'+(seed>>>16)%3+(width<49?' slim':'')+'" aria-hidden="true">'+
      '<span class="foil">'+stamp+'</span><span class="lettering"><b>'+s(title)+'</b><small>'+s(author.split(" ").at(-1))+'</small></span>'+
      '<span class="imprint">'+(pages?(length.assumed?"~":"")+pages.toLocaleString():"✧")+'</span></span></button>';
  }
  function card(key,item,index){
    const {id,owned,finish}=item;
    const open=key==="reading";
    const symbol=key==="finished"||key==="future"?
      '<span class="shelf-symbol" role="img" aria-label="'+(key==="finished"?"Completed":"Awaiting reading")+'">'+icon(key)+'</span>':"";
    const art='<div class="shelf-art"><a href="'+book(id)+'" tabindex="-1" aria-hidden="true">'+folio(id)+'</a>'+symbol+'</div>';
    const details='<div class="shelf-caption"><h3>'+href(book(id),item.title)+'</h3><div class="metadata">'+byline(works.get(id))+'</div>'+(ownedEdition.button(id,true)||pageLabel(id))+'</div>';
    const remove=owned?'<form data-reading-action="hold" data-item="'+s(id)+'"><button type="submit" class="holding-link" value="" aria-label="Remove '+s(item.title)+' from owned books" title="Remove ownership">×</button></form>':"";
    return '<li data-shelf-book="'+s(id)+'">'+binding(key,item,index)+(open?'<div class="open-volume">'+art+page(item)+'</div>':art+details)+
      '<div class="shelf-foot"><button type="button" class="shelf-grip" aria-label="Move '+s(item.title)+'" title="Drag or choose where to move this book">'+
      '<svg width="11" height="14" viewBox="0 0 11 14" fill="currentColor" aria-hidden="true">'+[2,7,12].map(y=>'<circle cx="3" cy="'+y+'" r="1.4"/><circle cx="8" cy="'+y+'" r="1.4"/>').join("")+'</svg><span>'+
      (key==="future"?String(index+1)+" · ":"")+'Move</span></button>'+coverMark(id)+(key==="finished"&&finish?'<time datetime="'+s(finish)+'">'+s(finish)+'</time>':"")+
      remove+'</div></li>';
  }
  function shelves(rows,state){
    const sections=rows.map(([key,items])=>{
      const route=key==="finished"?"finished":key==="reading"?"reading":key==="future"?"future":null;
      const heading=route?href("#/tracker/"+route,labels[key]):labels[key];
      return '<section class="shelf-group" data-shelf-group="'+key+'" aria-labelledby="shelf-'+key+'">'+
        '<div class="shelf-divider"><h2 tabindex="-1" id="shelf-'+key+'">'+heading+' <span>'+items.length+'</span></h2>'+ornament+
        (key==="future"?(state.futureOrder?'<button type="button" class="reset-order">Use suggested order</button>':href("#/tracker/future","Suggested order ↗","text-link")):"")+'</div>'+
        '<ul class="shelf-run">'+items.map((item,i)=>card(key,item,i)).join("")+'</ul></section>';
    }).join("");
    return '<div class="personal-shelf unified-shelf" data-view="'+layout+'">'+
      (sections?'<p class="shelf-instructions">Select a spine to see its cover and controls. Width follows page count. Drag to move.</p>':"")+(sections||'<p class="tracker-empty">Your shelf is empty. Add a book below or mark one as reading, finished or to read.</p>')+'</div>';
  }
  function bar(rows){
    return '<div class="shelf-jumps">'+rows.map(([key,items])=>
      '<button type="button" data-shelf-jump="'+key+'" title="'+labels[key]+'">'+icon(key)+'<span>'+labels[key]+'</span> <b>'+items.length+'</b></button>').join("")+'</div>';
  }
  function view(state){
    const rows=groups(state);
    return '<div class="shelf-toolbar"><div class="shelf-tools">'+bar(rows)+switcher()+'<button class="button" type="button" data-add-title>+ Add book</button></div>'+
      orbitOption(rows.flatMap(([,items])=>items.map(x=>x.id)),"My shelf")+'</div>'+yearPath.dock()+shelves(rows,state)+
      '<div class="add-caption"><h2>Add a book</h2>'+href("#/tracker/future","Future reading","text-link")+'</div>';
  }
  function update(state){
    const shelf=document.querySelector(".unified-shelf");
    if(!shelf)return;
    const rows=groups(state);
    shelf.outerHTML=shelves(rows,state);
    document.querySelector(".shelf-jumps").outerHTML=bar(rows);
  }
  document.addEventListener("click",event=>{
    const mode=event.target.closest(".shelf-mode button");
    if(mode){
      layout=mode.dataset.layout;
      try{localStorage.setItem(layoutKey,layout);}catch{}
      const shelf=main.querySelector(".unified-shelf");
      shelf.dataset.view=layout;
      for(const button of mode.parentNode.children)button.setAttribute("aria-pressed",String(button===mode));
      // Leave in-progress page edits visible when changing modes.
      for(const spine of shelf.querySelectorAll(".backstrip")){
        turn(spine,!!spine.parentNode.querySelector(".leaf-editor:not([hidden])"));
      }
      return;
    }
    const spine=event.target.closest(".backstrip");
    if(spine){
      turn(spine,spine.getAttribute("aria-expanded")!=="true");
      spine.scrollIntoView({block:"nearest"});
      positionLabel(event);
      return;
    }
    const key=event.target.closest("[data-shelf-jump]")?.dataset.shelfJump;
    if(!key)return;
    const heading=document.getElementById("shelf-"+key);
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  });
  function turn(spine,out){
    spine.setAttribute("aria-expanded",String(out));
    spine.setAttribute("aria-label",(out?"Show spine for ":"Show cover for ")+spine.dataset.blurb);
    spine.parentNode.classList.toggle("face-out",out);
  }
  // Keep the full label in the viewport, including the last book on a row.
  function positionLabel(event){
    const spine=event.target.closest?.(".backstrip");
    if(!spine||spine.parentNode.classList.contains("face-out"))return;
    const jacket=spine.parentNode.querySelector(".shelf-art img");
    if(jacket&&!spine.style.getPropertyValue("--jacket-edge"))
      spine.style.setProperty("--jacket-edge","url("+JSON.stringify(jacket.src)+")");
    const rect=spine.getBoundingClientRect(),run=spine.closest(".shelf-run").getBoundingClientRect();
    const width=Math.min(320,run.width-8);
    const left=Math.max(run.left+4,Math.min(rect.left+(rect.width-width)/2,run.right-4-width));
    spine.style.setProperty("--note-width",width+"px");
    spine.style.setProperty("--note-left",(left-rect.left)+"px");
  }
  document.addEventListener("pointerover",positionLabel);
  document.addEventListener("focusin",positionLabel);
  function updateCopy(id,state){
    const row=main.querySelector('[data-shelf-book="'+CSS.escape(id)+'"]');
    if(!row)return;
    const key=row.closest("[data-shelf-group]").dataset.shelfGroup;
    const items=groups(state).find(([name])=>name===key)?.[1];
    const index=items?.findIndex(x=>x.id===id);
    if(!(index>=0))return;
    const wasOpen=row.classList.contains("face-out");
    if(key==="future"&&!state.futureOrder){
      row.parentElement.innerHTML=items.map((item,i)=>card(key,item,i)).join("");
    }else row.outerHTML=card(key,items[index],index);
    if(wasOpen&&layout==="spines")main.querySelector('[data-shelf-book="'+CSS.escape(id)+'"] .backstrip').focus({preventScroll:true});
  }
  return {view,update,updateCopy,labels,icon,faceOut:node=>turn(node.querySelector(".backstrip"),true)};
})();

/* Shelf gestures, progress and keyboard moves all commit through the same revision check. */
const shelfActions=(()=>{
  const {labels,icon}=readingShelf;
  const snapshot=()=>readingSnapshots.get("tracker");
  const bookNode=id=>document.querySelector('[data-shelf-book="'+CSS.escape(id)+'"]');
  const getQueue=state=>catalogueRows(state,"future").sort(futureSort(state)).map(item=>item.id);
  let timer,toast,dialog,drag,frame;
  function notify(message,undo){
    clearTimeout(timer);
    toast?.remove();
    toast=document.createElement("div");
    toast.className="shelf-toast";
    toast.setAttribute("role","status");
    toast.textContent=message;
    if(undo){
      const button=document.createElement("button");
      button.type="button";
      button.textContent="Undo";
      button.addEventListener("click",undo);
      toast.append(button);
    }
    document.body.append(toast);
    timer=setTimeout(()=>toast.remove(),undo?8000:5000);
  }
  async function commit(id,change,message,undoable=true,revision=snapshot()?.revision){
    if(readingSaving)return notify("A save is in progress. Try again in a moment.");
    const before=snapshot(),shelf=document.querySelector(".unified-shelf");
    if(!shelf||before?.revision!==revision)return notify("Your shelf changed. Check the latest order and try again.");
    readingSaving=true;
    shelf.setAttribute("aria-busy","true");
    try{
      const state=change(structuredClone(before.state));
      if(!state)return;
      reconcileQueue(state);
      checkDocument("tracker",state);
      const saved=await trackerRequest("tracker",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({revision,state})});
      readingSnapshots.set("tracker",saved);
      if(!shelf.isConnected)return;
      // Preserve unfinished edits on other books and the add-book form.
      const drafts=Array.from(shelf.querySelectorAll(".leaf-editor:not([hidden])")).filter(f=>f.dataset.item!==id);
      readingShelf.update(saved.state);
      for(const form of drafts){
        const node=bookNode(form.dataset.item);
        if(node){
          readingShelf.faceOut(node);
          node.querySelector(".leaf-editor").replaceWith(form);
          node.querySelector(".edit-page").setAttribute("aria-expanded","true");
        }
      }
      const node=bookNode(id);
      if(!undoable&&node?.querySelector(".edit-page"))readingShelf.faceOut(node);
      const focus=node?.querySelector(undoable?".shelf-grip":".edit-page")||node?.querySelector(".shelf-grip");
      focus?.focus({preventScroll:true});
      if(node && undoable)node.scrollIntoView({block:"nearest"});
      if(!id)document.getElementById("shelf-future")?.focus({preventScroll:true});
      refreshMarks();
      yearPath.refresh();
      notify(message,undoable?()=>commit(id,()=>structuredClone(before.state),"Change undone",false,saved.revision):null);
    }catch(error){
      notify(error.message||"Unable to save. Reload and try again.");
    }finally{
      readingSaving=false;
      shelf.removeAttribute("aria-busy");
    }
  }
  function move(id,to,position,revision){
    const state=snapshot().state;
    if(to==="path"){
      const year=yearPath.destination();
      if(!readingLength(id))return notify("Add an edition length before planning this title.");
      const plan=yearPath.get(year);
      if(plan.ids.includes(id))return notify(title(id)+" is already in your "+year+" path.");
      const added={...plan,ids:[...plan.ids,id]};
      const eta=yearPath.analyse(year,added).prediction;
      commit(id,next=>{
        (next.plans??={})[year]=added;
        return next;
      },year+" · #"+added.ids.length+" · "+title(id)+(eta?" · Finish "+eta:""),true,revision);
      return;
    }
    const old=state.books[id]?.status||"unread";
    if(to===old&&to!=="future")return;
    if(to==="unread"&&state.holdings?.[id]?.status!=="owned"&&
       !confirm("Only owned books stay on the Unread shelf. Mark this book unread and keep it in All records with its history?"))return;
    const queue=getQueue(state).filter(key=>key!==id);
    const index=position??queue.length;
    if(to==="future"&&old==="future"&&getQueue(state).indexOf(id)===index)return;
    const message=title(id)+" · "+labels[to]+(to==="future"?" #"+(index+1):"");
    commit(id,next=>{
      if(old!==to)coverBacks.changeStatus(next,id,to,undefined,to==="finished"?localDate():undefined);
      if(to==="future"&&(position!==undefined||next.futureOrder||queue.length)){
        queue.splice(index,0,id);
        next.futureOrder=queue;
      }
      return next;
    },message,true,revision);
  }
  function choose(node){
    const id=node.dataset.shelfBook,{state,revision}=snapshot();
    const status=state.books[id]?.status||"unread";
    const queue=getQueue(state),current=queue.indexOf(id);
    dialog?.remove();
    const box=dialog=document.createElement("dialog");
    box.className="move-book";
    box.setAttribute("aria-labelledby","shelf-move-title");
    box.innerHTML='<form><small>Move book</small><h2 id="shelf-move-title">'+s(title(id))+'</h2>'+
      '<label>Section<select name="section">'+Object.entries(labels).map(([key,label])=>
        '<option value="'+key+'"'+(key===status?" selected":"")+'>'+label+'</option>').join("")+'<option value="path">Add to '+yearPath.destination()+' path</option></select></label>'+
      '<label>Reading position<input type="number" inputmode="numeric" name="position" min="1" max="'+(queue.length+(current<0?1:0))+'" value="'+(current<0?queue.length+1:current+1)+'" required></label>'+
      '<p></p><div><button type="button">Cancel</button><button type="submit" class="button">Move book</button></div></form>';
    const form=box.querySelector("form"),select=form.elements.section,pos=form.elements.position;
    function preview(){
      const future=select.value==="future";
      pos.disabled=pos.parentElement.hidden=!future;
      const others=queue.filter(x=>x!==id);
      const index=Number(pos.value)-1;
      box.querySelector("p").textContent=select.value==="path"?"Adds this book to the annual path and keeps its shelf status.":future&&pos.validity.valid?
        (others[index]?"Before "+title(others[index]):"Last in your queue"):
        select.value==="finished"?"Uses today’s date for a new finish.":
        select.value==="reading"&&status==="finished"?"Starts a reread and keeps the previous finish.":
        "Your notes and previous readings stay in your log.";
    }
    form.oninput=preview;
    form.querySelector('button[type=button]').onclick=()=>box.close();
    form.onsubmit=e=>{
      e.preventDefault();
      box.close();
      move(id,select.value,pos.disabled?undefined:Number(pos.value)-1,revision);
    };
    box.onclose=()=>box.remove();
    document.body.append(box);
    preview();
    box.showModal();
    if(status==="future"){pos.focus();pos.select();}
  }
  function togglePage(node,open){
    const btn=node.querySelector(".edit-page"),form=node.querySelector(".leaf-editor");
    btn.setAttribute("aria-expanded",String(open));
    form.hidden=!open;
    form.reset();
    form.querySelector("small").textContent="";
    if(open){form.elements.page.focus();form.elements.page.select();}
    else btn.focus();
  }
  document.addEventListener("click",e=>{
    if(e.target.closest(".reset-order")){
      if(confirm("Replace your custom order with the suggested reading order?"))
        commit("",state=>{delete state.futureOrder;return state;},"Suggested order restored");
      return;
    }
    const node=e.target.closest("[data-shelf-book]");
    if(!node)return;
    if(e.target.closest(".shelf-grip"))choose(node);
    if(e.target.closest(".edit-page,[data-cancel-page]"))togglePage(node,!!e.target.closest(".edit-page"));
  });
  document.addEventListener("input",e=>{
    const form=e.target.closest(".leaf-editor");
    if(form)form.querySelector("small").textContent="";
  });
  document.addEventListener("submit",e=>{
    const form=e.target;
    if(!form.matches(".leaf-editor"))return;
    e.preventDefault();
    const id=form.dataset.item,fields=new FormData(form);
    const page=Number(fields.get("page")),total=Number(fields.get("total"));
    if(page>total){
      form.querySelector("small").textContent="Page must be between 0 and "+total+".";
      form.elements.page.focus();
      return;
    }
    commit(id,state=>{
      const record=state.books[id],[key,read]=deskReading(record);
      fields.set("goal",read.progress?.goal||"");
      const item=key?read:{start:localDate(),finish:"",completed:false,rating:null};
      const previous=read.progress?.total??readingLength(id)?.pages;
      Object.assign(item,readPlan(fields,id,item.start));
      record.reads[key||newId()]=item;
      ownedEdition.fromLog(state,id,previous);
      return state;
    },"Page "+page+" of "+total+" saved",false);
  });
  // Pointer capture keeps long drags active across gaps and while the page scrolls.
  function begin(){
    const d=drag;
    d.handle.setPointerCapture(d.pointer);
    d.node.classList.add("shelf-moving");
    d.tray=document.createElement("div");
    d.tray.className=d.annual?"path-drag-hint":"drop-tray";
    d.tray.innerHTML=d.annual?"Drag to a new position":Object.entries(labels).map(([key,label])=>'<div data-drop="'+key+'">'+icon(key)+
      '<span>'+(key==="reading"?"Reading":key==="stopped"?"Set aside":label)+'</span></div>').join("")+
      '<div data-drop="path"><b>＋ '+yearPath.destination()+'</b><span>Year path</span></div>';
    d.ghost=document.createElement("div");
    d.ghost.className="drag-jacket";
    const image=d.node.querySelector(".shelf-art img,.year-art img");
    if(image){
      const cover=new Image();
      cover.src=image.src;
      cover.alt="";
      d.ghost.append(cover);
    }
    const caption=document.createElement("span");
    caption.textContent=title(d.id);
    d.ghost.append(caption);
    document.body.append(d.tray,d.ghost);
    document.body.classList.add("shelf-dragging");
    d.queue=d.annual?Array.from(d.node.parentElement.children,n=>n.dataset.yearId):getQueue(snapshot().state);
    d.ranks=new Map(d.queue.map((key,i)=>[key,i]));
    frame=requestAnimationFrame(track);
  }
  function annualTarget(d,target){
    const row=target?.closest("[data-year-id]");
    const valid=row&&row!==d.node&&row.parentElement===d.node.parentElement;
    let side,index;
    if(valid){
      const rect=row.getBoundingClientRect();
      const rank=d.ranks.get(row.dataset.yearId);
      const ahead=d.ranks.get(d.id)<rank;
      const after=(d.y-rect.top)/rect.height>=(ahead ? .4 : .6);
      side=after?"path-after":"path-before";
      index=rank+Number(after)-Number(ahead);
    }
    if(d.marker!==row||d.side!==side){
      d.marker?.classList.remove("path-before","path-after");
      if(valid)row.classList.add(side);
      d.marker=row;d.side=side;
      d.tray.textContent=valid?"Move to #"+(index+1)+" · "+title(d.id):"Drag to a new position";
    }
    d.position=index;
  }
  function locate(){
    const d=drag;
    const target=document.elementFromPoint(d.x,d.y);
    if(d.annual)return annualTarget(d,target);
    const zone=target?.closest('[data-drop],[data-shelf-jump],[data-shelf-group],.tracker-tabs a[href="#/tracker/year"]');
    const section=zone?.dataset.shelfGroup;
    const to=section||zone?.dataset.drop||zone?.dataset.shelfJump||(zone?"path":null);
    if(d.zone!==zone){
      d.zone?.classList.remove("drop-active");
      zone?.classList.add("drop-active");
      d.zone=zone;
    }
    let marker,side;
    d.to=to;
    d.position=undefined;
    if(section==="future"){
      const row=zone.querySelector(".shelf-run");
      // A drop in a gap belongs to the nearest jacket, even on a wrapped row.
      let best=Infinity;
      for(const node of row.children){
        const r=node.getBoundingClientRect();
        const distance=Math.hypot(Math.max(0,r.left-d.x,d.x-r.right),Math.max(0,r.top-d.y,d.y-r.bottom));
        if(distance<best){
          marker=node;
          best=distance;
          const fraction=(d.x-r.left)/r.width;
          const source=d.ranks.get(d.id);
          // Dropping directly on a cover takes its slot in either direction.
          const ahead=source!==undefined&&source<d.ranks.get(node.dataset.shelfBook);
          side=fraction<(ahead ? .4 : .6)?"insert-before":"insert-after";
        }
      }
      if(marker===d.node){d.to=null;marker=null;}
      else if(marker){
        const rest=d.queue.filter(id=>id!==d.id);
        d.position=rest.indexOf(marker.dataset.shelfBook)+(side==="insert-after"?1:0);
      }
    }
    if(marker!==d.marker||side!==d.side){
      d.marker?.classList.remove("insert-before","insert-after");
      marker?.classList.add(side);
      d.marker=marker;
      d.side=side;
    }
    d.ghost.lastChild.textContent=to==="future"&&d.position!==undefined?"To read · #"+(d.position+1):title(d.id);
  }
  function track(){
    const d=drag;
    if(!d?.node.isConnected){cancel();return;}
    d.ghost.style.transform="translate("+Math.max(0,Math.min(innerWidth-105,d.x-50))+"px,"+(d.y>175?d.y-155:d.y+18)+"px) rotate(-5deg)";
    const edge=d.tray.getBoundingClientRect();
    const top=d.annual?document.getElementById("top").offsetHeight+38:63;
    const delta=d.y<top?-Math.min(20,Math.ceil((top-d.y)/3)):d.y>innerHeight-65?Math.ceil((d.y-innerHeight+65)/3):0;
    if(delta&&!(d.y>=edge.top&&d.y<=edge.bottom&&d.x>=edge.left&&d.x<=edge.right))window.scrollBy({top:delta,behavior:"instant"});
    if(d.lastX!==d.x||d.lastY!==d.y||d.scroll!==scrollY){
      locate();
      d.lastX=d.x;d.lastY=d.y;d.scroll=scrollY;
    }
    frame=requestAnimationFrame(track);
  }
  function cancel(){
    const d=drag;
    drag=null;
    if(!d?.tray)return;
    cancelAnimationFrame(frame);
    d.tray.remove();d.ghost.remove();
    d.node.classList.remove("shelf-moving");
    d.zone?.classList.remove("drop-active");
    d.marker?.classList.remove("insert-before","insert-after","path-before","path-after");
    document.body.classList.remove("shelf-dragging");
    if(d.handle.hasPointerCapture(d.pointer))d.handle.releasePointerCapture(d.pointer);
  }
  document.addEventListener("dragstart",e=>{if(e.target.closest(".unified-shelf .shelf-art,.year-art"))e.preventDefault();});
  document.addEventListener("pointerdown",e=>{
    if(drag||!e.isPrimary||e.button!==0||readingSaving)return;
    if(e.target.closest(".jacket-dots"))return;
    const handle=e.target.closest(".shelf-grip,.path-grip")||(e.pointerType==="mouse"&&e.target.closest(".shelf-art a,.year-art,.backstrip[aria-expanded=false]"));
    if(!handle)return;
    const node=handle.closest("[data-shelf-book],[data-year-id]");
    if(!node)return;
    const annual=node.closest(".year-room");
    drag={node,annual,handle,id:node.dataset.shelfBook||node.dataset.yearId,pointer:e.pointerId,x:e.clientX,y:e.clientY,revision:snapshot().revision};
  });
  document.addEventListener("pointermove",e=>{
    const d=drag;
    if(!d||e.pointerId!==d.pointer)return;
    if(!d.tray){
      if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<6)return;
      if(!d.node.isConnected||!e.buttons){cancel();return;}
      begin();
    }
    d.x=e.clientX;d.y=e.clientY;
  });
  document.addEventListener("pointerup",e=>{
    const d=drag;
    if(!d||e.pointerId!==d.pointer)return;
    if(!d.tray){cancel();return;}
    d.x=e.clientX;d.y=e.clientY;
    locate();cancel();
    // Suppress the synthetic cover navigation after a drop, including a no-op.
    const block=ev=>{
      if(ev.detail&&ev.target.closest("[data-shelf-book],[data-year-id]")===d.node){ev.preventDefault();ev.stopImmediatePropagation();}
    };
    window.addEventListener("click",block,true);
    setTimeout(()=>window.removeEventListener("click",block,true),350);
    if(d.annual&&d.position!==undefined)
      d.annual.dispatchEvent(new CustomEvent("pathmove",{detail:{id:d.id,index:d.position,revision:d.revision}}));
    else if(d.to)move(d.id,d.to,d.position,d.revision);
  });
  document.addEventListener("pointercancel",e=>{if(e.pointerId===drag?.pointer)cancel();});
  document.addEventListener("lostpointercapture",e=>{if(e.pointerId===drag?.pointer)cancel();});
  document.addEventListener("keydown",e=>{
    if(e.key!=="Escape")return;
    if(drag){cancel();return;}
    if(e.target.closest(".leaf-editor"))togglePage(e.target.closest("[data-shelf-book]"),false);
  });
  window.addEventListener("blur",cancel);
  window.addEventListener("hashchange",()=>{cancel();dialog?.close();toast?.remove();});
  return {notify};
})();

/* Private editions and their guide links are projected only in this reader. */
const personalBooks=(()=>{
  const defaults={pages:0,published:0,isbn:"",difficulty:2,cover:""};
  const installed=new Map();
  function upgrade(state){
    // Use original keys so a book held and queued becomes a single record.
    for(const [id,item] of Object.entries({...state.holdings,...state.future})){
      if(!item.title)continue;
      (state.personal??={})[id]={...defaults,title:item.title,author:item.author};
      if(state.holdings?.[id])state.holdings[id]={status:state.holdings[id].status};
      if(state.future[id]){
        state.books[id]??={...emptyBook(),status:"future"};
        delete state.future[id];
      }
    }
    return state;
  }
  function jacket(item){
    const c=document.createElement("canvas"),ctx=c.getContext("2d");
    c.width=360;c.height=540;
    const gradient=ctx.createLinearGradient(0,0,320,500);
    gradient.addColorStop(0,colour(item.title));gradient.addColorStop(1,"#070b26");
    ctx.fillStyle=gradient;ctx.fillRect(0,0,360,540);
    for(let i=0;i<16;i++){
      ctx.strokeStyle="rgba(90,255,225,.55)";ctx.beginPath();
      ctx.ellipse(245,400,165,44,i*.17,0,Math.PI*2);ctx.stroke();
    }
    ctx.fillStyle="#a5ffde";ctx.font="bold 14px sans-serif";
    ctx.fillText("N O V E L   /   A T L A S",26,46);
    ctx.fillStyle="#fff";ctx.font="38px Georgia, serif";
    let line="",y=118;
    for(const word of item.title.split(/\s+/)){
      if(line&&ctx.measureText(line+" "+word).width>306){
        ctx.fillText(line,26,y,306);line="";y+=43;
        if(y>290){line="…";break;}
      }
      line+=(line?" ":"")+word;
    }
    ctx.fillText(line,26,y,306);
    ctx.fillStyle="#a5ffde";ctx.font="20px sans-serif";ctx.fillText(item.author,26,y+40,306);
    return c.toDataURL("image/jpeg",.85);
  }
  function install(state){
    upgrade(state);
    const entries=Object.entries(state.personal||{});
    if(entries.length===installed.size&&entries.every(([id,v])=>installed.get(id)===JSON.stringify(v)))return;
    personalGuides.clear();
    const oldLists=new Map();
    for(const id of installed.keys()){
      oldLists.set(id,works.get(id).lists);
      works.delete(id);delete data.covers[id];delete data.readings[id];delete data.readingLengths[id];
    }
    installed.clear();
    data.works=data.works.filter(w=>!w.personal);
    for(let i=alphabetic.length-1;i>=0;i--)if(alphabetic[i].work.personal)alphabetic.splice(i,1);
    for(const [id,item] of entries){
      const {title,author,published,isbn,difficulty}=item;
      const work={id,title,author,raw:title,kind:"Personal book",personal:true,authorId:null,
        publication:published?{year:published}:null,aliases:isbn?[isbn]:[],genres:[],lenses:[],places:[],regions:[],lists:oldLists.get(id)||[]};
      works.set(id,work);data.works.push(work);installed.set(id,JSON.stringify(item));
      alphabetic.push({work,text:normal([title,author,isbn,work.kind].join(" "))});
      const pages=item.pages||300,[slow,fast]=[[24,30],[18,23],[13,18]][difficulty-1];
      data.readings[id]={difficulty,effort:pages<225?1:pages>475?3:2};
      data.readingLengths[id]={pages,mine:!!item.pages,assumed:!item.pages,roundedPages:Math.max(50,Math.round(pages/50)*50),
        minHours:Math.ceil(pages/fast),maxHours:Math.ceil(pages/slow),minPace:slow,maxPace:fast};
      data.covers[id]={asset:item.cover||jacket(item),credit:item.cover?"Personal edition":"Atlas · Personal edition"};
    }
    personalGuides.install(entries);
    alphabetic.sort((a,b)=>a.work.title.localeCompare(b.work.title,"en",{sensitivity:"base",numeric:true}));
  }
  const key=item=>JSON.stringify([item.title.trim().toLowerCase(),item.author.trim().toLowerCase()]);
  const same=(a,b)=>a.isbn&&b.isbn?a.isbn===b.isbn:key(a)===key(b);
  function fields(item=defaults){
    return '<label>Title<input name="title" maxlength="300" required value="'+s(item.title||"")+'"></label>'+
      '<label>Author<input name="author" maxlength="200" value="'+s(item.author||"")+'"></label>'+
      '<label>ISBN<input name="isbn" maxlength="24" placeholder="10 or 13 digits" value="'+s(item.isbn)+'"></label>'+
      '<div class="lookup-actions"><button type="button" class="button outline" data-lookup>Find book</button>'+
      '<small>Search Open Library by ISBN or by title and author. Only the search and selected cover are requested.</small></div>'+
      '<button type="button" data-apple hidden class="text-link">Try Apple Books UK ↗</button>'+
      '<div class="lookup-status" aria-live="polite"></div><div class="lookup-results"></div>'+
      '<div class="edition-grid">'+
      '<label>First published<input type="number" name="published" min="1" max="9999" value="'+(item.published||"")+'"></label>'+
      '<label>Pages<input type="number" name="pages" min="1" max="999999" placeholder="300 assumed" value="'+(item.pages||"")+'"></label>'+
      '<label>Difficulty<select name="difficulty">'+bands.difficulty.map((name,i)=>'<option value="'+(i+1)+'"'+(item.difficulty===i+1?' selected':'')+'>'+name+'</option>').join("")+'</select></label></div>'+
      '<div class="cover-choice"><img alt="Selected cover" '+(item.cover?'src="'+s(item.cover)+'"':'hidden')+'>'+
      '<label>Cover image <input type="file" name="jacket" accept="image/jpeg,image/png,image/webp"></label>'+
      '<button class="text-link" type="button" data-clear-art '+(item.cover?'':'hidden')+'>Remove cover</button></div>'+
      '<small class="cover-hint" aria-live="polite">Use a JPG, PNG or WebP up to 8 MB, or keep an Atlas jacket.</small>';
  }
  function details(w){
    const item=readingSnapshots.get("tracker").state.personal[w.id],len=readingLength(w.id);
    return '<div class="edition-summary">'+eyebrow("My edition")+'<strong>'+len.pages+(item.pages?' pages':' pages assumed')+
      ' · '+durationText(len)+' to read</strong>'+meta([scoreLabel("difficulty",item.difficulty),item.published||"",item.isbn?"ISBN "+item.isbn:""].filter(Boolean).join(" · "))+
      '<details class="tracker-card"><summary>Edit book &amp; edition</summary><div class="tracker-body">'+trackerNotice()+
      '<form class="edition-form" data-reading-action="edition" data-item="'+w.id+'">'+fields(item)+
      '<button class="button" type="submit">Save edition</button></form></div></details></div>';
  }
  function save(state,form,fields,id){
    const title=fields.get("title").trim(),author=fields.get("author").trim();
    if(!title)throw new Error("Enter a title.");
    const isbn=fields.get("isbn").toUpperCase().replace(/[\s-]/g,"");
    if(isbn&&!validISBN(isbn))throw new Error("Check the ISBN or leave it blank.");
    const item={title,author,isbn,difficulty:+fields.get("difficulty"),pages:+fields.get("pages"),
      published:+fields.get("published"),cover:form.querySelector(".cover-choice img").getAttribute("src")||""};
    const existing=Object.entries(state.personal||{}).find(([other,v])=>other!==id&&same(v,item));
    if(existing){
      if(id)throw new Error("That book is already in your library. Check its ISBN.");
      const prior=existing[1];
      for(const k of ["isbn","pages","published","cover"])prior[k] ||= item[k];
      return existing[0];
    }
    const target=id||newId();
    const prior=state.personal?.[target];
    if(prior?.guideText){
      if((normal(prior.title)!==normal(title)||normal(prior.author)!==normal(author))&&
        !confirm("Keep the existing guide attached to this corrected title and author? Cancel to keep the previous details."))throw new Error("Details unchanged.");
      item.guideText=prior.guideText;
    }
    if(prior&&prior.pages!==item.pages)ownedEdition.adjustProgress(state,target,item.pages||300);
    (state.personal??={})[target]=item;
    return target;
  }
  function validISBN(code){
    if(!/^(?:\d{9}[\dX]|97[89]\d{10})$/.test(code))return false;
    const sum=Array.from(code,(c,i)=>(c==="X"?10:Number(c))*(code.length===10?10-i:i%2?3:1)).reduce((a,b)=>a+b);
    return sum%(code.length===10?11:10)===0;
  }
  let nextRequest=0;
  async function request(url){
    const delay=Math.max(0,nextRequest-Date.now());
    nextRequest=Date.now()+delay+1050;
    if(delay)await new Promise(r=>setTimeout(r,delay));
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
    try{
      const response=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:controller.signal});
      if(!response.ok)throw new Error("Lookup unavailable");
      return await (url.startsWith("https://covers.")?response.blob():response.json());
    }finally{clearTimeout(timer);}
  }
  const clean=x=>typeof x==="string"?x.trim():"";
  const positive=(x,max=999999)=>Number.isInteger(x)&&x>0&&x<=max?x:0;
  const localEditions=[{title:"A Better Life",author:"Lionel Shriver",isbn:"9780008800109",
    short:"0008800103",published:2026,pages:304,exact:true,provider:"Atlas · UK hardback"}];
  async function search(isbn,title,author,apple){
    if(apple){
      const query=new URLSearchParams(isbn?{isbn,country:"gb"}:{term:title+" "+author,country:"gb",media:"ebook",limit:5});
      const result=await request("https://itunes.apple.com/"+(isbn?"lookup":"search")+"?"+query);
      return result.results.filter(x=>x.kind==="ebook").slice(0,5).map(x=>({
        title:clean(x.trackName).slice(0,300),author:clean(x.artistName).slice(0,200),isbn,provider:"Apple Books · digital edition"
      })).filter(x=>x.title);
    }
    const local=localEditions.filter(v=>isbn?[v.isbn,v.short].includes(isbn):
      normal(title)===normal(v.title)&&(!author||normal(v.author).includes(normal(author))));
    if(local.length)return local;
    const params=new URLSearchParams(isbn?{isbn}:author?{title,author}:{title});
    params.set("fields","key,title,author_name,first_publish_year,number_of_pages_median,cover_i");
    params.set("limit","5");
    const result=await request("https://openlibrary.org/search.json?"+params).catch(()=>null);
    const matches=(result?.docs||[]).slice(0,5).map(doc=>({
      title:clean(doc.title).slice(0,300),author:Array.isArray(doc.author_name)?doc.author_name.map(clean).filter(Boolean).join(", ").slice(0,200):"",
      published:positive(doc.first_publish_year,9999),pages:positive(doc.number_of_pages_median),
      cover:positive(doc.cover_i,999999999),isbn
    })).filter(m=>m.title);
    if(isbn){
      // The bulk endpoint signals an absent edition with an empty result instead of an HTML 404.
      const key="ISBN:"+isbn;
      const records=await request("https://openlibrary.org/api/books?bibkeys="+key+"&format=json&jscmd=data").catch(()=>null);
      const edition=records?.[key];
      if(edition&&clean(edition.title)){
        const item=matches[0]||{isbn,author:"",published:0};
        item.title=clean(edition.title).slice(0,300);
        item.author=edition.authors?.map(x=>clean(x.name)).filter(Boolean).join(", ").slice(0,200)||item.author;
        if(positive(edition.number_of_pages)){item.pages=edition.number_of_pages;item.exact=true;}
        item.cover=positive(Number(clean(edition.cover?.medium).match(/\/id\/(\d+)-/)?.[1]),999999999)||item.cover;
        return [item];
      }
      if(records&&!result)return [];
    }
    if(!result)throw new Error("Unavailable");
    return matches;
  }
  function showArt(form,src){
    const img=form.querySelector(".cover-choice img");
    if(src)img.src=src;else img.removeAttribute("src");
    img.hidden=form.querySelector("[data-clear-art]").hidden=!src;
    form.elements.jacket.value="";
  }
  async function thumbnail(blob){
    if(blob.size>8*1024*1024||!["image/jpeg","image/png","image/webp"].includes(blob.type))throw new Error();
    const bitmap=await createImageBitmap(blob);
    try{
      if(bitmap.width<2||bitmap.height<2)throw new Error();
      const c=document.createElement("canvas"),ctx=c.getContext("2d");
      const scale=Math.min(1,300/bitmap.width,440/bitmap.height);
      c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
      ctx.drawImage(bitmap,0,0,c.width,c.height);
      for(const q of [.81,.67,.5,.32]){
        const src=c.toDataURL("image/jpeg",q);
        if(src.length<=48000&&src.startsWith("data:image/jpeg;base64,"))return src;
      }
      throw new Error();
    }finally{bitmap.close();}
  }
  function busy(form,pending){
    form.setAttribute("aria-busy",String(pending));
    for(const control of form.querySelectorAll("input,button,select"))control.disabled=pending;
  }
  async function choose(form,match){
    busy(form,true);
    const fields=form.elements,hint=form.querySelector(".cover-hint");
    form.querySelector(".lookup-results").replaceChildren();
    for(const name of ["title","author","isbn","published","pages"])
      fields[name].value=match[name]||(name==="author"?fields[name].value:"");
    form.querySelector(".lookup-status").textContent="Check the details before saving. "+
      (match.exact?"Pages from this edition.":match.pages?"Pages are an estimate across editions.":"Check the page count of your copy.");
    try{
      if(!match.cover){
        hint.textContent="No matching cover supplied. Keep the current jacket or upload your own.";
        return;
      }
      hint.textContent="Loading cover…";
      const code="id/"+match.cover;
      const blob=await request("https://covers.openlibrary.org/b/"+code+"-M.jpg?default=false");
      showArt(form,await thumbnail(blob));
      hint.textContent="Cover from Open Library · check that it matches your copy.";
    }catch{hint.textContent="No cover available. Keep the current jacket or choose an image.";}
    finally{busy(form,false);}
  }
  document.addEventListener("change",async e=>{
    if(!e.target.matches(".edition-form [name=jacket]"))return;
    const file=e.target.files[0],form=e.target.form,hint=form.querySelector(".cover-hint");
    if(!file)return;
    busy(form,true);
    try{
      showArt(form,await thumbnail(file));
      hint.textContent="Cover ready. Save to keep it with this book.";
    }catch{e.target.value="";hint.textContent="Choose a valid JPG, PNG or WebP under 8 MB. Cover unchanged.";}
    finally{busy(form,false);}
  });
  document.addEventListener("click",async e=>{
    const button=e.target.closest("[data-lookup],[data-apple],[data-clear-art]");
    if(!button)return;
    const form=button.form,fields=form.elements;
    if(button.hasAttribute("data-clear-art")){
      showArt(form,"");form.querySelector(".cover-hint").textContent="An Atlas jacket will be used.";return;
    }
    const status=form.querySelector(".lookup-status"),results=form.querySelector(".lookup-results");
    const isbn=fields.isbn.value.replace(/[\s-]/g,"").toUpperCase(),title=fields.title.value.trim(),author=fields.author.value.trim();
    results.replaceChildren();
    if(isbn&&!validISBN(isbn)){status.textContent="Check the ISBN or clear it to search by title.";return;}
    if(!isbn&&!title){status.textContent="Enter an ISBN or a title to search.";return;}
    const apple=button.hasAttribute("data-apple");
    form.querySelector("[data-apple]").hidden=true;
    status.textContent=apple?"Checking Apple Books…":"Checking Atlas and Open Library…";
    busy(form,true);
    try{
      const matches=await search(isbn,title,author,apple);
      if(!form.isConnected)return;
      if(!matches.length&&!apple)form.querySelector("[data-apple]").hidden=false;
      status.textContent=matches.length?"Choose a match to fill in the details.":isbn?
        "Edition missing. Clear the ISBN to search by title and author, or enter the details manually.":
        "No match. Try a shorter title or enter the details manually.";
      for(const match of matches){
        const option=document.createElement("button");
        option.type="button";
        option.textContent=[match.provider,match.title,match.author,match.published,match.pages?match.pages+" pp"+(match.exact?"":" est."):""].filter(Boolean).join(" · ");
        option.addEventListener("click",()=>choose(form,match));
        results.append(option);
      }
    }catch{
      form.querySelector("[data-apple]").hidden=apple;
      status.textContent=(apple?"Apple Books":"Open Library")+" couldn’t be reached. Try again later or fill in the details yourself.";
    }
    finally{busy(form,false);}
  });
  document.addEventListener("input",e=>{
    if(e.target.matches(".edition-form :is([name=title],[name=author],[name=isbn])")){
      e.target.form.querySelector("[data-apple]").hidden=true;
      e.target.form.querySelector(".lookup-results").replaceChildren();
      e.target.form.querySelector(".lookup-status").textContent="";
    }
  });
  return {install,upgrade,fields,details,save,same};
})();

/* The plain Markdown document is canonical. Interpret it afresh in each reader,
   never mutating the distributed catalogue or treating prose as HTML. */
const personalGuides=(()=>{
  const labels=["Why open it?","The world of the book","Themes in action","How it is written",
    "The author at this moment","Reception and afterlife","Reading notes and edition","Discuss","Connections","Sources"];
  const local=new Set(),people=new Set(),reverse=new Map();
  const originalAuthors=()=>allAuthors.filter(a=>!people.has(a.id));
  const split=row=>row.replace(/^\s*[-*]\s+/,"").split("|").map(x=>x.trim());
  const clean=value=>value.replace(/\*\*/g,"").trim();
  const body=text=>text.split(/\n+/).filter(Boolean).map(t=>"<p>"+s(t)+"</p>").join("");
  function reference(line){
    const fields=split(line), markdown=line.match(/^\s*[-*]?\s*\[([^\]]+)\]\((https:\/\/\S+)\)\s*$/);
    const [label,url]=markdown?markdown.slice(1):fields;
    if(!label||!url||!/^https:\/\/[^\s<>"']+$/i.test(url))return null;
    try{
      const u=new URL(url);
      if(!u.hostname.includes(".")||u.username||u.password)return null;
      return {label,url:u.href};
    }catch{return null;}
  }
  function parse(raw,stock=false){
    const parts={},links=[],debts=[],refs=[],facets={theme:[],style:[]};
    let heading="";
    for(const line of raw.replace(/\r/g,"").split("\n")){
      const found=line.trim().match(/^#{1,4}\s+(.+)/);
      if(found){
        heading=labels.find(x=>normal(x)===normal(clean(found[1])))||"";
        continue;
      }
      if(heading)parts[heading]=(parts[heading]||"")+line+"\n";
    }
    for(const label of labels){
      parts[label]=parts[label]?.trim()||"";
      if(!parts[label])throw new Error("Missing section · "+label);
    }
    if(labels.slice(1,6).some(k=>parts[k].length<180)||!stock&&labels.slice(0,7).map(k=>parts[k]).join(" ").length<3600)
      throw new Error("This draft is too short. Expand the five essays with specific evidence before saving.");
    for(const line of parts.Sources.split("\n")){
      const ref=reference(line);
      if(ref&&!refs.some(r=>r.url===ref.url))refs.push(ref);
    }
    if(refs.length<2)throw new Error("Add at least two distinct references as Source name | https://…");
    for(const line of parts.Connections.split("\n")){
      const [tag,name,author,why]=split(clean(line)),key=normal(tag);
      if(!name)continue;
      if(["themes","theme","style","styles"].includes(key)){
        const kind=key.startsWith("theme")?"theme":"style";
        facets[kind]=[...new Set(name.split(",").map(x=>x.trim()).filter(v=>v&&v.length<=72))].slice(0,8);
      }else if(key==="book"&&author&&why&&links.length<8)links.push({name,author,why});
      else if((key==="earlier"||key==="later")&&author&&why&&debts.length<5){
        const ref=reference(name+" | "+why);
        if(ref&&name.length<=160)debts.push({name,note:author,url:ref.url,earlier:key==="earlier"});
      }
    }
    if(!facets.theme.length||!facets.style.length)throw new Error("Connections needs both Themes | … and Style | … lines.");
    return {parts,links,debts,refs,facets};
  }
  function clear(){
    if(!local.size)return;
    for(const id of local){
      delete data.guides[id];delete data.related[id];delete data.orbitFacets[id];
      const i=guideIds.indexOf(id);if(i>=0)guideIds.splice(i,1);
    }
    for(const [id,edges] of reverse)data.related[id]=edges;
    data.influences=data.influences.filter(e=>!e.personal);
    for(const id of people)authors.delete(id);
    const stable=originalAuthors();
    allAuthors.splice(0,allAuthors.length,...stable);
    local.clear();people.clear();reverse.clear();lensCache.clear();
  }
  function authorFor(name,id){
    if(!name)return null;
    const known=allAuthors.find(a=>[a.name,...a.aliases].some(n=>normal(n)===normal(name)));
    if(known)return known.id;
    const a={name,id:"reader-"+id,aliases:[]};
    authors.set(a.id,a);people.add(a.id);allAuthors.push(a);
    return a.id;
  }
  function install(entries){
    const draft=new Map(),vocab={theme:new Map(),style:new Map()};
    for(const [id,item] of entries){
      if(!item.guideText)continue;
      try{draft.set(id,parse(item.guideText,item.guideText===ready(works.get(id))));}catch{continue;}
    }
    if(!draft.size)return;
    for(const f of Object.values(data.orbitFacets))
      for(const k of Object.keys(vocab))for(const v of f[k])vocab[k].set(normal(v),v);
    for(const [id,g] of draft){
      const w=works.get(id);
      w.authorId=authorFor(w.author,id);
      for(const k of Object.keys(vocab))g.facets[k]=g.facets[k].map(v=>vocab[k].get(normal(v))||v);
      local.add(id);guideIds.push(id);
      data.orbitFacets[id]=g.facets;
      data.guides[id]={...g,links:[],pairings:g.links,tags:g.facets.theme,year:w.publication?.year,form:"Personal book"};
      data.related[id]=[];
    }
    allAuthors.sort((a,b)=>a.name.localeCompare(b.name,"en"));
    for(const id of local){
      const w=works.get(id),g=guide(id);
      for(const pair of g.pairings){
        const match=guideIds.find(k=>k!==id&&normal(title(k))===normal(pair.name)&&normal(works.get(k).author)===normal(pair.author));
        if(match&&!g.links.some(l=>l.id===match))g.links.push({id:match,why:pair.why});
      }
      for(const [i,debt] of g.debts.entries()){
        if(!w.authorId||normal(debt.name)===normal(w.author))continue;
        const other=authorFor(debt.name,id+"-"+i);
        const [earlier,later]=debt.earlier?[other,w.authorId]:[w.authorId,other];
        if(earlier===later||data.influences.some(e=>e.earlier===earlier&&e.later===later&&!isParallel(e)))continue;
        data.influences.push({personal:true,earlier,later,kind:"Personal guide · influence",note:debt.note,
          url:debt.url,label:"Check evidence · "+new URL(debt.url).hostname});
      }
    }
    lensCache.clear();
    for(const id of local){
      const groups=orbitMatches(id);
      const ranked=new Map();
      for(const [kind,weight] of [["guide",16],["author",10],["writers",9],["theme",4],["style",2],["contact",1]]){
        for(const edge of groups[kind]){
          const row=ranked.get(edge[0])||{edge,score:0};
          row.score+=weight;ranked.set(edge[0],row);
        }
      }
      const edges=[...ranked.values()].sort((a,b)=>b.score-a.score).map(x=>x.edge);
      data.related[id]=edges.slice(0,22);
      for(const [other,kind,key] of edges){
        if(local.has(other)||!["guide","writers","author"].includes(kind))continue;
        if(!reverse.has(other))reverse.set(other,data.related[other]);
        data.related[other]=[...data.related[other],[id,kind,key]];
      }
    }
    lensCache.clear();
  }

  function ready(w){
    if((normal(w.title)==="a better life"&&normal(w.author)==="lionel shriver")||
      (!w.author&&["9780008800109","0008800103"].includes(w.aliases[0])))return data.shriverGuide;
    const other=guideIds.find(id=>!works.get(id).personal&&normal(title(id))===normal(w.title)&&normal(works.get(id).author)===normal(w.author));
    if(!other)return "";
    const g=guide(other),facets=data.orbitFacets[other];
    const lines=labels.slice(0,8).map(k=>"## "+k+"\n"+(g.parts[k]||[g.edition,data.readings[other].note].filter(Boolean).join("\n\n")).replace(/\[[a-z0-9 -]+\]/g,""));
    lines.push("## Connections","Themes | "+facets.theme.join(", "),"Style | "+(facets.style.join(", ")||g.form));
    for(const pair of g.links)lines.push(["Book",title(pair.id),works.get(pair.id).author,pair.why].join(" | "));
    lines.push("## Sources");
    for(const key of g.refs){
      const ref=data.sources[key];
      if(ref?.url?.startsWith("https://"))lines.push(ref.title.replaceAll("|","–")+" | "+ref.url);
    }
    return lines.join("\n\n");
  }
  function references(g){
    return '<ul class="guide-sources">'+[...g.refs,...g.debts.map(x=>({label:x.name+" · influence evidence",url:x.url}))].map(ref=>
      '<li><a rel="noopener noreferrer" target="_blank" href="'+s(ref.url)+'">'+s(ref.label)+' ↗</a></li>').join("")+'</ul>';
  }
  function prose(g){
    return '<div class="invite">'+body(g.parts[labels[0]])+'</div><div class="essay">'+labels.slice(1,6).map(k=>
      '<section><h2>'+s(k)+'</h2>'+body(g.parts[k])+'</section>').join("")+'</div>'+
      '<section class="reading-advice"><h2>Reading notes and edition</h2>'+body(g.parts[labels[6]])+
      '<h3>For discussion</h3>'+body(g.parts.Discuss)+'</section>';
  }
  function essay(w){
    const g=guide(w.id);
    if(!g)return "";
    return '<section class="my-essay">'+eyebrow("Personal guide · check sources")+prose(g)+
      '<section class="links"><h3>Where next?</h3>'+g.pairings.map(pair=>{
        const link=g.links.find(x=>x.why===pair.why);
        return '<p>'+(link?href(book(link.id),pair.name,"text-link"):s(pair.name))+' · '+s(pair.author)+'<br>'+s(pair.why)+'</p>';
      }).join("")+href("#/orbit/"+w.id,"Explore constellation →","button outline")+relatedAuthors(w.authorId)+'</section>'+
      '<details class="attachment"><summary>Sources · external pages may contain spoilers</summary>'+references(g)+'</details></section>';
  }
  function controls(w){
    const item=readingSnapshots.get("tracker").state.personal[w.id];
    const enabled=document.body.dataset.guide==="yes";
    return '<details class="guide-studio tracker-card" data-studio="'+w.id+'"><summary>'+
      (item.guideText?"Review or replace guide":"Generate reading guide")+'</summary>'+
      '<p>Five essays, reading notes, a discussion question and a constellation of related books. Keep plot turns out of your first read.</p>'+
      (ready(w)?'<button type="button" class="button" data-guide-task="ready">Preview available Atlas guide</button>':'')+
      (enabled?'<p>Direct research sends this title, author and ISBN to the configured OpenAI service for web research. API charges apply to the host. Journals and ratings stay private.</p>'+
        '<button class="button" data-guide-task="online">Research and draft guide</button>':'')+
      '<p>For a new guide, copy the research brief into ChatGPT with web search. Paste the Markdown reply here to check it before saving. The brief contains only book details and writing instructions.</p>'+
      '<div class="cluster"><button class="button outline" data-guide-task="copy">Copy research brief</button>'+
      '<a class="text-link" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Open ChatGPT ↗</a></div>'+
      '<textarea class="brief-copy" aria-label="Research brief" readonly hidden></textarea>'+
      '<label>Guide in Markdown<textarea class="draft-text" maxlength="48000" rows="7" placeholder="Paste your guide here">'+s(item.guideText||"")+'</textarea></label>'+
      '<div class="cluster"><button class="button outline" data-guide-task="preview">Preview guide</button>'+
      '<label class="text-link">Load .md file<input type="file" accept=".md,.txt,text/plain,text/markdown" data-guide-file></label></div>'+
      '<p class="draft-status" role="status"></p><div class="draft-preview"></div>'+
      '<button class="button" data-guide-task="save" hidden>Save guide &amp; connect</button></details>';
  }
  const previews=new WeakMap();
  function reset(box){
    previews.delete(box);
    box.querySelector(".draft-preview").replaceChildren();
    box.querySelector("[data-guide-task=save]").hidden=true;
    box.querySelector(".draft-status").textContent="";
  }
  function preview(box){
    reset(box);
    const raw=box.querySelector(".draft-text").value.replace(/\r/g,"").trim();
    if(raw.length>48000)throw new Error("Choose a guide under 48,000 characters.");
    const g=parse(raw,raw===ready(works.get(box.dataset.studio)));
    box.querySelector(".draft-preview").innerHTML=eyebrow("Review before saving")+
      '<p>'+s([...g.facets.theme,...g.facets.style].join(" · "))+'</p>'+
      '<details><summary>Read the draft</summary>'+prose(g)+'</details>'+
      body(g.links.map(x=>x.name+" · "+x.why).join("\n"))+
      '<details><summary>Check sources · possible spoilers</summary>'+references(g)+'</details>'+
      (g.debts.length?'<label class="debt-check"><input type="checkbox">I checked the influence evidence. Include these links in my tree.</label>'+
        g.debts.map(x=>'<p>'+s(x.earlier?x.name+" → "+works.get(box.dataset.studio).author:works.get(box.dataset.studio).author+" → "+x.name)+'<br>'+s(x.note)+'</p>').join(""):"")+
      '<small>Unchecked influences are omitted. Shared themes, style and suggested reading still connect the book.</small>';
    previews.set(box,raw);
    box.querySelector("[data-guide-task=save]").hidden=false;
    box.querySelector(".draft-status").textContent="Check the book, references and spoiler level. Save only when satisfied.";
  }
  document.addEventListener("input",e=>{
    if(e.target.matches(".draft-text"))reset(e.target.closest("[data-studio]"));
  });
  document.addEventListener("change",async e=>{
    if(!e.target.matches("[data-guide-file]"))return;
    const box=e.target.closest("[data-studio]"),file=e.target.files[0];
    if(!file)return;
    reset(box);
    try{
      if(file.size>200000)throw new Error("Choose a smaller Markdown guide.");
      box.querySelector(".draft-text").value=await file.text();
      preview(box);
    }catch(err){box.querySelector(".draft-status").textContent=err.message;}
  });
  document.addEventListener("click",async e=>{
    const btn=e.target.closest("[data-guide-task]");
    if(!btn)return;
    const box=btn.closest("[data-studio]"),id=box.dataset.studio,w=works.get(id);
    const current=readingSnapshots.get("tracker"),item=current.state.personal[id];
    const out=box.querySelector(".draft-status"),input=box.querySelector(".draft-text"),action=btn.dataset.guideTask;
    const fields={title:item.title,author:item.author,isbn:item.isbn};
    try{
      if(action==="copy"){
        const prompt=data.guideBrief+"\nBook details\n"+JSON.stringify(fields);
        try{
          await navigator.clipboard.writeText(prompt);
          out.textContent="Brief copied. Paste it into ChatGPT with web search, then bring the guide back here.";
        }catch{
          const copy=box.querySelector(".brief-copy");copy.value=prompt;copy.hidden=false;copy.select();
          out.textContent="Copy the selected brief.";
        }
        return;
      }
      if(action==="save"){
        if(readingSaving||previews.get(box)!==input.value.replace(/\r/g,"").trim())throw new Error("Preview the current draft first.");
        const update=structuredClone(current);
        let raw=previews.get(box);
        if(!box.querySelector(".debt-check input")?.checked)
          raw=raw.split("\n").filter(line=>!["earlier","later"].includes(normal(split(clean(line))[0]))).join("\n");
        update.state.personal[id].guideText=raw;
        readingSaving=true;btn.disabled=true;
        try{
          const saved=await trackerRequest("tracker",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(update)});
          readingSnapshots.set("tracker",saved);
          if(!box.isConnected)return;
          const log=document.querySelector("#book-log");
          render();
          if(log)document.querySelector("#book-log").replaceWith(log);
          document.querySelector(".my-essay")?.scrollIntoView({block:"start"});
        }finally{readingSaving=false;btn.disabled=false;}
        return;
      }
      if(action==="ready")input.value=ready(w);
      if(action==="online"){
        reset(box);
        out.textContent="Checking sources and writing the guide. Keep this page open…";
        const controls=box.querySelectorAll("button,textarea,input");
        controls.forEach(el=>el.disabled=true);
        try{input.value=await researchBook(fields);}
        finally{controls.forEach(el=>el.disabled=false);}
      }
      preview(box);
      box.querySelector(".draft-status").scrollIntoView({block:"center"});
    }catch(err){out.textContent=err.message;}
  });
  return {install,clear,controls,essay,parse,ready};
})();

/* A journal a reader can open without Atlas. Only visible Markdown carries data.
   Guide links disambiguate editions. Personal IDs are never printed. */
const readingArchive=(()=>{
  const bookRoot="https://stoogs.github.io/novel-atlas/#/";
  const sections=["Personal library","Books added by hand","WC Book Club","My lists","Favourite filters"];
  const heading="# Novel Atlas reading journal";
  const ending="*End of reading journal*";
  const account=typeof accountArchive!=="undefined";
  const clubIndex=()=>new Map(Object.entries(data.club).flatMap(([year,list])=>list.map(x=>[x.id,{...x,year}])));
  const text=x=>String(x??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll("\r","&#13;").replaceAll("\n","&#10;").replace(/([\\*_[\]~\x60])/g,"\\$1");
  const plain=x=>x.replace(/\\([\\*_[\]~\x60])/g,"$1").replaceAll("&#10;","\n").replaceAll("&#13;","\r")
    .replaceAll("&lt;","<").replaceAll("&gt;",">").replaceAll("&amp;","&");
  const guideLink=(id,item=works.get(id))=>"["+text(item.title)+"]("+bookRoot+(item.year?"club/"+item.year+"/":"book/")+id+")";
  const field=(label,value)=>"- **"+label+"** "+text(value);
  const yes=flag=>flag?"Yes":"No";
  const valueOf=(labels,value)=>Object.keys(labels).find(key=>labels[key]===value);
  const noteText=line=>line.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll("![","&#33;[").replaceAll("\r","&#13;");
  const notePlain=line=>line.replaceAll("&#13;","\r").replaceAll("&#33;[","![").replaceAll("&lt;","<").replaceAll("&amp;","&");
  const manualKeys=state=>new Set(Object.keys(state.personal||{}));
  const allKeys=state=>new Set([...Object.keys(state.books),...Object.keys(state.holdings||{})].filter(id=>!state.personal?.[id]));
  const empty=()=>({schema:1,books:{},future:{}});
  function format({tracker,club,lists,favourites}){
    personalBooks.upgrade(tracker);
    const personal=[...manualKeys(tracker)];
    const link=(id,w)=>tracker.personal?.[id]?"["+text(tracker.personal[id].title)+"](#personal-book-"+(personal.indexOf(id)+1)+")":guideLink(id,w);
    const clubs=clubIndex();
    const lines=[heading,"","Exported "+localDate()];
    const section=n=>lines.push("","## "+sections[n]);
    const entry=name=>lines.push("","### "+name,"");
    const add=(name,value)=>lines.push(field(name,value));
    function record(item){
      add("Status",readingStatus[item.status]);
      for(const [i,r] of Object.values(item.reads).entries()){
        lines.push("","#### Reading "+(i+1),"");
        if(r.start)add("Started",r.start);
        if(r.finish)add("Finished",r.finish);
        add("Completed",yes(r.completed));
        if(r.progress){
          add("Page",r.progress.page+" of "+r.progress.total);
          if(r.progress.goal)add("Target finish",r.progress.goal);
        }
        if(r.rating!==null)add("Rating",r.rating.toFixed(1)+" / 5");
      }
      for(const note of Object.values(item.journal)){
        lines.push("","#### Journal · "+note.date,"");
        for(const line of note.text.split("\n"))lines.push("> "+noteText(line));
      }
    }
    section(0);
    for(const id of allKeys(tracker)){
      entry(link(id));
      if(works.get(id).author)add("Author",works.get(id).author);
      if(tracker.holdings?.[id])add("Shelf",holdingLabels[tracker.holdings[id].status]);
      if(tracker.holdings?.[id]?.pages)add("My edition pages",tracker.holdings[id].pages);
      if(tracker.books[id])record(tracker.books[id]);
    }
    section(1);
    for(const [index,id] of personal.entries()){
      const hold=tracker.holdings?.[id],item=tracker.personal[id];
      entry("Personal book "+(index+1));
      add("Title",item.title);
      if(item.author)add("Author",item.author);
      if(item.isbn)add("ISBN",item.isbn);
      if(item.published)add("First published",item.published);
      if(item.pages)add("Pages",item.pages);
      add("Difficulty",scoreLabel("difficulty",item.difficulty));
      if(item.cover)lines.push("![Cover]("+item.cover+")");
      if(item.guideText){
        lines.push("","#### Reading guide","");
        for(const line of item.guideText.split("\n"))lines.push("> "+noteText(line));
        lines.push("");
      }
      if(hold)add("Shelf",holdingLabels[hold.status]);
      if(tracker.books[id])record(tracker.books[id]);
    }
    section(2);
    for(const [id,item] of Object.entries(club.books)){
      const w=clubs.get(id);
      entry(link(id,w));
      add("Author",w.author);
      add("Club year",w.year);
      record(item);
    }
    section(3);
    for(const list of Object.values(lists)){
      entry(text(list.name));
      for(const id of list.ids)lines.push("- "+link(id));
      for(const other of list.pending)add("Unmatched title",other);
    }
    section(4);
    for(const item of favourites){
      entry(text(item.name));
      const f=item.settings;
      lines.push("- **Starting book** "+link(item.id));
      add("Shelf filter",shelfScopes[f.scope]);
      add("Hide read books",yes(f.hideRead));
      for(const [key,topic] of [[f.filter,f.topic],...f.extras]){
        add("Connection",orbitKinds[key]);
        if(topic)add("Topic",topic);
      }
    }
    if(Object.keys(tracker.plans||{}).length){
      lines.push("","## Yearly reading paths");
      for(const [year,p] of Object.entries(tracker.plans)){
        entry(year);
        add("Minutes per day",p.minutes);
        add("Days per week",p.days);
        add("Speed vs Atlas",p.speed+"%");
        add("Use recent pace",yes(p.history));
        p.ids.forEach((id,i)=>lines.push((i+1)+". "+link(id)));
      }
    }
    if(tracker.futureOrder?.length){
      lines.push("","## Future reading order","");
      tracker.futureOrder.forEach((id,i)=>lines.push((i+1)+". "+link(id)));
    }
    lines.push("",ending,"");
    return lines.join("\n");
  }

  function parse(source){
    const lines=source.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").split("\n");
    let i=0;
    const require=ok=>{
      if(!ok)throw new Error("Check the Markdown near line "+Math.max(1,i)+". Use a complete Novel Atlas export and keep its headings.");
    };
    const peek=()=>{
      while(i<lines.length&&!lines[i].trim())i++;
      return lines[i]??"";
    };
    const take=()=>{const line=peek();i++;return line;};
    const has=label=>peek().startsWith("- **"+label+"** ");
    function get(label,fallback){
      if(!has(label)&&fallback!==undefined)return fallback;
      require(has(label));
      return plain(take().slice(label.length+7));
    }
    function bool(label){
      const value=get(label);
      require(["Yes","No"].includes(value));
      return value==="Yes";
    }
    function choice(labels,label){
      const key=valueOf(labels,get(label));
      require(key);
      return key;
    }
    const clubs=clubIndex();
    function linked(line,wc=false){
      const local=!wc&&line.match(/^\[.*\]\(#personal-book-(\d+)\)$/);
      if(local){
        const id=[...manualKeys(tracker)][Number(local[1])-1];
        require(id);return id;
      }
      const marker="]("+bookRoot;
      const pos=line.lastIndexOf(marker);
      require(line.startsWith("[")&&pos>0&&line.endsWith(")"));
      const path=line.slice(pos+marker.length,-1);
      const id=path.split("/").at(-1);
      const w=wc?clubs.get(id):works.get(id);
      require(w&&!w.personal&&path===(wc?"club/"+w.year+"/":"book/")+id);
      return id;
    }
    const titleLine=()=>{const value=take().slice(4);require(value.trim());return value;};
    function record(){
      const result={status:choice(readingStatus,"Status"),reads:{},journal:{}};
      while(peek().startsWith("#### ")){
        const line=take();
        if(/^#### Reading [1-9]\d*$/.test(line)){
          const start=get("Started",""),finish=get("Finished",""),completed=bool("Completed");
          const plan={};
          if(has("Page")){
            const match=/^(\d+) of (\d+)$/.exec(get("Page"));
            require(match);
            plan.progress={page:Number(match[1]),total:Number(match[2]),goal:get("Target finish","")};
          }
          const rating=get("Rating","");
          require(!rating||/^[1-5](?:\.\d)? \/ 5$/.test(rating));
          result.reads[newId()]={start,finish,completed,...plan,rating:rating?Number(rating.split(" ")[0]):null};
        }else{
          require(line.startsWith("#### Journal · "));
          const date=line.slice("#### Journal · ".length), parts=[];
          while(/^>(?: |$)/.test(peek()))parts.push(notePlain(take().slice(2)));
          require(parts.length);
          result.journal[newId()]={date,text:parts.join("\n")};
        }
      }
      return result;
    }
    const tracker=empty(),club=empty(),lists={},favourites=[];
    require(take()===heading);
    require(/^Exported \d{4}-\d\d-\d\d$/.test(take()));
    for(const [n,section] of sections.entries()){
      require(take()==="## "+section);
      while(peek().startsWith("### ")){
        const name=titleLine();
        if(n===0){
          const id=linked(name);
          require(!tracker.books[id]&&!tracker.holdings?.[id]);
          get("Author","");
          if(has("Shelf"))(tracker.holdings??={})[id]={status:choice(holdingLabels,"Shelf")};
          if(has("My edition pages")){
            const pages=get("My edition pages");
            require(tracker.holdings?.[id]?.status==="owned"&&/^[1-9]\d{0,5}$/.test(pages));
            tracker.holdings[id].pages=Number(pages);
          }
          if(has("Status"))tracker.books[id]=record();
          require(tracker.books[id]||tracker.holdings?.[id]);
        }else if(n===1){
          const id=newId();
          if(has("Title")){
            require(name==="Personal book "+(manualKeys(tracker).size+1));
            const item={title:get("Title"),author:get("Author",""),isbn:get("ISBN",""),
              published:+get("First published","0"),pages:+get("Pages","0"),
              difficulty:bands.difficulty.indexOf(get("Difficulty"))+1,cover:""};
            if(peek().startsWith("![Cover](")){
              const cover=take();require(cover.endsWith(")"));item.cover=cover.slice(9,-1);
            }
            if(peek()==="#### Reading guide"){
              take();
              const lines=[];
              while(peek().startsWith("> "))lines.push(notePlain(take().slice(2)));
              item.guideText=lines.join("\n");
              require(!!item.guideText);
            }
            (tracker.personal??={})[id]=item;
            if(has("Shelf"))(tracker.holdings??={})[id]={status:choice(holdingLabels,"Shelf")};
            if(has("Status"))tracker.books[id]=record();
          }else{
            const item={title:plain(name),author:get("Author","")};
            if(bool("Future reading"))tracker.future[id]=item;
            if(has("Shelf"))(tracker.holdings??={})[id]={...item,status:choice(holdingLabels,"Shelf")};
            require(tracker.future[id]||tracker.holdings?.[id]);
            personalBooks.upgrade(tracker);
          }
        }else if(n===2){
          const id=linked(name,true);
          require(!club.books[id]);
          get("Author","");
          require(get("Club year")===clubs.get(id).year);
          club.books[id]=record();
        }else if(n===3){
          const item={name:plain(name),ids:[],pending:[]};
          while(peek().startsWith("- ["))item.ids.push(linked(take().slice(2)));
          while(has("Unmatched title"))item.pending.push(get("Unmatched title"));
          lists[newId()]=item;
        }else{
          require(has("Starting book"));
          const id=linked(take().slice("- **Starting book** ".length));
          const settings=lensSettings();
          settings.scope=choice(shelfScopes,"Shelf filter");
          settings.hideRead=bool("Hide read books");
          const rules=[];
          while(has("Connection")){
            const kind=choice(orbitKinds,"Connection"), topic=get("Topic","");
            require(!rules.some(r=>r[0]===kind)&&rules.length<12&&topic.length<=500);
            rules.push([kind,topic]);
          }
          require(rules.length&&(guideIds.includes(id)||tracker.personal?.[id]?.guideText)&&plain(name).length<=60);
          writeRows(settings,rules);
          favourites.push({id,name:plain(name),settings});
        }
      }
    }
    if(peek()==="## Yearly reading paths"){
      take();
      tracker.plans={};
      while(peek().startsWith("### ")){
        const year=titleLine();
        require(/^\d{4}$/.test(year)&&!tracker.plans[year]);
        const minutes=Number(get("Minutes per day")),days=Number(get("Days per week")),speed=get("Speed vs Atlas");
        require(/^\d+%$/.test(speed));
        const p=tracker.plans[year]={minutes,days,speed:parseInt(speed,10),history:bool("Use recent pace"),ids:[]};
        while(/^\d+\. /.test(peek())){
          const prefix=(p.ids.length+1)+". ";
          require(peek().startsWith(prefix));
          p.ids.push(linked(take().slice(prefix.length)));
        }
      }
    }
    if(peek()==="## Future reading order"){
      take();
      const ids=tracker.futureOrder=[];
      while(/^\d+\. /.test(peek())){
        const prefix=(ids.length+1)+". ";
        require(peek().startsWith(prefix));
        ids.push(linked(take().slice(prefix.length)));
      }
      require(ids.length);
    }
    require(take()===ending&&peek()==="");
    checkDocument("tracker",tracker);
    checkDocument("club",club);
    checkDocument("lists",lists);
    return {tracker,club,lists,favourites};
  }

  // Keep the larger occurrence count for each exact value. This preserves even
  // intentionally identical same-day entries without multiplying them on replay.
  function missing(incoming,current,key=x=>x){
    const counts=new Map();
    for(const value of current)counts.set(key(value),(counts.get(key(value))||0)+1);
    return incoming.filter(value=>{
      const k=key(value), total=counts.get(k)||0;
      if(total)counts.set(k,total-1);
      return !total;
    });
  }
  function mergeEntries(state,imported){
    for(const [id,record] of Object.entries(imported.books)){
      const present=state.books[id];
      if(!present){state.books[id]=record;continue;}
      for(const field of ["reads","journal"]){
        const signature=field==="reads"?r=>JSON.stringify([r.start,r.finish,r.completed,r.rating]):r=>JSON.stringify([r.date,r.text]);
        if(field==="reads"){
          const pool=Object.values(present.reads);
          for(const read of Object.values(record.reads)){
            const index=pool.findIndex(old=>signature(old)===signature(read));
            if(index>=0){
              const [old]=pool.splice(index,1);
              if(!old.progress&&read.progress)old.progress=read.progress;
            }
          }
        }
        const add=missing(Object.values(record[field]),Object.values(present[field]),signature);
        present[field]={...Object.fromEntries(add.map(value=>[newId(),value])),...present[field]};
      }
    }
    for(const [id,hold] of Object.entries(imported.holdings||{})){
      const kept=(state.holdings??={})[id]??=hold;
      if(kept.status==="owned"&&hold.pages&&!kept.pages){
        const record=state.books[id],p=record&&deskReading(record)[1].progress;
        if(!p||p.total===hold.pages)kept.pages=hold.pages;
      }
    }
  }
  function combine(current,incoming){
    const tracker=current.tracker,source=incoming.tracker;
    const available=manualKeys(tracker),remap=new Map();
    for(const [id,item] of Object.entries(source.personal||{})){
      const match=[...available].find(k=>personalBooks.same(tracker.personal[k],item));
      const target=match||id;
      if(match){
        available.delete(match);
        const prior=tracker.personal[match];
        if(item.guideText&&!prior.guideText)prior.guideText=item.guideText;
        for(const k of ["isbn","pages","published","cover"])prior[k] ||= item[k];
      }else (tracker.personal??={})[target]=item;
      remap.set(id,target);
      if(id!==target)for(const map of [source.books,source.holdings]){
        if(map?.[id]){map[target]=map[id];delete map[id];}
      }
    }
    for(const f of incoming.favourites)f.id=remap.get(f.id)||f.id;
    for(const list of [...Object.values(source.plans||{}),...Object.values(incoming.lists)])
      list.ids=list.ids.map(id=>remap.get(id)||id);
    mergeEntries(current.tracker,incoming.tracker);
    if(source.futureOrder){
      tracker.futureOrder=[...(tracker.futureOrder||[]),...source.futureOrder.map(id=>remap.get(id)||id)];
    }
    reconcileQueue(tracker);
    mergeEntries(current.club,incoming.club);
    for(const [year,path] of Object.entries(incoming.tracker.plans||{})){
      const prior=(current.tracker.plans??={})[year];
      if(!prior)current.tracker.plans[year]=path;
      else prior.ids=[...new Set([...prior.ids,...path.ids])];
    }
    const named=(values,name)=>values.find(v=>v.name.toLowerCase()===name.toLowerCase());
    for(const list of Object.values(incoming.lists)){
      const prior=named(Object.values(current.lists),list.name);
      if(!prior)current.lists[newId()]=list;
      else{
        prior.ids=[...new Set([...prior.ids,...list.ids])];
        prior.pending=prior.pending.concat(missing(list.pending,prior.pending));
      }
    }
    for(const item of incoming.favourites){
      const same=current.favourites.filter(f=>f.id===item.id&&JSON.stringify(f.settings)===JSON.stringify(item.settings));
      let label=item.name;
      for(let n=2;named(current.favourites,label)&&!named(same,label);n++){
        const suffix=" ("+n+")";
        label=item.name.slice(0,60-suffix.length)+suffix;
      }
      if(!named(same,label))current.favourites.push({...item,name:label});
    }
  }
  const scopes=["tracker","club","lists"];
  async function snapshot(){
    const stores=browserStorage?await browserRecords(account?[...scopes,"favourites"]:scopes):
      Object.fromEntries(await Promise.all(scopes.map(async k=>[k,await trackerRequest(k)])));
    const fav=account?stores.favourites.state:favouriteState();
    const document={favourites:fav.items};
    for(const k of scopes){
      document[k]=stores[k].state;
      checkDocument(k,document[k]);
      if(k==="tracker")personalBooks.upgrade(document[k]);
    }
    return {stores,fav,document};
  }
  function summary(doc){
    const counts=[...Object.values(doc.tracker.books),...Object.values(doc.club.books)];
    const amount=key=>counts.reduce((sum,r)=>sum+Object.keys(r[key]).length,0);
    const count=(n,label,plural=label+"s")=>n+" "+(n===1?label:plural);
    return [count(allKeys(doc.tracker).size,"catalogue book"),manualKeys(doc.tracker).size+" added by hand",
      count(Object.keys(doc.club.books).length,"club record"),count(amount("reads"),"reading"),
      count(amount("journal"),"journal entry","journal entries"),count(Object.keys(doc.lists).length,"list"),
      count(doc.favourites.length,"favourite filter"),count(Object.keys(doc.tracker.plans||{}).length,"year path")].join(" · ");
  }
  async function restore(file){
    const {stores,document:current,fav}=await snapshot();
    const previous=Object.fromEntries(Object.entries(stores).map(([k,v])=>[k,JSON.stringify(v.state)]));
    if(file.legacy){
      const {club,lists,...tracker}=file.legacy;
      checkDocument("tracker",tracker);
      personalBooks.upgrade(tracker);
      combine(current,{tracker,club:empty(),lists:{},favourites:[]});
      if(club!==undefined||lists!==undefined){
        checkDocument("club",club);
        checkDocument("lists",lists);
        mergeBackup(current.club,club,clubKeys());
        Object.assign(current.lists,{...lists,...current.lists});
      }
    }else combine(current,file);
    for(const k of scopes)checkDocument(k,current[k]);
    const changes=Object.fromEntries(Object.entries(stores).filter(([k,v])=>previous[k]!==JSON.stringify(v.state)));
    const keys=Object.keys(changes);
    const saved=!keys.length?{}:browserStorage?await browserRecords(keys,changes):await saveProjectArchive(changes);
    for(const k of ["tracker","club"])readingSnapshots.set(k,saved[k]||stores[k]);
    useLists(saved.lists||stores.lists);
    if(account)accountArchive.accept(saved.favourites||stores.favourites);
    else if(!file.legacy&&file.favourites.length&&!await writeFavourites(fav))
      return "Reading records merged. Favourite filters could not be saved. Check browser storage and retry the import.";
    return "Backup merged. Existing records kept. "+summary(current);
  }
  async function read(file){
    if(!file||file.size>64*1024*1024)throw new Error("Choose an Atlas reading backup under 64 MB.");
    const source=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
    if(source.trimStart().startsWith("{")){
      let legacy;
      try{legacy=JSON.parse(source);}catch{throw new Error("Invalid reading data. Check your backup.");}
      return {legacy};
    }
    return parse(source);
  }
  async function prepare(){
    const {document:records}=await snapshot();
    const markdown=format(records);
    parse(markdown);
    return {markdown,records};
  }
  function controls(){
    return '<div class="archive-bar"><div><strong>Reading backup</strong><small>All saved books, journals, lists and filters. Keep this readable file private.</small>'+weeklyBackup.controls()+'</div>'+
      '<button type="button" class="button" data-tracker-export>Export Markdown ↓</button>'+
      '<button type="button" class="button outline" data-archive-choose>Import Markdown ↑</button>'+
      '<input type="file" aria-label="Backup file" accept=".md,.markdown,text/markdown,.json" hidden data-archive-file>'+
      '<div class="archive-preview" hidden></div></div>';
  }
  function archiveNotice(body){
    const notice=body.querySelector(":scope > .tracker-notice, :scope > .backup-footer > .tracker-notice");
    body.querySelector(".backup-footer").prepend(notice);
    return notice;
  }
  const pending=new WeakMap();
  function preview(body){
    return body.querySelector(".archive-preview");
  }
  document.addEventListener("change",async event=>{
    const input=event.target;
    if(!input.matches("[data-archive-file]")||!input.files.length)return;
    const body=input.closest(".tracker-body"), box=preview(body), file=input.files[0];
    input.value="";
    if(readingSaving)return;
    pending.delete(body);
    const request=Symbol();
    box.request=request;
    box.hidden=false;
    box.textContent="Checking file…";
    archiveNotice(body).textContent="";
    try{
      const data=await read(file);
      if(box.request!==request||!box.isConnected)return;
      pending.set(body,data);
      box.innerHTML='<p></p><small>Existing status and ownership stay in place. Different notes and readings are kept, even on the same date.</small>'+
        '<button class="button" data-archive-merge>Import backup</button><button class="button outline" data-archive-cancel>Cancel</button>';
      box.querySelector("p").textContent=file.name+" · "+(data.legacy?"Earlier Atlas backup":summary(data));
      box.querySelector("button").focus({preventScroll:true});
    }catch(error){
      if(box.request!==request||!box.isConnected)return;
      box.hidden=true;
      archiveNotice(body).textContent=error.message;
    }
  });
  document.addEventListener("click",async event=>{
    const button=event.target.closest(".archive-bar button");
    if(!button||button.hasAttribute("data-weekly"))return;
    const body=button.closest(".tracker-body"),box=preview(body);
    const notice=archiveNotice(body);
    if(readingSaving){notice.textContent="Wait for the current save to finish.";return;}
    if(button.hasAttribute("data-archive-choose"))return body.querySelector("[data-archive-file]").click();
    if(button.hasAttribute("data-archive-cancel")){
      pending.delete(body);box.hidden=true;return;
    }
    readingSaving=true;
    button.disabled=true;
    try{
      if(button.hasAttribute("data-tracker-export")){
        const {markdown,records}=await prepare();
        const file=new Blob([markdown],{type:"text/markdown;charset=utf-8"});
        const url=URL.createObjectURL(file);
        const a=document.createElement("a");
        a.href=url;
        a.download="Novel-Atlas-Journal-"+localDate()+".md";
        a.click();
        setTimeout(()=>URL.revokeObjectURL(url),2000);
        if(file.size<=64*1024*1024)await weeklyBackup.downloaded();
        notice.textContent=file.size>64*1024*1024?"Markdown prepared. This file exceeds the 64 MB import limit. Keep the original data.":"Markdown prepared. "+summary(records);
      }else if(pending.has(body)){
        const message=await restore(pending.get(body));
        pending.delete(body);
        if(body.isConnected){
          fillTracker(body);
          refreshMarks();
          const result=archiveNotice(body);
          result.textContent=message;
          result.scrollIntoView({block:"nearest"});
        }
      }
    }catch(error){notice.textContent=error.message||"Backup unavailable. Reload and try again.";}
    finally{readingSaving=false;button.disabled=false;}
  });
  return {controls,format,parse,prepare};
})();

/* Backup preferences are device-local. The folder grant never travels with the journal. */
const weeklyBackup=(()=>{
  const day=86400000, week=7*day;
  const folders=typeof window.showDirectoryPicker==="function"&&!!navigator.locks;
  const fresh=()=>({since:Date.now(),remind:true,last:0,download:0,snooze:0});
  let state=fresh(), key, unavailable=false, busy=false, feedback="";
  const dueAt=()=> (state.last||state.since)+week;
  const when=ms=>new Date(ms).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
  const pending=()=>state.download>state.last;
  function hasRecords(){
    const any=x=>Object.keys(x||{}).length>0;
    return [...readingSnapshots.values()].some(({state:r})=>any(r.books)||any(r.personal)||any(r.future)||any(r.holdings)||any(r.plans))||
      any(customSnapshot?.state)||favouriteState().items.length>0;
  }
  function due(){
    return Date.now()>=dueAt()&&hasRecords();
  }
  // Patch the latest record in a transaction so another tab's settings survive.
  function access(patch){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open("novel-atlas-backups-v1",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("plans");
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result;
        const tx=db.transaction("plans","readwrite"),store=tx.objectStore("plans");
        const get=store.get(key);
        let value;
        get.onsuccess=()=>{
          value=get.result||fresh();
          if(patch&&(!patch.last||patch.last>=value.last))Object.assign(value,patch);
          if(patch||!get.result)store.put(value,key);
        };
        tx.oncomplete=()=>resolve(value);
        tx.onabort=()=>reject(tx.error);
        db.close();
      };
    });
  }
  async function update(patch){
    try{
      state=await access(patch);
      unavailable=false;
      return true;
    }catch{
      unavailable=true;
      if(patch&&!patch.folder)Object.assign(state,patch);
      return false;
    }
  }
  function action(id,label){
    return '<button type="button" class="weekly-action" data-weekly="'+id+'"'+(busy?' disabled':'')+'>'+label+'</button>';
  }
  function status(){
    const last=state.last?'Last backup · '+when(state.last)+(state.manual?' · Confirmed by you':' · Saved to folder'):'No confirmed backup in this browser';
    return '<div class="backup-line">'+last+'</div>'+
      (pending()?'<div class="backup-pending">Download requested · '+when(state.download)+'<br>Check that the file arrived. '+action("confirm","I saved it")+' '+action("dismiss","File missing")+'</div>':'')+
      (state.issue?'<div class="backup-due">Automatic backup paused. Choose the folder again or export manually.</div>':
        due()?'<div class="backup-due">Weekly backup due</div>':'')+
      (unavailable?'<div class="backup-due">This browser can’t remember backup settings. Keep a manual copy.</div>':'')+
      (feedback?'<div class="backup-feedback">'+s(feedback)+'</div>':'');
  }
  function plan(){
    const detail=state.folder?'Automatic backups '+(state.issue?'paused':'on'):'Weekly reminders '+(state.remind?'on':'off');
    const next=state.folder||state.remind?Math.max(dueAt(),state.folder?0:state.snooze):0;
    return '<summary>'+detail+' · Settings</summary><div class="weekly-options">'+
      '<label><input type="checkbox" data-weekly-remind '+(state.remind?'checked ':'')+(busy?'disabled':'')+'> Remind me in Atlas every seven days</label>'+
      '<small>These settings and dates apply in this browser. '+(next>Date.now()?'Next check due '+when(next)+'.':'')+'</small>'+
      (folders&&!unavailable?'<small>Choose a private, dedicated folder. Atlas writes an unencrypted Markdown copy now and every seven days while open, or next time you visit. Older copies stay in the folder.</small>'+
        (state.folder?'<small>Folder · '+s(state.folder.name)+'</small>'+action("stop","Stop automatic backups")+' ':'')+
        action("choose",state.folder?"Choose folder again":"Choose backup folder"):
        '<small>Automatic folder backups are unavailable here. Use Export Markdown and confirm the download.</small>'+
        (state.folder?action("stop","Stop automatic backups"):""))+'</div>';
  }
  function controls(){
    return '<div class="weekly-status" role="status">'+status()+'</div><details class="weekly-plan">'+plan()+'</details>';
  }
  function paint(){
    const statusBox=document.querySelector(".weekly-status"),settings=document.querySelector(".weekly-plan");
    if(statusBox&&settings){
      const a=status(), b=plan();
      if(statusBox.innerHTML!==a)statusBox.innerHTML=a;
      if(settings.innerHTML!==b)settings.innerHTML=b;
    }
    const show=due()&&state.remind&&Date.now()>=state.snooze;
    const nav=document.querySelector('.top a[href="#/tracker"]');
    nav?.classList.toggle("weekly-dot",!!show);
    let box=document.querySelector(".backup-prompt");
    if(!show||statusBox||location.hash.startsWith("#/tracker")){box?.remove();return;}
    if(!box){
      box=document.createElement("aside");
      box.className="backup-prompt";
      box.setAttribute("aria-label","Journal backup reminder");
      document.body.append(box);
    }
    box.innerHTML='<strong>'+(state.issue?'Check your backup folder':'Time to back up your journal')+'</strong>'+
      '<span>'+(state.last?'Last backup · '+when(state.last):'Keep a private Markdown copy of your reading.')+'</span>'+
      '<a href="#/tracker/all/backup">Open backups →</a> '+action("later","Remind me tomorrow");
  }
  async function save(folder){
    if(await folder.queryPermission({mode:"readwrite"})!=="granted")throw new Error("Permission needed");
    const {markdown}=await readingArchive.prepare();
    if(new Blob([markdown]).size>64*1024*1024)throw new Error("Import limit");
    const name="Novel-Atlas-Journal-"+localDate()+"-"+newId().slice(0,12)+".md";
    const file=await folder.getFileHandle(name,{create:true});
    const writer=await file.createWritable();
    try{
      await writer.write(markdown);
      await writer.close();
    }catch(e){try{await writer.abort();}catch{}throw e;}
    if(await (await file.getFile()).text()!==markdown)throw new Error("Verification failed");
    if(!await update({folder,last:Date.now(),manual:false,snooze:0,issue:false}))
      feedback="Copy saved, but this browser couldn’t remember the folder. Check settings.";
    else feedback="Verified "+name;
  }
  let picking=false;
  async function run(task){
    busy=true;feedback="";
    try{
      if(navigator.locks)await navigator.locks.request(key,task);
      else await task();
    }catch{feedback="Couldn’t update backups. Please export a manual copy.";}
    finally{busy=false;paint();}
  }
  function check(){
    if(document.hidden||readingSaving||busy||picking)return;
    return run(async()=>{
      if(!await update()||!state.folder||!due()||state.issue)return;
      try{await save(state.folder);}
      catch{await update({issue:true,snooze:0});}
    });
  }
  async function start(){
    key="atlas-weekly:"+(document.body.dataset.backup||window.atlasProject||location.pathname.replace(/index\.html$/,""));
    await update();
    window.addEventListener("hashchange",()=>setTimeout(paint,0));
    document.addEventListener("visibilitychange",check);
    window.addEventListener("focus",check);
    setInterval(check,15*60*1000);
    setTimeout(check,0);
  }
  document.addEventListener("change",e=>{
    if(!e.target.matches("[data-weekly-remind]"))return;
    run(async()=>{await update({remind:e.target.checked,snooze:0});});
  });
  document.addEventListener("click",async e=>{
    const button=e.target.closest("[data-weekly]");
    if(!button)return;
    const act=button.dataset.weekly;
    if(act==="choose"){
      let folder;
      picking=true;
      try{folder=await window.showDirectoryPicker({mode:"readwrite"});}
      catch(err){
        if(err.name!=="AbortError"){feedback="Folder unavailable. Use Export Markdown or try another folder.";paint();}
        return;
      }
      finally{picking=false;}
      return run(async()=>{
        try{await save(folder);}
        catch{feedback="Couldn’t verify a new backup. Check folder access or export manually.";}
      });
    }
    const patch={
      stop:{folder:null,issue:false},later:{snooze:Date.now()+day},
      confirm:{last:state.download,manual:true,snooze:0},dismiss:{download:0}
    }[act];
    if(patch)await run(async()=>{await update(patch);});
  });
  async function downloaded(){
    feedback="";
    await update({download:Date.now()});
    paint();
  }
  return {start,controls,downloaded};
})();

/* Each log keeps its own edition and pace, including the club's shorter selections. */
function journalBooks(){
  const club=new Map(Object.entries(data.club).flatMap(([year,list])=>list.map(x=>[x.id,{...x,year}])));
  return ["tracker","club"].flatMap(scope=>Object.entries(readingSnapshots.get(scope)?.state.books||{}).map(([id,record])=>{
    const item=scope==="club"?club.get(id):null,guideId=item?.guide||id;
    const w=works.get(guideId);
    if(!w)return null;
    return {scope,id,record,guideId,w,name:item?.title||w.title,author:w.author||item?.author||"",
      label:item?"WC "+item.year.slice(2):"Personal",length:item?ownedEdition.club(item):readingLength(id),
      url:item?"#/club/"+item.year+"/"+id:book(id)};
  }).filter(Boolean));
}
function planFields(p={},hint="Atlas edition"){
  return '<label>Current page<input type="number" inputmode="numeric" name="page" min="0" max="999999" step="1" value="'+s(p.page)+'" placeholder="0"></label>'+
    '<label>Edition pages<input type="number" inputmode="numeric" name="total" min="1" max="999999" step="1" placeholder="'+s(hint)+'" value="'+s(p.total)+'"></label>'+
    '<label>Target finish<input type="date" name="goal" value="'+s(p.goal)+'"></label>';
}
function readPlan(fields,work,start){
  if(!fields.get("page")&&!fields.get("total")&&!fields.get("goal"))return {};
  const length=readingLength(work)||ownedEdition.club(Object.values(data.club).flat().find(x=>x.id===work));
  const page=Number(fields.get("page")), total=Number(fields.get("total")||length?.pages), goal=fields.get("goal");
  if(!Number.isInteger(total)||total<1||total>999999||!Number.isInteger(page)||page<0||page>total)
    throw new Error("Check your edition’s page count. The current page must fall between zero and the total.");
  if(goal&&start&&goal<start)throw new Error("Choose a target on or after the start date.");
  return {progress:{page,total,goal}};
}
function deskReading(record){
  const [key,r]=Object.entries(record.reads).at(-1)||[];
  return r&&!r.completed&&!r.finish?[key,r]:["",{}];
}
function paceSummary(read,length){
  const {page=0,total=length?.pages,goal}=read.progress||{};
  if(!total)return '<small>Add your edition’s page count to estimate progress.</small>';
  const left=total-page, percent=left?Math.floor(100*page/total):100;
  const today=Date.parse(localDate()),day=86400000;
  const elapsed=(today-Date.parse(read.start))/day;
  const hours=length?.maxHours*left/total;
  const measured=elapsed>=1&&page>0;
  const days=measured?Math.ceil(left*elapsed/page):Math.ceil(hours*2);
  const label=t=>new Date(t).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  let forecast=[];
  if(!left)forecast.push("Last page reached. Mark finished in the log.");
  else if(Number.isFinite(days)&&days>0&&days<3000000){
    const from=Math.max(today,Date.parse(read.start)||today);
    forecast.push("Est. "+label(from+days*day)+(measured?" at your pace":" at 30 min/day"));
  }
  if(goal&&left){
    const span=(Date.parse(goal)-Math.max(today,Date.parse(read.start)||today))/day+1;
    forecast.push(span>0?Math.ceil(left/span)+" pp/day by "+label(Date.parse(goal)):"Target passed · choose a new date");
  }
  return '<div class="pace-meta"><b>'+page.toLocaleString()+' / '+total.toLocaleString()+' pp</b><span>'+percent+'%'+
    (left&&hours?' · ~'+(hours<1?Math.ceil(hours*60)+' min':Math.ceil(hours)+' h')+' left':'')+'</span></div>'+
    '<progress aria-label="Pages read" value="'+page+'" max="'+total+'"></progress><small>'+s(forecast.join(" · "))+'</small>';
}
function deskCard(b){
  const {record,name,url,guideId,length,scope,id}=b;
  const [key,r]=deskReading(record);
  const note=Object.values(record.journal).reverse().sort((a,b)=>b.date.localeCompare(a.date))[0];
  return '<a class="desk-cover" href="'+url+'">'+(data.covers[guideId]?.asset?'<img data-jacket="'+s(guideId)+'" class="desk-jacket" alt="" src="'+s(data.covers[guideId].asset)+'">':'')+'<span>'+s(name)+'</span></a>'+
    '<div class="desk-pace">'+paceSummary(r,length)+'</div>'+
    '<div class="desk-journal"><small>'+(note?'Latest note · '+s(note.date):'Journal')+'</small><p>'+
      (note?s(note.text):'What would you like to remember?')+'</p></div>'+
    '<details class="desk-edit"><summary>Update page &amp; note</summary>'+
    '<form data-reading-action="desk" data-item="'+s(key)+'"><div class="desk-fields">'+
      '<label>Started<input type="date" name="start" value="'+s(r.start)+'"></label>'+planFields(r.progress,length?.pages)+'</div>'+
      '<label>Quick note<textarea name="text" rows="2" maxlength="24000" placeholder="Add a thought to today’s journal"></textarea></label>'+
      '<div class="desk-buttons"><button class="button" type="submit">Save progress</button>'+href(url,scope==="club"?"Open club log ↗":"Open book ↗","text-link")+
      '<small>Time left uses Atlas’s slower estimate. Your pace uses pages since the start date.</small></div></form></details>'+trackerNotice();
}
function readingDesk(){
  const now=journalBooks().filter(b=>b.record.status==="reading");
  if(!now.length)return "";
  return '<section class="reading-desk wrap" aria-label="Continue reading"><div class="desk-picker"><h2>Continue reading</h2>'+
    (now.length===1?'<span>'+s(now[0].label)+' · '+s(now[0].author)+'</span>':
      '<select aria-label="Switch current book" data-desk-book>'+now.map((b,i)=>'<option value="'+i+'">'+s(b.name+' · '+b.label)+'</option>').join("")+'</select>')+
    href('#/tracker/memory','Literary memory ↗','desk-memory')+'</div>'+now.map((b,i)=>'<article class="desk-row tracker-body" data-work="'+s(b.id)+'" data-tracker-scope="'+b.scope+'"'+(i?' hidden':'')+'>'+deskCard(b)+'</article>').join("")+'</section>';
}
document.addEventListener("change",e=>{
  if(e.target.matches("[data-desk-book]"))document.querySelectorAll(".desk-row").forEach((el,i)=>el.hidden=i!==Number(e.target.value));
});

/* A view over saved notes, with no second copy or external analysis. */
const literaryMemory=(()=>{
  const homeUrl="#/tracker/memory";
  const newest=(a,b)=>b.date.localeCompare(a.date);
  const number=(n,unit)=>n+" "+unit+(n===1?"":unit==="finish"?"es":"s");
  const display=day=>new Date(day+"T12:00:00Z").toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  const fold=x=>x.normalize("NFC").toLowerCase();
  const ignore=new Set(("about after again against almost along already always another around because before being between books chapter characters could different didn't does don't down every everything feels first found going great having himself itself just know last little looking makes might much never novel only other pages quite really reading reads seems should something still story their there these thing think those thought through until very wanted where which while would written writing myself anything didn't people that's there's isn't wasn't whole").split(" "));
  const words=text=>new Set(fold(text).match(/#?[\p{L}\p{N}][\p{L}\p{M}\p{N}'’_-]*/gu)||[]);
  function collect(){
    const notes=[],finishes=[];
    let undated=0;
    for(const b of journalBooks()){
      for(const entry of Object.values(b.record.journal).reverse())notes.push({...entry,b});
      const reads=Object.values(b.record.reads).reverse();
      for(const r of reads){
        if(r.finish)finishes.push({date:r.finish,b,rating:r.rating});
        else if(r.completed)undated++;
      }
      if(b.record.status==="finished"&&!reads.some(r=>r.finish||r.completed))undated++;
    }
    return {notes:notes.sort(newest),finishes:finishes.sort(newest),undated};
  }
  function returns(notes){
    const today=localDate(),month=today.slice(0,7);
    function earlier(n){
      const d=new Date(month+"-01T12:00:00Z");
      d.setUTCMonth(d.getUTCMonth()-n);
      return d.toISOString().slice(0,7);
    }
    return [[1,"Last month"],[12,"A year ago"]].map(([n,tag])=>{
      const key=earlier(n);
      const list=notes.filter(x=>x.date.startsWith(key));
      return list.length?{tag,list}:null;
    }).filter(Boolean);
  }
  function noteCard(note,tag=""){
    const {b,date,text}=note;
    const clipped=text.length>280;
    return '<article class="memory-note"><div class="memory-meta">'+(tag?s(tag)+' · ':"")+display(date)+' · '+s(b.label)+'</div>'+
      href(b.url,b.name,"memory-title")+'<p>'+s(clipped?text.slice(0,280)+"…":text)+'</p>'+
      (clipped?'<details><summary>Full note</summary><p>'+s(text)+'</p></details>':'')+'</article>';
  }
  function home(){
    if(!localTracker)return "";
    const {notes}=collect();
    const groups=returns(notes);
    if(!groups.length)return "";
    return '<section class="wrap memory-home"><div class="draw-head"><h2>From your journal</h2>'+href(homeUrl,"Literary memory ↗","text-link")+
      '</div><div class="memory-pair">'+groups.map(({tag,list})=>noteCard(list[0],tag)).join("")+'</div></section>';
  }
  function distinct(list){
    const seen=new Set();
    return list.filter(({b})=>{
      if(seen.has(b.guideId))return false;
      seen.add(b.guideId);
      return true;
    });
  }
  function groupsBy(rows,values){
    const found=new Map();
    for(const item of rows)for(const term of values(item)){
      if(!found.has(term))found.set(term,[]);
      found.get(term).push(item);
    }
    return [...found].map(([name,items])=>({name,items,count:distinct(items).length}))
      .sort((a,b)=>b.count-a.count||b.items.length-a.items.length||a.name.localeCompare(b.name));
  }
  function echoes(notes){
    return groupsBy(notes,x=>[...words(x.text)].filter(t=>
      t.length<=50&&(t[0]==="#"||t.length>=5&&!ignore.has(t)&&/\p{L}/u.test(t)))).filter(g=>g.count>=2)
      .sort((a,b)=>Number(b.name.startsWith("#"))-Number(a.name.startsWith("#"))||b.count-a.count).slice(0,16);
  }
  function yearReview(data,year){
    const inYear=(a,y)=>a.filter(x=>x.date.slice(0,4)===String(y));
    const dated=inYear(data.finishes,year),finished=distinct(dated);
    const previous=distinct(inYear(data.finishes,Number(year)-1));
    const notes=inYear(data.notes,year);
    const authors=groupsBy(finished,x=>x.b.author?[x.b.author]:[]);
    const genres=x=>dataFor(x).theme||[];
    function dataFor(x){return window.ATLAS.orbitFacets[x.b.guideId]||{};}
    const topics=groupsBy(finished,genres).slice(0,6);
    const last=new Map(groupsBy(previous,genres).map(x=>[x.name,x.count]));
    const best=distinct(dated.filter(x=>x.rating!==null)).sort((a,b)=>b.rating-a.rating).slice(0,3);
    const metric=(n,l)=>'<div><strong>'+n+'</strong><span>'+l+'</span></div>';
    const months=Array.from({length:12},(_,i)=>{
      const key=year+"-"+String(i+1).padStart(2,"0");
      return {key,items:dated.filter(x=>x.date.startsWith(key)),notes:notes.filter(x=>x.date.startsWith(key))};
    });
    const max=Math.max(1,...months.map(m=>m.notes.length+m.items.length));
    const spectrum=months.map(({key,items,notes},i)=>{
      const label=new Date(key+"-01").toLocaleDateString("en",{month:"short",timeZone:"UTC"});
      const count=number(items.length,"finish")+" · "+number(notes.length,"note");
      return '<button type="button" data-memory-month="'+i+'" title="'+s(label+" · "+count)+'" aria-label="'+s(label+" · "+count)+'" aria-pressed="false"'+
        (!items.length&&!notes.length?" disabled":"")+'><span><i style="height:'+100*items.length/max+'%"></i><i style="height:'+100*notes.length/max+'%"></i></span>'+label+'</button>';
    }).join("");
    const listBooks=items=>items.map(x=>href(book(x.b.guideId),x.b.name,"text-link")).join(" · ");
    const authorList=authors.slice(0,4).map(({name,count,items})=>{
      const id=items[0].b.w.authorId;
      return '<div class="memory-rank">'+(id?href(person(id),name):s(name))+'<span>'+number(count,"book")+'</span></div>';
    }).join("");
    const rated=best.map(({b,rating})=>'<div class="memory-rank">'+href(book(b.guideId),b.name)+'<span>★ '+rating.toFixed(1)+'</span></div>').join("");
    const themes=topics.map(({name,count,items})=>'<details><summary>'+s(name)+' · '+number(count,"book")+
      (previous.length?' <span>('+ (last.get(name)||0)+' in '+(Number(year)-1)+')</span>':'')+'</summary>'+listBooks(items)+'</details>').join("");
    const shift=previous.length?number(previous.length,"book")+" finished in "+(Number(year)-1)+". ":"";
    return {months,html:'<div class="memory-metrics">'+metric(finished.length,"Books finished")+metric(authors.length,"Authors")+metric(notes.length,"Journal entries")+
      '</div><div class="memory-calendar">'+spectrum+'</div><div class="memory-key"><span>Finishes</span><span>Notes</span> Select a month to revisit it.</div>'+
      '<div class="memory-month" hidden></div><p class="memory-hint">'+shift+'Each book counts once per year across both logs. The chart includes every dated finish.'+
      (data.undated?' '+number(data.undated,"completion")+' without a finish date excluded from yearly totals.':'')+'</p>'+
      (finished.length?'<div class="memory-insights"><section><h3>Most read authors</h3>'+authorList+'</section><section><h3>Highest rated</h3>'+
        (rated||'<p class="memory-hint">Add a rating to a finished reading to see it here.</p>')+'</section><section><h3>Guide themes</h3>'+
        (themes||'<p class="memory-hint">No guide themes for these titles.</p>')+'</section></div>'+
        '<details class="memory-finished"><summary>All books finished in '+year+'</summary>'+listBooks(finished)+'</details>':
        '<p class="memory-hint">Add a finish date to a reading to include it here.</p>')};
  }
  const views=new WeakMap();
  function view(){
    const all=collect(), current=localDate().slice(0,4);
    const years=[...new Set([current,...all.notes.map(x=>x.date.slice(0,4)),...all.finishes.map(x=>x.date.slice(0,4))])].sort().reverse();
    const recent=returns(all.notes);
    const initial=years.find(y=>all.finishes.some(x=>x.date.startsWith(y))||all.notes.some(x=>x.date.startsWith(y)))||current;
    const options=years.map(y=>'<option'+(initial===y?' selected':'')+'>'+y+'</option>').join("");
    return '<section class="memory-room"><div class="memory-heading"><h2>Your year in books</h2><select aria-label="Review year" data-memory-year>'+options+'</select></div>'+
      '<div class="memory-review"></div>'+
      (recent.length?'<h2>From your journal</h2><div class="memory-pair">'+recent.map(({tag,list})=>noteCard(list[0],tag)).join("")+'</div>':'')+
      '<div class="memory-heading"><h2>Threads in your notes</h2><select aria-label="Journal period" data-memory-period><option value="">All years</option>'+options.replace(" selected","")+'</select></div>'+
      '<p class="memory-hint">Words and #tags you used in at least two books. Choose a thread to read the entries together.</p>'+
      '<div class="memory-terms"></div><label class="memory-search">Search your journal<input data-memory-search type="search" placeholder="A phrase, book or author"></label>'+
      '<div class="memory-count" role="status"></div><div class="memory-results memory-pair"></div><button type="button" class="button outline" data-memory-more hidden>More notes</button></section>';
  }
  function renderYear(room){
    const {html,months}=yearReview(views.get(room).all,room.querySelector("[data-memory-year]").value);
    room.querySelector(".memory-review").innerHTML=html;
    views.get(room).months=months;
  }
  function search(room,reset=true){
    const state=views.get(room),year=room.querySelector("[data-memory-period]").value;
    if(reset)state.limit=8;
    const q=fold(room.querySelector("[data-memory-search]").value.trim());
    const matches=state.all.notes.filter(x=>x.date.startsWith(year)&&(state.term?words(x.text).has(state.term):
      !q||fold([x.b.author,x.b.name,x.text].join(" ")).includes(q)));
    for(const btn of room.querySelectorAll("[data-memory-term]"))btn.setAttribute("aria-pressed",String(btn.dataset.memoryTerm===state.term));
    room.querySelector(".memory-count").textContent=number(matches.length,"note")+" · "+number(distinct(matches).length,"book");
    room.querySelector(".memory-results").innerHTML=matches.slice(0,state.limit).map(x=>noteCard(x)).join("")||
      '<p class="memory-hint">'+(state.all.notes.length?"No matching notes for this selection.":"Write a journal entry in a book or club log to start your collection.")+'</p>';
    room.querySelector("[data-memory-more]").hidden=matches.length<=state.limit;
  }
  function terms(room){
    const state=views.get(room),year=room.querySelector("[data-memory-period]").value;
    state.term="";
    const items=echoes(state.all.notes.filter(x=>x.date.startsWith(year)));
    room.querySelector(".memory-terms").innerHTML=items.map(x=>'<button type="button" data-memory-term="'+s(x.name)+'">'+s(x.name)+' · '+x.count+'</button>').join("")||
      '<span>Shared words will appear as you add notes to more books.</span>';
    search(room);
  }
  function mount(body){
    const room=body.querySelector(".memory-room");
    views.set(room,{all:collect()});
    renderYear(room);
    terms(room);
    room.addEventListener("change",e=>{
      if(e.target.matches("[data-memory-year]"))renderYear(room);
      if(e.target.matches("[data-memory-period]"))terms(room);
    });
    room.addEventListener("input",e=>{
      if(!e.target.matches("[data-memory-search]"))return;
      views.get(room).term="";
      search(room);
    });
    room.addEventListener("click",e=>{
      const btn=e.target.closest("button"),state=views.get(room);
      if(!btn)return;
      if(btn.hasAttribute("data-memory-month")){
        const active=btn.getAttribute("aria-pressed")!=="true";
        for(const m of room.querySelectorAll("[data-memory-month]"))m.setAttribute("aria-pressed",String(active&&btn===m));
        const panel=room.querySelector(".memory-month");
        const {items,notes}=state.months[btn.dataset.memoryMonth];
        panel.hidden=!active;
        panel.innerHTML=active?items.map(x=>'<p>'+display(x.date)+' · '+href(x.b.url,x.b.name,"text-link")+' · '+x.b.label+'</p>').join("")+
          '<div class="memory-pair">'+notes.map(x=>noteCard(x)).join("")+'</div>':"";
      }else if(btn.hasAttribute("data-memory-term")){
        state.term=state.term===btn.dataset.memoryTerm?"":btn.dataset.memoryTerm;
        room.querySelector("[data-memory-search]").value="";
        search(room);
      }else if(btn.hasAttribute("data-memory-more")){
        state.limit+=8;
        search(room,false);
      }
    });
  }
  return {home,view,mount};
})();

const yearPath=(()=>{
  const today=()=>localDate(), thisYear=()=>Number(today().slice(0,4)), day=86400000;
  const plans=()=>readingSnapshots.get("tracker")?.state.plans||{};
  const defaults=()=>({minutes:30,days:5,speed:100,history:true,ids:[]});
  const get=y=>plans()[y]||defaults();
  const selected=()=>Number(Object.keys(plans()).find(k=>+k>=thisYear()&&plans()[k].ids.length)||thisYear());
  let shelfYear;
  const destination=()=>shelfYear||selected();
  const fmt=n=>Number(n.toFixed(1)).toLocaleString();
  const date=t=>new Date(t).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
  const yearOptions=y=>[...new Set([...Object.keys(plans()).map(Number),...Array.from({length:11},(_,i)=>thisYear()+i),+y])]
    .sort((a,b)=>a-b).map(n=>'<option'+(n===+y?' selected':'')+'>'+n+'</option>').join("");
  const full=b=>b.scope!=="club"||!b.length.scope;
  function observed(books,now){
    const from=now-89*day;
    let first=now,work=0;
    const seen=new Set();
    for(const b of books){
      if(!b.length)continue;
      for(const r of Object.values(b.record.reads)){
        const start=Date.parse(r.start),end=r.finish?Date.parse(r.finish):now;
        if(!r.start||end<from||start>now||end>now||end<start)continue;
        const share=r.finish?1:r.progress?r.progress.page/r.progress.total:0;
        if(!share)continue;
        // Past readings with a recorded total keep their original pace contribution.
        const recorded=r.finish&&r.progress?.total;
        const hours=recorded?Math.ceil(recorded/b.length.minPace):b.length.maxHours;
        const key=[b.guideId,r.start,r.finish,recorded||b.length.pages].join("/");
        if(seen.has(key))continue;
        seen.add(key);
        first=Math.min(first,Math.max(from,start));
        work+=share*hours*(end-Math.max(from,start)+day)/(end-start+day);
      }
    }
    const span=(now-first)/day+1;
    return span>=7&&work>0?work*7/span:null;
  }
  function analyse(y,plan=get(y)){
    const now=Date.parse(today()),start=Math.max(now,Date.UTC(y,0,1)),end=Date.UTC(+y+1,0,1);
    const books=journalBooks(),recent=observed(books,now);
    const pace=plan.speed/100,budget=plan.minutes*plan.days/60;
    const measured=!!(plan.history&&recent);
    const rate=measured?recent:budget*pace;
    const weeks=Math.max(0,(end-start)/day/7);
    let work=0,total=0;
    const rows=plan.ids.map(id=>{
      const length=readingLength(id),logs=books.filter(b=>b.guideId===id&&full(b));
      const done=logs.some(b=>Object.values(b.record.reads).some(r=>r.finish?.startsWith(y+"-")&&r.finish<=today()));
      const progress=done?1:+y===thisYear()?Math.max(0,...logs.map(b=>{
        const r=deskReading(b.record)[1];
        return ["reading","paused"].includes(b.record.status)&&r.progress?Math.min(.999,r.progress.page/r.progress.total):0;
      })):0;
      total+=length.maxHours;
      const left=length.maxHours*(1-progress);
      work+=left;
      const finish=start+Math.max(0,Math.ceil(work*7/rate)-1)*day;
      return {id,length,done,progress,hours:left/pace,finish};
    });
    const count=rows.filter(x=>x.done).length,next=rows.find(x=>!x.done);
    const needed=weeks?work/weeks/pace:Infinity;
    const outcome=!rows.length?"Choose a first book":!next?"Path complete":!weeks?"Year ended":
      work<=rate*weeks?"On track":measured?"Behind at recent pace":"Over budget";
    const eta=rows.filter(x=>!x.done).at(-1)?.finish;
    const prediction=!weeks||!next?"":Number.isFinite(eta)&&eta<Date.UTC(10000,0,1)?date(eta):"Beyond forecast range";
    return {rows,count,next,outcome,prediction,rate,measured,recent,budget,needed,weeks,work:work/pace,total:total/pace,
      percent:total?Math.floor(100*(total-work)/total+1e-8):0};
  }
  async function commit(state,revision){
    if(readingSaving)throw new Error("Wait for the current save to finish.");
    readingSaving=true;
    try{
      checkDocument("tracker",state);
      const saved=await trackerRequest("tracker",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({revision,state})});
      readingSnapshots.set("tracker",saved);
    }finally{readingSaving=false;}
  }
  async function save(y,plan){
    const {state,revision}=structuredClone(readingSnapshots.get("tracker"));
    (state.plans??={})[y]=plan;
    await commit(state,revision);
  }
  function home(){
    const y=selected(),plan=get(y);
    if(!plan.ids.length)return "";
    const a=analyse(y,plan);
    return '<a class="year-strip wrap" href="#/tracker/year/'+y+'"><b>'+y+' reading path ↗</b><span>'+a.count+' / '+a.rows.length+' finished</span>'+
      '<progress aria-label="Annual workload completed" max="100" value="'+a.percent+'"></progress><span>'+a.percent+'% · '+a.outcome+'</span>'+
      (a.next?'<span>Next · '+s(title(a.next.id))+'</span>':'')+'</a>';
  }
  function dock(){
    const y=destination(),a=analyse(y);
    const count=a.rows.length;
    return '<div class="path-dock" data-drop="path"><span class="dock-glyph" aria-hidden="true">＋</span>'+
      '<strong>Year path</strong><select aria-label="Shelf destination year" data-dock-year>'+yearOptions(y)+'</select>'+
      '<span class="dock-hint">Drop a book here</span><span class="dock-state">'+
      (count?count+(count===1?" book":" books")+' · '+(a.prediction?"Finish "+a.prediction:a.outcome):'')+'</span>'+
      href("#/tracker/year/"+y,"Open path ↗","dock-open")+'</div>';
  }
  document.addEventListener("change",e=>{
    if(!e.target.matches("[data-dock-year]"))return;
    shelfYear=Number(e.target.value);
    refresh();
    document.querySelector("[data-dock-year]")?.focus({preventScroll:true});
  });
  function refresh(){
    const target=document.querySelector(".path-dock");
    if(target)target.outerHTML=dock();
    const strip=document.querySelector(".year-strip");
    if(strip)strip.outerHTML=home();
  }
  function options(query,source,plan){
    const state=readingSnapshots.get("tracker").state;
    const list=data.lists[source];
    const ids=[...new Set([...guideIds,...Object.keys(state.personal||{})])].filter(id=>!plan.ids.includes(id)&&(source==="all"||source==="owned"&&state.holdings?.[id]?.status==="owned"||
      source==="future"&&state.books[id]?.status==="future"||list?.ids.includes(id))&&
      normal(title(id)+" "+works.get(id).author).includes(normal(query))).sort((a,b)=>title(a).localeCompare(title(b)));
    return ids.map(id=>'<option value="'+s(id)+'">'+s(title(id)+' — '+works.get(id).author+' · '+readingLength(id).maxHours+' h')+'</option>').join("")||'<option value="">No more matches</option>';
  }
  function settings(p){
    return '<form class="year-budget"><label>Minutes per day<input required type="number" min="1" max="1440" name="minutes" value="'+p.minutes+'"></label>'+
      '<label>Days per week<input type="number" required min="1" max="7" name="days" value="'+p.days+'"></label>'+
      '<label>Speed vs Atlas (%)<input type="number" required min="25" max="400" name="speed" value="'+p.speed+'"></label>'+
      '<label><input type="checkbox" name="history" '+(p.history?'checked':'')+'> Use recent pace</label><button class="button outline">Save budget</button></form>';
  }
  function results(y,p){
    const a=analyse(y,p);
    const measure=(label,value)=>'<div><small>'+label+'</small><strong>'+value+'</strong></div>';
    return '<div class="year-totals">'+measure(a.outcome,a.count+' / '+a.rows.length+' finished')+
      measure(a.percent+'% of reading time covered',fmt(a.work)+' h left')+measure('Weekly budget · '+fmt(a.budget)+' h',a.weeks?fmt(a.needed)+' h/wk needed':'Year ended')+
      measure('Projected finish',a.prediction||'—')+'</div>'+
      '<progress aria-label="Annual workload completed" max="100" value="'+a.percent+'"></progress>'+
      '<p class="year-info" aria-live="polite"><b>'+(a.measured?'Your recent pace':'Using your budget')+' · '+fmt(a.rate)+' Atlas h/week</b> '+
      (a.measured?'Based on dated progress over the last 90 days.':p.history?'Log a start and pages or a finish spanning at least seven days to use your pace.':'Turn on recent pace to use your reading history.')+
      (a.weeks&&a.needed>a.budget?' Your plan needs '+Math.ceil(a.needed*60/p.days)+' minutes per reading day at the selected speed.':'')+'</p>'+
      '<details class="year-method"><summary>How the forecast works</summary><p>Each book uses the slower end of its difficulty-adjusted range. At 100% speed, one Atlas hour takes one hour. At 125%, it takes 48 minutes. The forecast spreads your weekly time evenly and counts from today or 1 January, whichever is later.</p>'+
      '<p>Recent pace estimates work covered each week from dated readings over up to 90 days, including breaks and partial progress. With recent pace on, dated progress sets the forecast once your history spans seven days. Until then, or when switched off, the forecast uses your weekly budget and speed. Your budget remains a separate target. Only finishes dated in the selected year count. Current pages reduce this year’s workload. Partial club selections stay separate from full books.</p></details>'+
      '<ol class="year-order">'+a.rows.map((r,i)=>{
        const id=r.id,difficulty=scoreLabel("difficulty",data.readings[id].difficulty);
        const eta=r.finish<Date.UTC(10000,0,1)?date(r.finish):"Beyond range";
        const move=(act,icon,label,disabled=false)=>'<button type="button" data-year-action="'+act+'" aria-label="'+s(label+' '+title(id))+'"'+(disabled?' disabled':'')+'>'+icon+'</button>';
        return '<li data-year-id="'+id+'"><span class="path-grip" title="Drag to reorder" aria-hidden="true"><i></i>'+(i+1)+'</span><a class="year-art" href="'+book(id)+'">'+thumb(id)+'</a><div>'+href(book(id),title(id))+
          '<small>'+s(works.get(id).author)+' · '+difficulty+' · '+(ownedEdition.button(id,true)||r.length.pages+(r.length.assumed?" pp assumed":" pp"))+'</small></div>'+
          '<div class="year-finish">'+(r.done?'Finished':fmt(r.hours)+' h left'+(r.progress?' · '+Math.floor(r.progress*100)+'%':''))+
          '<small>'+(!r.done&&a.weeks?'By '+eta:'')+'</small></div><div class="year-move">'+move("up","↑","Move up",!i)+move("down","↓","Move down",i===a.rows.length-1)+move("remove","×","Remove")+'</div></li>';
      }).join("")+'</ol>';
  }
  function view(){
    const route=Number(location.hash.split("/")[3]);
    const y=Number.isInteger(route)&&route>=1900&&route<=9998?route:destination(),p=get(y);
    shelfYear=y;
    return '<section class="year-room" data-year="'+y+'"><div class="year-head"><h2>My reading path</h2><select aria-label="Path year" data-year-select>'+yearOptions(y)+'</select>'+href("#/tracker/shelf","My shelf ↗","from-shelf")+'</div>'+
      settings(p)+'<form class="year-add"><select aria-label="Choose from" name="source"><option value="all">All timed books</option><option value="future">Future reading</option><option value="owned">Owned</option>'+
      Object.entries(data.lists).map(([id,l])=>'<option value="'+s(id)+'">'+s(l.name)+'</option>').join("")+'</select>'+
      '<input aria-label="Find a path book" name="query" placeholder="Title or author" type="search"><select name="work" aria-label="Book for path">'+options("","all",p)+'</select>'+
      '<button class="button">Add to path</button></form><p class="year-msg" role="status"></p><div class="year-results">'+results(y,p)+'</div></section>';
  }
  function mount(body){
    const room=body.querySelector(".year-room"),y=+room.dataset.year;
    const form=room.querySelector(".year-add"),budget=room.querySelector(".year-budget"),msg=room.querySelector(".year-msg");
    function filter(){
      form.elements.work.innerHTML=options(form.elements.query.value,form.elements.source.value,get(y));
    }
    room.querySelector("[data-year-select]").onchange=e=>location.hash="#/tracker/year/"+e.target.value;
    form.elements.query.oninput=filter;
    form.elements.source.onchange=filter;
    function values(){
      const f=budget.elements;
      return {minutes:+f.minutes.value,days:+f.days.value,speed:+f.speed.value,history:f.history.checked,ids:[...get(y).ids]};
    }
    const display=p=>room.querySelector(".year-results").innerHTML=results(y,p);
    room.addEventListener("editionchange",()=>{
      display(budget.checkValidity()?values():get(y));
    });
    budget.oninput=()=>{if(budget.checkValidity()){display(values());msg.textContent="Preview · Save budget to keep these changes.";}};
    async function change(action,id,index){
      if(!budget.reportValidity()||readingSaving)return;
      const p=values(),i=p.ids.indexOf(id);
      if(action==="add"){
        if(!id||i!==-1){msg.textContent="Select another title.";return;}
        p.ids.push(id);
      }else if(i>=0){
        if(action==="drag"){
          if(index===i||index<0||index>=p.ids.length)return;
          p.ids.splice(i,1);
          p.ids.splice(index,0,id);
        }else if(action==="remove")p.ids.splice(i,1);
        else{const j=i+(action==="up"?-1:1);if(p.ids[j])[p.ids[i],p.ids[j]]=[p.ids[j],p.ids[i]];}
      }
      try{
        await save(y,p);
        if(action==="add")form.elements.query.value="";
        filter();display(p);
        msg.textContent=action==="remove"?"Removed from the path. Your reading history is unchanged.":"Path and budget saved.";
        if(action==="drag"){
          const row=room.querySelector('[data-year-id="'+CSS.escape(id)+'"]');
          row?.classList.add("path-placed");
          row?.scrollIntoView({block:"nearest"});
          msg.textContent="Saved at #"+(index+1)+" · "+title(id);
        }
        if(action==="add")form.elements.query.focus({preventScroll:true});
        if(action==="up"||action==="down")room.querySelector('[data-year-id="'+id+'"] [data-year-action="'+action+'"]')?.focus({preventScroll:true});
      }catch(err){msg.textContent=err.message;}
    }
    room.addEventListener("pathmove",e=>{
      const {id,index,revision}=e.detail;
      if(revision!==readingSnapshots.get("tracker").revision){msg.textContent="The path changed. Please reload.";return;}
      change("drag",id,index);
    });
    form.onsubmit=e=>{e.preventDefault();change("add",form.elements.work.value);};
    budget.onsubmit=e=>{e.preventDefault();change("budget","");};
    room.onclick=e=>{
      const btn=e.target.closest("[data-year-action]");
      if(btn)change(btn.dataset.yearAction,btn.closest("li").dataset.yearId);
    };
  }
  return {analyse,get,selected,dock,destination,yearOptions,save,commit,home,refresh,view,mount};
})();

/* Local buttons travel with touch layouts. A desktop layer follows animated hover stacks. */
const coverBacks=(()=>{
  let dialog,layer,session,frame=0,until=0;
  const visible=new Map();
  // Desktop dots are siblings of the main page. Treat them as part of the
  // hovered link and keep the hit area still even mid-transition.
  let held;
  function releaseDot(){
    if(!held)return;
    held.link?.classList.remove("jacket-over");
    held=null;
    schedule(480);
  }
  function holdDot(el){
    releaseDot();
    if(dialog.open)return;
    const link=el.closest("a");
    link?.classList.add("jacket-over");
    held={el,link};
  }
  const compact=matchMedia("(any-pointer:coarse), (max-width:900px)");
  const resize=new ResizeObserver(()=>schedule());
  const bookFor=id=>works.get(id)||readingSnapshots.get("tracker")?.state.holdings?.[id]||readingSnapshots.get("tracker")?.state.future?.[id];
  const control=el=>el.closest(".satellite,.orbit-strip button");
  const inMotion=()=>!matchMedia("(prefers-reduced-motion: reduce)").matches;
  function schedule(ms=0){
    until=Math.max(until,performance.now()+ms);
    if(!frame)frame=requestAnimationFrame(position);
  }
  // A tilted jacket's bounding box includes empty corners. Project inset
  // points from the fitted image into the deck, starting on its exposed edge.
  function galleryCorners(el,rect,inset){
    const card=el.closest(".satellite,.focus-art");
    if(!card?.closest(".fan")||!el.naturalWidth||!rect.width)return [];
    const matrix=new DOMMatrixReadOnly(getComputedStyle(card).transform);
    const fit=Math.min(el.clientWidth/el.naturalWidth,el.clientHeight/el.naturalHeight);
    const gap=inset/Math.hypot(matrix.a,matrix.b);
    const dx=Math.max(0,el.naturalWidth*fit/2-gap)*(Number(card.dataset.slot)<0?-1:1);
    const dy=Math.max(0,el.naturalHeight*fit/2-gap);
    return [[dx,-dy],[-dx,-dy],[dx,dy],[-dx,dy]].map(([x,y])=>[
      rect.left+rect.width/2+matrix.a*x+matrix.c*y,
      rect.top+rect.height/2+matrix.b*x+matrix.d*y
    ]);
  }
  function position(){
    frame=0;
    if(dialog.open)return;
    if(compact.matches){positionLocal();return;}
    const changes=[];
    for(const [el,btn] of visible){
      if(!el.isConnected){leave(el);continue;}
      if(held?.el===el)continue;
      const r=el.getBoundingClientRect();
      let w=r.width,h=r.height;
      if(el.naturalWidth&&getComputedStyle(el).objectFit==="contain"){
        const scale=Math.min(w/el.naturalWidth,h/el.naturalHeight);
        w=el.naturalWidth*scale;h=el.naturalHeight*scale;
      }
      const right=r.left+(r.width+w)/2,top=r.top+(r.height-h)/2;
      const small=w<80,size=w<38?18:small?22:29;
      const offset=small?size*.28:size/2+5,left=right-w;
      let show=false,x=0,y=0;
      const cluster=el.closest(".collection-art");
      const places=[...galleryCorners(el,r,offset),[right-offset,top+offset],[left+offset,top+offset],[right-offset,top+h-offset],[left+offset,top+h-offset]];
      if(cluster){
        const index=Array.from(cluster.children).indexOf(el);
        places.unshift([index===0?left+7:index===1?left+w/2:right-7,top+10]);
      }
      for(const [cx,cy] of places){
        if(w<=8||h<=12||cx<=0||cy<=0||cx>=innerWidth||cy>=innerHeight)continue;
        const hit=document.elementsFromPoint(cx,cy).find(n=>!layer.contains(n));
        if(!hit||!(hit===el||el.contains(hit)||hit===el.parentElement||hit.contains(el)&&hit!==main&&hit!==document.body))continue;
        x=cx-size/2;y=cy-size/2;
        show=true;
        break;
      }
      changes.push([btn,show,x,y,size,small,el]);
    }
    for(const [btn,show,x,y,size,small,el] of changes){
      btn.hidden=!show;
      if(!show)continue;
      btn.style.cssText="left:"+Math.max(0,Math.min(innerWidth-size,x))+"px;top:"+Math.max(0,y)+"px;--dot:"+size+"px";
      btn.classList.toggle("tiny",small);
      btn.classList.toggle("hot",el.matches(":hover")||!!el.closest(".raised,:focus-visible,.card:hover,.pick-art:hover,.plinth:hover"));
    }
    if(performance.now()<until)schedule();
  }
  // Use the nearest non-interactive container. The cover and control share a
  // scroll tree, including horizontal reels. No viewport scroll sampling.
  function localHost(el){
    const link=el.closest("a,button");
    let host=link?.parentElement||el.closest(".folio")?.parentElement||el.parentElement;
    if(host.matches(".moons,.sun"))host=host.parentElement;
    while(getComputedStyle(host).display==="contents")host=host.parentElement;
    if(getComputedStyle(host).position==="static")host.classList.add("jacket-host");
    return host;
  }
  function positionLocal(){
    const changes=[];
    for(const [el,b] of visible){
      if(!el.isConnected||!b.isConnected||held?.el===el)continue;
      const host=b.parentElement;
      const r=el.getBoundingClientRect(),box=host.getBoundingClientRect();
      let w=r.width,h=r.height;
      if(!w||!h||!box.width){changes.push([b]);continue;}
      const style=getComputedStyle(el);
      if(el.naturalWidth&&style.objectFit==="contain"){
        const scale=Math.min(w/el.naturalWidth,h/el.naturalHeight);
        w=el.naturalWidth*scale;
        h=el.naturalHeight*scale;
      }
      const group=el.closest(".collection-art"),index=group&&Array.from(group.children).indexOf(el);
      const size=w<38?18:w<80?22:29;
      const inset=w<80?size*.32:size/2+5;
      const left=r.left-box.left-host.clientLeft+host.scrollLeft+(r.width-w)/2;
      const top=r.top-box.top-host.clientTop+host.scrollTop+(r.height-h)*(style.objectPosition.endsWith("100%")?1:.5);
      const x=group?[9,w/2,w-9][index]??w-inset:w-inset;
      const limit=Math.max(0,host.scrollWidth-size);
      changes.push([b,Math.max(0,Math.min(limit,left+x-size/2)),Math.max(0,top+inset-size/2),size]);
    }
    for(const [b,x,y,size] of changes){
      b.hidden=!size;
      if(size)b.style.cssText="left:"+x+"px;top:"+y+"px;--dot:"+size+"px";
    }
  }
  function leave(el){
    const old=visible.get(el);
    if(!old)return;
    if(held?.el===el)releaseDot();
    resize.unobserve(el);
    old.remove();
    visible.delete(el);
  }
  function enter(el){
    const id=el.dataset.jacket,work=bookFor(id);
    if(!work||visible.has(el))return;
    const local=compact.matches;
    const strip=local&&el.closest(".orbit-strip");
    const b=document.createElement(strip?"span":"button");
    if(strip){
      b.setAttribute("role","button");
      b.tabIndex=0;
      b.onkeydown=e=>{
        if(e.key==="Enter"||e.key===" "){e.preventDefault();b.click();}
      };
    }else b.type="button";
    b.className=local?"jacket-dots bound":"jacket-dots";
    b.dataset.coverOptions=id;
    b.setAttribute("aria-label","Book options for "+work.title);
    b.setAttribute("aria-haspopup","dialog");
    b.title="Turn over · "+work.title;
    b.textContent="•••";b.hidden=true;
    b.onclick=e=>{e.preventDefault();e.stopPropagation();open(el);};
    b.onpointerenter=event=>{if(event.pointerType==="mouse")holdDot(el);};
    b.onpointerleave=event=>{
      if(held?.el===el)releaseDot();
      const c=control(el);
      if(c&&!c.contains(event.relatedTarget instanceof Node?event.relatedTarget:null))clearPreview(c.closest(".cosmos"));
      schedule(440);
    };
    visible.set(el,b);
    if(local){
      localHost(el).append(b);
      resize.observe(el);
    }else layer.append(b);
  }
  function start(){
    if(!localTracker)return;
    layer=document.createElement("div");
    layer.className="jacket-layer";
    dialog=document.createElement("dialog");
    dialog.className="back-page";
    dialog.setAttribute("aria-labelledby","back-title");
    document.body.append(layer,dialog);
    const observer=new IntersectionObserver(entries=>{
      for(const row of entries){
        if(row.isIntersecting&&row.target.isConnected)enter(row.target);
        else leave(row.target);
      }
      schedule();
    },{rootMargin:"300px 0px"});
    compact.addEventListener("change",()=>{
      for(const el of [...visible.keys()]){
        leave(el);
        if(el.isConnected)enter(el);
      }
      schedule();
    });
    function observe(node,add){
      if(node.nodeType!==1)return;
      const images=node.matches("[data-jacket]")?[node]:node.querySelectorAll("[data-jacket]");
      for(const el of images){
        if(add)observer.observe(el);
        else{observer.unobserve(el);leave(el);}
      }
    }
    observe(main,true);
    new MutationObserver(rows=>{
      for(const r of rows){
        for(const n of r.removedNodes)observe(n,false);
        for(const n of r.addedNodes)observe(n,true);
      }
      schedule(100);
    }).observe(main,{subtree:true,childList:true});
    new ResizeObserver(()=>schedule()).observe(main);
    for(const type of ["scroll","resize","load","toggle","focusin","focusout","pointerover","pointerout","transitionrun","animationstart"])
      window.addEventListener(type,e=>{
        if(type==="scroll"||type==="resize")releaseDot();
        if(compact.matches&&["scroll","pointerover","pointerout","focusin","focusout"].includes(type))return;
        schedule(["pointerover","pointerout","transitionrun","animationstart"].includes(e.type)?480:0);
      },{capture:true,passive:true});
    for(const type of ["transitionend","animationend"])main.addEventListener(type,()=>schedule());
    document.addEventListener("keydown",e=>{
      if(dialog.open||!(e.key==="ContextMenu"||e.shiftKey&&e.key==="F10"))return;
      const el=e.target.querySelector?.("[data-jacket]");
      if(el){e.preventDefault();open(el);}
    });
    dialog.addEventListener("close",()=>{schedule(500);session=null;});
    dialog.addEventListener("click",e=>{
      if(e.target.closest("[data-flip-close]")||e.target===dialog&&!dialog.querySelector("form").contains(e.target))dialog.close();
      if(e.target.closest("a"))dialog.close();
    });
    window.addEventListener("hashchange",()=>{if(dialog.open)dialog.close();});
    dialog.addEventListener("change",e=>{
      const f=dialog.querySelector("form");
      if(e.target.name==="list")f.querySelector(".new-list-name").hidden=e.target.value!=="new";
      if(e.target.name==="status"){
        f.querySelector(".back-finish").hidden=e.target.value!=="finished";
        if(e.target.value==="finished"&&!f.elements.finish.value)f.elements.finish.value=localDate();
      }
    });
    dialog.addEventListener("submit",apply);
  }
  function flip(el){
    if(!inMotion())return;
    const a=el.getBoundingClientRect(),b=dialog.getBoundingClientRect();
    const transform="translate("+(a.left+a.width/2-b.left-b.width/2)+"px,"+(a.top+a.height/2-b.top-b.height/2)+"px) scale("+a.width/b.width+","+a.height/b.height+")";
    const timing={duration:440,easing:"cubic-bezier(.2,.65,.25,1)"};
    const front=document.createElement("div");
    front.className="flip-front";
    front.append(el.cloneNode(true));
    dialog.append(front);
    const motion=dialog.animate([{transform:transform+" perspective(1100px) rotateY(0deg)"},
      {transform:"translate(0,0) scale(1) perspective(1100px) rotateY(90deg)",offset:.52},
      {transform:"perspective(1100px) rotateY(0deg)"}],timing);
    front.animate([{opacity:1},{opacity:1,offset:.515},{opacity:0,offset:.52},{opacity:0}],timing);
    motion.finished.catch(()=>{}).finally(()=>front.remove());
  }
  function open(el){
    if(dialog.open)return;
    const id=el.dataset.jacket,work=bookFor(id),manual=!works.has(id);
    if(!work||!readingSnapshots.has("tracker"))return;

    const state=readingSnapshots.get("tracker").state;
    const record=state.books[id],status=record?.status||"unread",hold=state.holdings?.[id]?.status||"";
    const recent=Object.values(record?.reads||{}).at(-1);
    const clubs=!manual&&readingSnapshots.has("club")?clubEntries(id):[];
    const held=manual?["owned","buy"]:Object.keys(holdingLabels);
    const lists=Object.entries(customSnapshot?.state||{}),y=yearPath.selected();
    session={id,manual,record,status,hold,clubs,work,revision:readingSnapshots.get("tracker").revision};
    const option=(value,label,on)=>'<option value="'+s(value)+'"'+(on?" selected":"")+'>'+s(label)+'</option>';
    dialog.innerHTML='<form class="back-face"><div class="back-heading"><div><small>PERSONAL LIBRARY</small><h2 id="back-title">'+s(work.title)+'</h2><p>'+s(work.author)+'</p></div>'+
      '<button type="button" aria-label="Close book options" data-flip-close>×</button></div>'+
      '<div class="back-fields"><label>Ownership<select name="holding">'+held.map(k=>option(k,holdingLabels[k],hold===k)).join("")+'</select></label>'+
      (manual?'<label>Future reading<select name="future">'+option("yes","To read",!!state.future[id])+option("no","Off list",!state.future[id])+'</select></label>':
      '<label>Personal status<select name="status">'+statusOptions(status)+'</select></label>'+
      '<label class="back-finish"'+(status!=="finished"?" hidden":"")+'>Finished on<input type="date" name="finish" value="'+s(status==="finished"?recent?.finish:localDate())+'"></label>'+
      '<label>Rating<select name="rating"><option value="">Unrated</option>'+Array.from({length:41},(_,i)=>option((i+10)/10,((i+10)/10).toFixed(1)+" / 5",recent?.rating===(i+10)/10)).join("")+'</select></label>'+
      clubs.map(({id,year})=>'<label>WC '+year.slice(2)+' status<select name="wc-'+id+'">'+statusOptions(readingSnapshots.get("club").state.books[id]?.status||"unread")+'</select></label>').join(""))+
      '</div>'+
      (!manual&&readingLength(id)?'<label>Add to year path<select name="year"><option value="">Choose year…</option>'+yearPath.yearOptions(y).replace(" selected","")+'</select></label>':'')+
      (customSnapshot?'<label>Add to list<select name="list"><option value="">Choose a list…</option><option value="new">＋ Create list</option>'+
        lists.map(([key,l])=>option(key,l.name+(l.ids.includes(id)?" · Added":""),false)).join("")+'</select></label>'+
        '<label class="new-list-name" hidden>List name<input name="newName" maxlength="80"></label>':'')+
      (!manual?'<label>Quick journal note<textarea name="note" rows="2" maxlength="24000" placeholder="Optional · saved with today’s date"></textarea></label>':'')+
      '<p class="back-message" role="status"></p><div class="back-footer">'+(!manual?href(book(id),"Open book ↗","text-link"):'')+
      '<button class="button" type="submit">Save changes</button></div></form>';
    releaseDot();
    dialog.showModal();
    dialog.scrollTop=0;
    flip(el);
  }
  function changeStatus(state,id,status,rating,finish){
    const record=state.books[id]??=emptyBook(),old=record.status;
    const last=Object.values(record.reads).at(-1);
    const fresh=status!==old&&["reading","finished"].includes(status)&&(!last||last.completed||last.finish);
    const rated=rating!==undefined&&rating!==(last?.rating??null);
    if(fresh||rated||status==="finished"&&finish!==undefined){
      let r=last;
      if(fresh||!r){
        r={start:status==="reading"?localDate():"",finish:"",rating:null,completed:false};
        record.reads[newId()]=r;
      }
      if(rated)r.rating=rating;
      if(status==="finished"){
        r.completed=true;
        r.finish=finish??localDate();
        if(r.start&&r.finish&&r.finish<r.start)throw new Error("Finish date must be on or after the start date.");
      }
    }
    record.status=status;
  }
  async function apply(e){
    e.preventDefault();
    const form=e.target,out=form.querySelector(".back-message"),fields=new FormData(form);
    if(readingSaving){out.textContent="Wait for the current save to finish.";return;}
    const {id,manual,status,hold,clubs,work,record,revision}=session;
    const current=readingSnapshots.get("tracker");
    if(revision!==current.revision){out.textContent="This record changed. Reopen the cover.";return;}
    const tracker=structuredClone(current),state=tracker.state,updates={};
    const submit=form.querySelector("[type=submit]");
    submit.disabled=true;
    readingSaving=true;
    try{
      const h=fields.get("holding"),note=fields.get("note")?.trim();
      if(h!==hold){
        state.holdings??={};
        if(h)state.holdings[id]=manual?{...work,status:h}:{status:h};
        else delete state.holdings[id];
      }
      if(manual){
        if(fields.get("future")==="yes")state.future[id]={title:work.title,author:work.author};
        else delete state.future[id];
      }else{
        const next=fields.get("status"),rating=fields.get("rating")?Number(fields.get("rating")):null;
        const last=Object.values(record?.reads||{}).at(-1);
        if(next!==status||rating!==(last?.rating??null)||next==="finished"&&fields.get("finish")!==(last?.finish||""))
          changeStatus(state,id,next,rating,fields.get("finish"));
        if(note)(state.books[id]??=emptyBook()).journal[newId()]={date:localDate(),text:note};
        for(const entry of clubs){
          const club=readingSnapshots.get("club"),wc=fields.get("wc-"+entry.id);
          if(wc!==(club.state.books[entry.id]?.status||"unread")){
            updates.club??=structuredClone(club);
            changeStatus(updates.club.state,entry.id,wc,undefined,wc==="finished"?localDate():undefined);
          }
        }
        const year=fields.get("year");
        if(year){
          const p=(state.plans??={})[year]??=yearPath.get(year);
          if(!p.ids.includes(id))p.ids.push(id);
        }
      }
      const key=fields.get("list");
      if(key){
        const lists=structuredClone(customSnapshot);
        let list=lists.state[key];
        if(key==="new"){
          const name=fields.get("newName").trim();
          if(!name||Object.values(data.lists).some(l=>normal(l.name)===normal(name)))throw new Error("Enter a new, unique list name.");
          list=lists.state[newId()]={name,ids:[],pending:[]};
        }
        if(manual){
          const line=[work.title,work.author].filter(Boolean).join(" | ");
          if(!list.pending.includes(line))list.pending.push(line);
        }else if(!list.ids.includes(id))list.ids.push(id);
        updates.lists=lists;
      }
      reconcileQueue(state);
      if(JSON.stringify(state)!==JSON.stringify(current.state))updates.tracker=tracker;
      const keys=Object.keys(updates);
      for(const k of keys)checkDocument(k,updates[k].state);
      if(keys.length){
        const saved=browserStorage?await browserRecords(keys,updates):await saveProjectArchive(updates);
        if(saved.lists)useLists(saved.lists);
        for(const k of ["tracker","club"])if(saved[k])readingSnapshots.set(k,saved[k]);
        if(form.isConnected)refresh(id,saved);
      }
      dialog.close();
    }catch(error){out.textContent=error.message||"Unable to save. Reload to try again.";}
    finally{readingSaving=false;submit.disabled=false;}
  }
  function refresh(id,saved){
    refreshMarks();refreshBadges();
    ownedEdition.refreshBook(id);
    for(const el of main.querySelectorAll(".cosmos")){
      const k=el.dataset.centre;
      el.querySelector(".orbit-marks").innerHTML=orbitMarks(el,k);
      clearPreview(el);
    }
    if(!active){
      const orbit=main.querySelector(".discover");
      const old=main.querySelector(".reading-desk");
      const drafts=Array.from(old?.querySelectorAll(".desk-edit[open] form")||[]).map(f=>[f.closest("article").dataset.work,new FormData(f)]);
      old?.remove();
      main.querySelector(".year-strip")?.remove();
      main.querySelector(".landing-shelf")?.remove();
      main.querySelector(".memory-home")?.remove();
      const desk=readingDesk();
      orbit.insertAdjacentHTML("beforebegin",yearPath.home()+(desk||shelfLanding()));
      orbit.insertAdjacentHTML("afterend",(desk?shelfLanding():"")+literaryMemory.home());
      for(const [work,fields] of drafts){
        const article=Array.from(main.querySelectorAll(".desk-row")).find(x=>x.dataset.work===work);
        if(article){
          article.querySelector("details").open=true;
          for(const [k,v] of fields)article.querySelector("form").elements[k].value=v;
        }
      }
    }
    for(const panel of main.querySelectorAll("[data-tracker-tab],#book-log[open] .tracker-body,.club-log [data-tracker-scope=club]")){
      if(panel.closest("#book-log,.club-log")&&(!saved[trackerScope(panel)]||panel.closest("[data-work]").dataset.work!==id&&trackerScope(panel)==="tracker"))continue;
      if(panel.dataset.trackerTab==="year"&&!saved.tracker?.state.plans)continue;
      const drafts=Array.from(panel.querySelectorAll("input,textarea,select")).filter(n=>n.matches("textarea,input:not([type=file],[type=hidden],[type=checkbox])")&&n.value!==n.defaultValue)
        .map(n=>[n.form?.dataset.item,n.name,n.value,n.form?.dataset.readingAction]);
      fillTracker(panel);
      for(const [key,name,value,action] of drafts){
        const target=Array.from(panel.querySelectorAll("form")).find(f=>f.dataset.item===key&&f.dataset.readingAction===action&&f.elements.namedItem(name));
        if(target)target.elements.namedItem(name).value=value;
      }
    }
    if(saved.club){
      const club=main.querySelector("[data-club-year]");
      if(club)updateClub(club,saved.club.state.books);
    }
    if(saved.lists){
      for(const tag of main.querySelectorAll("[data-tag-work]"))tag.outerHTML=tagsFor(works.get(tag.dataset.tagWork));
      if(active==="lists"&&!location.hash.split("/")[2])main.innerHTML=listDirectory();
    }
  }
  return {start,changeStatus,refresh};
})();
