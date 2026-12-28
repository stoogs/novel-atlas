"use strict";

// Static host. Database names separate Atlas deployments within one origin.
const browserStorage = location.protocol === "https:" || location.protocol === "http:";
const localTracker = browserStorage;
const atlasPath = new URL(".", location.href).pathname;
const atlasDatabase = "novel-atlas-v1:"+atlasPath;
const storageProblem = "This browser couldn’t save your data. Check available space and site storage permissions.";
const scopes = ["tracker","club","lists"];
const initialSnapshot = scope => ({revision:0,state:scope==="lists" ? {} : {schema:1,books:{},future:{}}});

const clubKeys = () => new Set(Object.values(data.club).flat().map(item=>item.id));

function checkDocument(scope, state) {
  const check = ok => { if (!ok) throw new Error("Invalid reading data. Check the backup and try again."); };
  const object = x => x && typeof x==="object" && !Array.isArray(x);
  const fields = (x,keys) => check(object(x) && keys.every(k=>Object.hasOwn(x,k)) && Object.keys(x).length===keys.length);
  const string = (x,n,required=false) => check(typeof x==="string" && x.length<=n && (!required || x.trim()));
  const each = (map,n,visit) => {
    check(object(map) && Object.keys(map).length<=n);
    for (const [id,x] of Object.entries(map)) {
      check(/^[a-f0-9]{32}$/.test(id));
      visit(x,id);
    }
  };
  const date = x => {
    if (x==="") return;
    check(typeof x==="string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !x.startsWith("0000") &&
      Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x);
  };
  const titleFields = item => { string(item.title,300,true); string(item.author,200); };
  if (scope==="lists") {
    const names = new Set();
    each(state,1000,item=>{
      fields(item,["name","ids","pending"]);
      string(item.name,80,true);
      const name = item.name.trim().toLowerCase();
      check(!names.has(name));
      names.add(name);
      check(Array.isArray(item.ids) && Array.isArray(item.pending) && item.ids.length+item.pending.length>0 &&
        item.ids.length+item.pending.length<=1000 && new Set(item.ids).size===item.ids.length);
      item.ids.forEach(id=>check(works.has(id)));
      item.pending.forEach(x=>string(x,450,true));
    });
    return;
  }
  const known = scope==="club" ? clubKeys() : works;
  check(object(state));
  fields(state,["schema","books","future",...(scope==="tracker" && Object.hasOwn(state,"holdings") ? ["holdings"] : [])]);
  check(state.schema===1 && object(state.books));
  for (const [id,record] of Object.entries(state.books)) {
    check(known.has(id));
    fields(record,["status","reads","journal"]);
    check(typeof record.status==="string" && Object.hasOwn(readingStatus,record.status));
    each(record.reads,1000,read=>{
      fields(read,["start","finish","rating","completed"]);
      date(read.start); date(read.finish);
      check(typeof read.completed==="boolean" && (!read.start || !read.finish || read.start<=read.finish));
      check(read.rating===null || (Number.isFinite(read.rating) && read.rating>=1 && read.rating<=5 && Number.isInteger(read.rating*10)));
    });
    each(record.journal,1000,note=>{
      fields(note,["date","text"]);
      check(note.date); date(note.date); string(note.text,24000,true);
    });
  }
  each(state.future,5000,item=>{fields(item,["title","author"]);titleFields(item);});
  if (Object.hasOwn(state,"holdings")) {
    check(object(state.holdings) && Object.keys(state.holdings).length<=known.size+5000);
    for (const [id,item] of Object.entries(state.holdings)) {
      if (known.has(id)) {
        fields(item,["status"]);
        check(["owned","buy","unowned"].includes(item.status));
      } else {
        check(/^[a-f0-9]{32}$/.test(id));
        fields(item,["status","title","author"]);
        titleFields(item); check(["owned","buy"].includes(item.status));
        const future = state.future[id];
        check(!future || (future.title===item.title && future.author===item.author));
      }
    }
  }
}

// Use one transaction for comparing revisions and committing all affected records.
// Resolve after commit so a failed write never produces a "Saved" notice.
function browserRecords(keys,updates=null) {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open(atlasDatabase,1);
    request.onupgradeneeded = ()=>request.result.createObjectStore("records");
    request.onerror = ()=>reject(new Error(storageProblem));
    request.onsuccess = ()=>{
      const db=request.result;
      let tx, failure;
      const results={};
      try {
        tx=db.transaction("records",updates?"readwrite":"readonly");
        tx.oncomplete=()=>resolve(results);
        tx.onabort=()=>reject(failure || new Error(storageProblem));
        const store=tx.objectStore("records");
        for(const key of keys) {
          const read=store.get(key);
          read.onsuccess=()=>{
            const current=read.result || initialSnapshot(key);
            if (!updates) {results[key]=current;return;}
            if (current.revision!==updates[key].revision) {
              failure=new Error("Another tab saved changes. Reload before editing again.");
              tx.abort();
              return;
            }
            results[key]={revision:current.revision+1,state:updates[key].state};
            store.put(results[key],key);
          };
        }
      } catch {
        if (tx) tx.abort();
        reject(new Error(storageProblem));
      } finally {db.close();}
    };
  });
}

async function trackerRequest(scope, options) {
  if (!scopes.includes(scope)) throw new Error("Unknown record type.");
  if (!options) return (await browserRecords([scope]))[scope];
  const update=JSON.parse(options.body);
  checkDocument(scope,update.state);
  return (await browserRecords([scope],{[scope]:update}))[scope];
}

async function exportBrowserRecords() {
  const records = await browserRecords(scopes);
  return {...records.tracker.state, club:records.club.state, lists:records.lists.state};
}

async function importBrowserRecords(backup, personal) {
  const {club,lists,...tracker}=backup;
  checkDocument("tracker",tracker);
  mergeBackup(personal.state,tracker);
  const updates={tracker:personal};
  if (club!==undefined || lists!==undefined) {
    checkDocument("club",club);
    checkDocument("lists",lists);
    const other=await browserRecords(["club","lists"]);
    mergeBackup(other.club.state,club,clubKeys());
    other.lists.state={...lists,...other.lists.state};
    Object.assign(updates,other);
  }
  const keys=Object.keys(updates);
  for (const key of keys) checkDocument(key,updates[key].state);
  const result=await browserRecords(keys,updates);
  if (result.lists) useLists(result.lists);
  if (result.club) readingSnapshots.set("club",result.club);
  return result.tracker;
}
