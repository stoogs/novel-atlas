"use strict";
const form=document.querySelector("#access");
if(form){
  const button=form.querySelector("button");
  const notice=form.querySelector(".notice");
  const invitation=form.elements.invitation;
  if(invitation)invitation.value=location.hash.slice(1);
  if(!crypto.subtle)notice.textContent="A secure connection is needed to sign in.";
  else if(invitation&&!invitation.value)notice.textContent="Open your complete invitation link.";
  else button.disabled=false;
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(button.disabled)return;
    const fields=new FormData(form);
    const enc=new TextEncoder();
    button.disabled=true;
    notice.textContent="Opening your shelf…";
    try{
      sessionStorage.setItem("atlas-test","1");
      sessionStorage.removeItem("atlas-test");
      const response=await fetch(location.pathname,{method:"POST",body:fields});
      if(response.status===429)throw new Error("Too many tries. Wait 15 minutes before trying again.");
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||"Sign-in failed.");
      const secret=await crypto.subtle.importKey("raw",enc.encode(fields.get("password")||fields.get("password1")),"PBKDF2",false,["deriveBits"]);
      const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt:enc.encode(result.salt)},secret,256);
      sessionStorage.clear();
      sessionStorage.setItem("atlas-key:"+result.vault,btoa(String.fromCharCode(...new Uint8Array(bits))));
      location.replace("/");
    }catch(error){
      notice.textContent=error instanceof SyntaxError?"Please reload and try again.":error.message;
      button.disabled=false;
    }
  });
}
document.querySelector("#copy")?.addEventListener("click",async event=>{
  const input=document.querySelector("#invite");
  input.select();
  try{await navigator.clipboard.writeText(input.value);event.target.textContent="Copied";}catch{input.focus();}
});
document.querySelector('form[action="/logout/"]')?.addEventListener("submit",()=>{
  sessionStorage.clear();
  if("BroadcastChannel" in window)new BroadcastChannel("atlas-session").postMessage("logout");
});
window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
