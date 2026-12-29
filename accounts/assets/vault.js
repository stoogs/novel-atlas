// The server sees a revision and a sealed payload for each reader and scope.
const vault=document.body.dataset.vault;
const sessionKey="atlas-key:"+vault;
const decode64=value=>Uint8Array.from(atob(value),ch=>ch.charCodeAt(0));
function encode64(data){
  let binary="";
  for(let i=0;i<data.length;i+=16384)binary+=String.fromCharCode(...data.subarray(i,i+16384));
  return btoa(binary);
}
function lockShelf(){
  sessionStorage.clear();
  document.body.replaceChildren();
  location.replace("/login/");
}
if("BroadcastChannel" in window)new BroadcastChannel("atlas-session").onmessage=lockShelf;
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
const rawKey=sessionStorage.getItem(sessionKey);
if(!rawKey)lockShelf();
const readingKey=rawKey?crypto.subtle.importKey("raw",decode64(rawKey),"AES-GCM",false,["encrypt","decrypt"]):null;
function algorithm(scope,revision,iv){
  return {name:"AES-GCM",iv,additionalData:new TextEncoder().encode("novel-atlas-v1/"+scope+"/"+revision)};
}
async function seal(scope,revision,state){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=new TextEncoder().encode(JSON.stringify(state));
  const encrypted=await crypto.subtle.encrypt(algorithm(scope,revision,iv),await readingKey,bytes);
  const out=new Uint8Array(iv.length+encrypted.byteLength);
  out.set(iv);
  out.set(new Uint8Array(encrypted),iv.length);
  return encode64(out);
}
async function openRecord(scope,row){
  const bytes=decode64(row.body);
  const payload=await crypto.subtle.decrypt(algorithm(scope,row.revision,bytes.subarray(0,12)),await readingKey,bytes.subarray(12));
  const state=JSON.parse(new TextDecoder().decode(payload));
  if(scope!=="favourites")checkDocument(scope,state);
  return {revision:row.revision,state};
}
async function browserRecords(keys,updates=null){
  if(!readingKey)throw new Error("Sign in again.");
  const headers={"X-Atlas-Vault":vault,"X-CSRFToken":document.body.dataset.token,"Content-Type":"application/json"};
  const body={};
  if(updates)for(const key of keys){
    const row=updates[key];
    body[key]={revision:row.revision,body:await seal(key,row.revision+1,row.state)};
  }
  const query=new URLSearchParams(keys.map(key=>["scope",key]));
  const res=await fetch("/api/records/?"+query,{headers,method:updates?"PUT":"GET",body:updates?JSON.stringify(body):undefined,cache:"no-store"});
  if(res.status===401){lockShelf();throw new Error("Sign in again.");}
  if(!res.ok)throw new Error(res.status===409?"Another device saved changes. Copy your draft and reload.":"Could not access your saved records. Check the connection and reload.");
  const rows=await res.json(), out={};
  for(const key of keys){
    if(updates)out[key]={revision:updates[key].revision+1,state:updates[key].state};
    else if(rows[key])out[key]=await openRecord(key,rows[key]);
    else out[key]=key==="favourites"?{revision:0,state:{items:[],active:null}}:initialSnapshot(key);
  }
  return out;
}
let preferences=null;
async function savePreferences(state){
  if(!preferences)return false;
  try{
    const result=await browserRecords(["favourites"],{favourites:{revision:preferences.revision,state}});
    preferences=result.favourites;
    return true;
  }catch{return false;}
}

const accountArchive={accept(snapshot){preferences=snapshot;}};

async function researchBook({title,author,isbn}){
  const headers={"Content-Type":"application/json"};
  if(document.body.dataset.vault){
    headers["X-Atlas-Vault"]=document.body.dataset.vault;
    headers["X-CSRFToken"]=document.body.dataset.token;
  }
  const response=await fetch("/api/guide/",{method:"POST",headers,body:JSON.stringify({title,author,isbn})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Guide unavailable. Use the research brief instead.");
  return result.text;
}
