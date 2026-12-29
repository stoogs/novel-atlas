"use strict";

const readingStatus = {
  unread: "Unread", future: "Want to read", reading: "Reading",
  finished: "Finished", paused: "Paused", stopped: "Stopped",
};
const trackerTabs = {reading:"Current reading", finished:"Completed", future:"Future reading", shelf:"My shelf", shopping:"Shopping list", all:"All records"};
const readingSnapshots = new Map();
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
  const thumbnail = art ? '<img src="'+s(art.asset)+'" alt="">' :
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
  body.innerHTML = personal+club+holdingForm(id,state.holdings?.[id]?.status)+
    '<span class="tracker-notice" aria-live="polite"></span>';
}

function bookLog(id) {
  return '<details id="book-log" class="attachment tracker-book" data-work="'+s(id)+'">'+
    '<summary>Reading log &amp; journal</summary><div class="tracker-body">'+unavailableTracker()+'</div></details>';
}

function trackerPage(tab) {
  return '<section class="wrap tracker-page">'+pageHead("Your reading","Reading tracker")+
    '<nav class="tracker-tabs" aria-label="Reading lists">'+Object.entries(trackerTabs).map(([id,label]) =>
      '<a href="#/tracker/'+id+'"'+(tab === id ? ' aria-current="page"' : '')+'>'+label+'</a>').join("")+
    '</nav>'+(browserStorage ? '<p class="local-note">Saved in this browser profile on this device. Use separate profiles on a shared computer. Export a backup before clearing site data or switching devices.</p>' : '')+
    '<div class="tracker-body" data-tracker-tab="'+tab+'">'+unavailableTracker()+'</div>'+footer()+'</section>';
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
    const withClub = body.dataset.badges && clubEntries(body.dataset.badges).length;
    const club = withClub ? readSnapshot("club").catch(()=>readingSnapshots.delete("club")) : null;
    await readSnapshot(scope);
    if (club) await club;
    if (body.isConnected) {
      fillTracker(body);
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
    readingFields(value)+'<div class="tracker-actions"><button class="button" type="submit">'+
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
  return profile && length ? [profile.difficulty, profile.effort, length.maxHours, -profile.depth] : [Infinity];
}

function compareFuture(a,b) {
  const left = readingOrder(a), right = readingOrder(b);
  for (let i=0; i<left.length && i<right.length; i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return a.title.localeCompare(b.title, "en");
}

function trackerRows(state, tab) {
  const entries = catalogueRows(state,tab);
  if (tab === "future") entries.push(...Object.entries(state.future).map(([id,item]) => ({...item,id})));
  const future = tab === "future";
  entries.sort(future ? compareFuture : (a,b) => a.title.localeCompare(b.title, "en"));
  const empty = {reading:"Your current reading will appear here.", finished:"Your completed books will appear here.",
    future:"Add books you want to read.", all:"Your reading records and book journals will appear here."};
  const guidance = future && entries.some(item => data.readings[item.id])
    ? '<h3>Suggested reading order</h3>'+meta("Starts with easier books, then compares effort and the slower reading estimate. Greater depth breaks ties.")
    : "";
  return entries.length ? guidance+orbitOption(entries.map(x=>x.id),trackerTabs[tab])+'<ol class="tracker-list">'+entries.map((item,index) => {
    const last = Object.values(item.record?.reads || {}).at(-1);
    const tags = [item.record ? readingStatus[item.record.status] : "Added by you",
      !future && holdingLabels[state.holdings?.[item.id]?.status],
      last?.start ? "Started "+last.start : "", last?.finish ? "Finished "+last.finish : "",
      last?.rating ? last.rating.toFixed(1)+" / 5" : ""].filter(Boolean);
    const name = item.record ? href(book(item.id),item.title) : s(item.title);
    const profile = data.readings[item.id], length = readingLength(item.id);
    const basis = !future ? "" : profile && length
      ? meta([scoreLabel("difficulty",profile.difficulty),scoreLabel("effort",profile.effort),
              durationText(length),scoreLabel("depth",profile.depth)].join(" · "))
      : meta("Reading estimate open");
    const number = future && profile && length ? '<span class="future-rank">'+(index+1)+'.</span> ' : '';
    const jacket = data.covers[item.id];
    const thumbnail = jacket ? '<a href="'+book(item.id)+'" tabindex="-1" aria-hidden="true"><img class="record-art" src="'+jacket.asset+'" alt=""></a>' : '';
    return '<li>'+thumbnail+'<div class="record-copy"><h3>'+number+name+'</h3><div class="metadata">'+(item.record ? byline(works.get(item.id)) : s(item.author))+
      ' · '+s(tags.join(" · "))+'</div>'+basis+(item.record ? tagsFor(works.get(item.id)) : "")+'</div>'+
      (future ? holdingForm(item.id,state.holdings?.[item.id]?.status) : '')+
      (tab === "future" ? '<form data-reading-action="remove-future" data-item="'+s(item.id)+'">'+
        '<button class="button outline" type="submit" aria-label="Remove '+s(item.title)+' from future reading">Remove</button></form>' : '')+
      '</li>';
  }).join("")+'</ol>' : '<p class="tracker-empty">'+empty[tab]+'</p>';
}

function shelfRows(state, tab) {
  const shopping = tab==="shopping";
  const holdings = Object.entries(state.holdings || {}).filter(([,entry]) =>
    entry.status === (shopping ? "buy" : "owned"));
  const ordered = holdings.map(([id,entry]) => ({id,work:works.get(id) || entry}))
    .sort((a,b)=>a.work.title.localeCompare(b.work.title,"en"));
  const cards = ordered.map(({id,work})=>{
      const known = works.has(id);
      const art = known ? '<a href="'+book(id)+'" tabindex="-1" aria-hidden="true">'+folio(id)+'</a>' :
        '<div class="manual-spine" aria-hidden="true">'+s(work.title.slice(0,80))+'</div>';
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
    '<form data-reading-action="'+(future ? "manual" : action)+'"><h3>Add another title</h3>'+
    '<label>Title<input name="title" maxlength="300" required></label>'+
    '<label><span>Author <span class="small">(optional)</span></span><input name="author" maxlength="200"></label>'+
    '<button class="button" type="submit">Add title</button></form></div>';
}

function fillTracker(body) {
  body.dataset.loaded = "true";
  const work = body.closest("[data-work]")?.dataset.work;
  const state = readingSnapshots.get(trackerScope(body)).state;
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
  } else {
    const tab = body.dataset.trackerTab;
    const personal = tab==="shelf" || tab==="shopping";
    body.innerHTML = trackerNotice()+readingArchive.controls()+(personal ? shelfRows(state,tab) : trackerRows(state,tab))+
      (personal || tab==="future" ? futureForms(tab) : '');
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

function manualTitle(state, fields) {
  const title = fields.get("title").trim(), author = fields.get("author").trim();
  if (!title) throw new Error("Enter a title.");
  const same = Object.entries({...state.holdings,...state.future}).find(([,entry])=>
    entry.title && entry.title.toLowerCase()===title.toLowerCase() && entry.author.toLowerCase()===author.toLowerCase());
  return same ? [same[0], {title:same[1].title, author:same[1].author}] : [newId(), {title,author}];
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
      const [key,detail] = fields.has("work") ? [fields.get("work"),{}] : manualTitle(state,fields);
      const status = form.closest("[data-tracker-tab]").dataset.trackerTab==="shopping" ? "buy" : "owned";
      if (state.holdings?.[key]?.status==="owned" && status==="buy")
        throw new Error("You already own this book. It’s on My shelf.");
      (state.holdings ??= {})[key] = {...detail,status};
      break;
    }
    case "hold": {
      const status = submitter?.value ?? fields.get("holding");
      state.holdings ??= {};
      if (!status) delete state.holdings[id];
      else state.holdings[id] = {...(state.holdings[id] || state.future[id]),status};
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
      if (id || start || finish || rating || completed || !fields.has("status")) {
        record.reads[id || newId()] = {start,finish,rating,completed};
      }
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
    case "manual": {
      const [key,item] = manualTitle(state,fields);
      state.future[key] = item;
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
    await applyReadingAction(state,form,submitter);
    const saved = await trackerRequest(scope,{
      method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({revision,state}),
    });
    readingSnapshots.set(scope,saved);
    refreshMarks();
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
    return {...item, rank:index+1, done, status:record?.status || "unread"};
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
    (item.scope?' · '+s(item.scope):'')+'</div>'+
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
  const item = list[index];
  const guideLink = item.guide ? href(book(item.guide),
    "Read the full guide →", "button") : "";
  const facts = '<div class="solo-facts">'+meta([item.scope,'About '+item.roundedPages+' pages',durationText(item)].filter(Boolean).join(' · '))+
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
  const link=(id,item=works.get(id))=>"["+text(item.title)+"]("+bookRoot+(item.year?"club/"+item.year+"/":"book/")+id+")";
  const field=(label,value)=>"- **"+label+"** "+text(value);
  const yes=flag=>flag?"Yes":"No";
  const valueOf=(labels,value)=>Object.keys(labels).find(key=>labels[key]===value);
  const noteText=line=>line.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll("![","&#33;[").replaceAll("\r","&#13;");
  const notePlain=line=>line.replaceAll("&#13;","\r").replaceAll("&#33;[","![").replaceAll("&lt;","<").replaceAll("&amp;","&");
  const manualKeys=state=>new Set([...Object.keys(state.future),...Object.keys(state.holdings||{}).filter(id=>!works.has(id))]);
  const allKeys=state=>new Set([...Object.keys(state.books),...Object.keys(state.holdings||{}).filter(id=>works.has(id))]);
  const empty=()=>({schema:1,books:{},future:{}});
  function format({tracker,club,lists,favourites}){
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
      if(tracker.books[id])record(tracker.books[id]);
    }
    section(1);
    for(const id of manualKeys(tracker)){
      const hold=tracker.holdings?.[id], item=tracker.future[id]||hold;
      entry(text(item.title));
      if(item.author)add("Author",item.author);
      add("Future reading",yes(!!tracker.future[id]));
      if(hold)add("Shelf",holdingLabels[hold.status]);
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
      const marker="]("+bookRoot;
      const pos=line.lastIndexOf(marker);
      require(line.startsWith("[")&&pos>0&&line.endsWith(")"));
      const path=line.slice(pos+marker.length,-1);
      const id=path.split("/").at(-1);
      const w=wc?clubs.get(id):works.get(id);
      require(w&&path===(wc?"club/"+w.year+"/":"book/")+id);
      return id;
    }
    const titleLine=()=>{const value=take().slice(4);require(value.trim());return value;};
    function record(){
      const result={status:choice(readingStatus,"Status"),reads:{},journal:{}};
      while(peek().startsWith("#### ")){
        const line=take();
        if(/^#### Reading [1-9]\d*$/.test(line)){
          const start=get("Started",""),finish=get("Finished",""),completed=bool("Completed");
          const rating=get("Rating","");
          require(!rating||/^[1-5](?:\.\d)? \/ 5$/.test(rating));
          result.reads[newId()]={start,finish,completed,rating:rating?Number(rating.split(" ")[0]):null};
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
          if(has("Status"))tracker.books[id]=record();
          require(tracker.books[id]||tracker.holdings?.[id]);
        }else if(n===1){
          const item={title:plain(name),author:get("Author","")},id=newId();
          if(bool("Future reading"))tracker.future[id]=item;
          if(has("Shelf"))(tracker.holdings??={})[id]={...item,status:choice(holdingLabels,"Shelf")};
          require(tracker.future[id]||tracker.holdings?.[id]);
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
          require(rules.length&&guideIds.includes(id)&&plain(name).length<=60);
          writeRows(settings,rules);
          favourites.push({id,name:plain(name),settings});
        }
      }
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
        const add=missing(Object.values(record[field]),Object.values(present[field]),signature);
        present[field]={...Object.fromEntries(add.map(value=>[newId(),value])),...present[field]};
      }
    }
    for(const [id,hold] of Object.entries(imported.holdings||{})){
      if(works.has(id))(state.holdings??={})[id]??=hold;
    }
    const available=new Map();
    const key=item=>JSON.stringify([item.title.trim().toLowerCase(),item.author.trim().toLowerCase()]);
    for(const id of manualKeys(state)){
      const k=key(state.future[id]||state.holdings[id]);
      if(!available.has(k))available.set(k,[]);
      available.get(k).push(id);
    }
    for(const id of manualKeys(imported)){
      const hold=imported.holdings?.[id], item=imported.future[id]||hold;
      const match=available.get(key(item))?.shift()||newId();
      const {title,author}=state.future[match]||state.holdings?.[match]||item;
      if(imported.future[id])state.future[match]??={title,author};
      if(hold)(state.holdings??={})[match]??={title,author,status:hold.status};
    }
  }
  function combine(current,incoming){
    mergeEntries(current.tracker,incoming.tracker);
    mergeEntries(current.club,incoming.club);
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
      count(doc.favourites.length,"favourite filter")].join(" · ");
  }
  async function restore(file){
    const {stores,document:current,fav}=await snapshot();
    const previous=Object.fromEntries(Object.entries(stores).map(([k,v])=>[k,JSON.stringify(v.state)]));
    if(file.legacy){
      const {club,lists,...tracker}=file.legacy;
      checkDocument("tracker",tracker);
      mergeBackup(current.tracker,tracker);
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
    body.querySelector(".tracker-notice").textContent="";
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
      body.querySelector(".tracker-notice").textContent=error.message;
    }
  });
  document.addEventListener("click",async event=>{
    const button=event.target.closest(".archive-bar button");
    if(!button||button.hasAttribute("data-weekly"))return;
    const body=button.closest(".tracker-body"),box=preview(body);
    const notice=body.querySelector(".tracker-notice");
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
          body.querySelector(".tracker-notice").textContent=message;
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
    return [...readingSnapshots.values()].some(({state:r})=>any(r.books)||any(r.future)||any(r.holdings))||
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
      '<a href="#/tracker/all">Open backups →</a> '+action("later","Remind me tomorrow");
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
