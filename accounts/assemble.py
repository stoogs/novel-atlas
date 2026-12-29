"""Build the account variant from the same public catalogue used on Pages."""
import json
import shutil
import sys
from pathlib import Path
src=Path(sys.argv[1])
out=Path(sys.argv[2])
out.mkdir(exist_ok=True,parents=True)
base=Path(__file__).parent
public=out/'public'
public.mkdir(exist_ok=True)
for path in ('server','templates'):
    shutil.copytree(base/path,out/path,dirs_exist_ok=True,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
shutil.copy2(base/'manage.py',out)
data=json.loads((src/'data.js').read_text().removeprefix('window.ATLAS = ').removesuffix(';\n'))
assets={art['asset'] for art in data['covers'].values()}
assert len(data['guides'])==416 and all(Path(name).name==name for name in assets)
for name in assets|{'Regular.woff2','Italic.woff2','OFL','data.js'}:
    shutil.copyfile(src/name,public/name)
for name in ('access.js','account.css'):
    shutil.copyfile(base/'assets'/name,public/name)

def replace(text,old,new):
    if old not in text:
        raise RuntimeError('Unexpected Atlas bundle. Missing '+old[:60])
    return text.replace(old,new)

index=(src/'index.html').read_text()
index='\n'.join(line for line in index.splitlines() if 'Content-Security-Policy' not in line)
index=replace(index,'<body>','<body data-vault="{{ vault }}" data-token="{{ token }}">')
index=replace(index,'</nav>','<a class="account-link" href="/account/">Account</a></nav>')
(out/'templates/reader.html').write_text(index)
css=(src/'atlas.css').read_text()+"""
.top nav .account-link{color:var(--mint)}
.top nav{flex-wrap:wrap}
@media(min-width:901px){.top nav{column-gap:clamp(7px,.92vw,18px)}}
"""
(public/'atlas.css').write_text(css)
storage=(src/'storage.js').read_text()
storage=storage[:storage.index('// Use one transaction')]+(base/'assets/vault.js').read_text()+storage[storage.index('async function trackerRequest'):]
(public/'storage.js').write_text(storage)
tracker=(src/'tracker.js').read_text()
tracker=replace(tracker,'Saved in this browser profile on this device. Use separate profiles on a shared computer. Export a backup before clearing site data or switching devices.',
                'Saved to your account. Reload on another device to see changes. Keep exported backups private.')
tracker=replace(tracker,'Saved in this browser.','Saved to your account.')
tracker=replace(tracker,'Backup merged in this browser.','Backup merged into your account.')
(public/'tracker.js').write_text(tracker)
connections=(src/'connections.js').read_text()
connections=replace(connections,'async function startAtlas(){','''async function startAtlas(){
  try{
    preferences=(await browserRecords(["favourites"])).favourites;
  }catch{
    if(readingKey)main.innerHTML='<section class="wrap"><h1>Could not open your shelf</h1><a href="/login/">Sign in again</a></section>';
    return;
  }''')
(public/'connections.js').write_text(connections)
app=(src/'atlas.js').read_text()
app=replace(app,'JSON.parse(localStorage.getItem(favouriteKey))','structuredClone(preferences?.state)')
app=replace(app,'try{localStorage.setItem(favouriteKey,JSON.stringify(state));return true;}catch{return false;}','return savePreferences(state);')
app=replace(app,'function saveChoice(el,button)','async function saveChoice(el,button)')
app=replace(app,'if(!writeFavourites(state))','if(!await writeFavourites(state))')
app=replace(app,'Check your browser’s storage settings.','Reload to check for changes from another device.')
app=app.replace('in this browser.','in your account.').replace('localStorage','sessionStorage')
(public/'atlas.js').write_text(app)
print('Assembled account reader with',len(assets),'cover assets')
