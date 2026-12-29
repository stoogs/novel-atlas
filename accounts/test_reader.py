"""Disposable end-to-end account checks. Run outside the app with Playwright available."""
import os,sys,subprocess,secrets,socket,time,sqlite3,tempfile,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
app=Path(sys.argv[1]).resolve()
python=Path(sys.argv[2]).absolute()
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    port=sock.getsockname()[1]
url=f'http://127.0.0.1:{port}'
secret=secrets.token_urlsafe(55)
password=secrets.token_urlsafe(23)
note="Atlas private note "+secrets.token_hex(7)
book="/#/book/toni-morrison--beloved"
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
    env=dict(os.environ,ATLAS_ORIGIN=url,ATLAS_SECRET=secret,ATLAS_DATA=temp)
    def manage(*args):
        return subprocess.check_output([python,'manage.py',*args],cwd=app,env=env,text=True).strip()
    manage('migrate','--noinput')
    invite=manage('invite','--owner')
    def start():
        process=subprocess.Popen([python,'-m','gunicorn','--no-control-socket','--bind',f'127.0.0.1:{port}','--workers','2','--threads','2','server.wsgi:application'],cwd=app,env=env)
        for _ in range(60):
            try:
                if urllib.request.urlopen(url+'/login/',timeout=2).status==200:return process
            except OSError:time.sleep(.12)
        process.terminate()
        raise RuntimeError("no response from local reader")
    proc=start()
    b=pw.chromium.launch(executable_path=os.environ.get('CHROM'))
    errors=[]
    def device(width=1280):
        p=b.new_page(viewport={'width':width,'height':850},reduced_motion="reduce")
        p.set_default_timeout(6000)
        p.on("pageerror",lambda e: errors.append(str(e)))
        return p
    def sign(p,username,link=None,valid=True):
        p.goto(link or url+'/login/')
        p.locator('[name=username]').fill(username)
        if link:
            p.locator('[name=password1]').fill(password)
            p.locator('[name=password2]').fill(password)
            p.locator('[name=saved]').check()
        else:p.locator('[name=password]').fill(password)
        p.locator('form button').click()
        if valid:expect(p.locator('.discover')).to_be_visible(timeout=10000)
        else:expect(p.locator('.notice')).to_contain_text('invitation')
    def log(p):
        p.goto(url+book)
        p.locator('button.read-tag').click()
        return p.locator('#book-log')
    def shot(p,key):
        if 'SHOTS' in os.environ:
            p.screenshot(path=str(Path(os.environ["SHOTS"])/(key+'.png')))
    try:
        p=device()
        p.goto(url+'/login/')
        shot(p,'signin')
        assert p.request.get(url+'/api/records/?scope=tracker').status==401
        sign(p,'owner',invite)
        p.goto(url+'/account/')
        p.get_by_role('button',name='Create an invitation').click()
        if not p.locator('#invite').count():print(p.locator('body').inner_text()[:100])
        guest=p.locator('#invite').input_value()
        other=device(390)
        sign(other,'visitor',guest)
        other.goto(url+'/account/')
        expect(other.locator('form button')).to_have_count(1)
        sign(device(),'unused',guest,False)
        print('PASS owner invitation, reader sign-up, rejected reuse, no account API for guests')
        x=log(other)
        x.get_by_label('Journal note').fill(note)
        x.get_by_role('button',name='Add journal entry').click()
        expect(x.locator('.journal-entry')).to_contain_text(note)
        expect(log(p).locator('.journal-entry')).to_have_count(0)
        other.goto(url+'/#/orbit/toni-morrison--beloved')
        other.locator('[data-filter-kind]').select_option('theme')
        other.locator('[data-blend]').click()
        other.locator('[data-favourites]').click()
        other.get_by_label("Favourite name").fill("Private views")
        other.locator('[data-save-combination]').click()
        expect(other.locator('.favourite-feedback')).to_contain_text('Saved')
        db=Path(temp)/"readers.sqlite3"
        with sqlite3.connect(db) as con:
            payloads=con.execute("SELECT scope,body FROM server_record").fetchall()
            assert {r[0] for r in payloads}=={'tracker','favourites'}
            assert con.execute("SELECT password FROM auth_user LIMIT 1").fetchone()[0].startswith('argon2$')
        for v in [password,note,'Private views','toni-morrison--beloved']:
            assert v.encode() not in db.read_bytes()
        print('PASS tracker and favourite filters sealed at rest, Argon2 hashes and separate readers')
        proc.terminate();proc.wait(timeout=12)
        proc=start()
        phone=device(390)
        sign(phone,'visitor')
        expect(phone.locator('[data-filter-kind]')).to_have_value('theme')
        expect(log(phone).locator('.journal-entry')).to_contain_text(note)
        other.goto(url+'/#/orbit/stanislaw-lem--solaris')
        phone.goto(url+'/#/orbit/stanislaw-lem--solaris')
        expect(phone.locator('.save-future')).to_be_visible()
        other.locator('.save-future').click()
        expect(other.locator('.future-added')).to_be_visible()
        phone.locator('.save-future').click()
        expect(phone.locator('.quick-future .tracker-notice')).to_contain_text('Another device')
        phone.reload()
        expect(phone.locator('.future-added')).to_be_visible()
        print('PASS second device, persistence through restart, stale writes blocked, latest shelf on reload')
        def export_journal(page,name):
            page.goto(url+'/#/tracker/all')
            with page.expect_download(timeout=6000) as export:
                page.locator('[data-tracker-export]').click()
            file=Path(temp)/name
            export.value.save_as(file)
            return file
        file=export_journal(phone,'reader.md')
        assert note in file.read_text() and 'Private views' in file.read_text()
        p.goto(url+'/#/tracker/all')
        for _ in range(2):
            p.locator('[data-archive-file]').set_input_files(file)
            p.locator('[data-archive-merge]').click()
            expect(p.locator('.tracker-notice')).to_contain_text('Backup merged')
            p.reload()
        assert export_journal(p,'copy.md').read_bytes()==file.read_bytes()
        assert note.encode() not in db.read_bytes()
        print('PASS explicit Markdown transfer, encrypted restore and idempotent second import')
        phone.goto(url+'/#/tracker/memory')
        expect(phone.locator('.memory-results')).to_contain_text(note)
        record=log(phone)
        record.get_by_label('Read status').select_option('reading')
        record.get_by_role('button',name='Save reading record').click()
        expect(record.locator('.tracker-notice')).to_contain_text('Saved')
        phone.goto(url+'/#/')
        phone.locator('.desk-edit summary').click()
        phone.get_by_label('Current page').fill('87')
        phone.get_by_label('Edition pages').fill('300')
        phone.get_by_role('button',name='Save progress').click()
        expect(phone.locator('.desk-row .tracker-notice')).to_contain_text('Saved')
        other.goto(url+'/#/')
        other.reload()
        expect(other.locator('.desk-pace')).to_contain_text('87 / 300')
        assert note.encode() not in db.read_bytes()
        print('PASS account memory and progress across two devices')
        phone.goto(url+book)
        phone.locator('[data-cover-options="toni-morrison--beloved"]:visible').first.click()
        back=phone.locator('.back-page')
        back.locator('[name=year]').select_option(index=1)
        back.locator('[name=list]').select_option('new')
        back.locator('[name=newName]').fill('Private path')
        back.locator('[name=holding]').select_option('owned')
        back.locator('[type=submit]').click()
        expect(back).not_to_be_visible()
        other.reload()
        expect(other.locator('.year-strip')).to_contain_text('0 / 1 finished')
        other.locator('.year-strip').click()
        expect(other.locator('.year-order')).to_contain_text('Beloved')
        expect(other.locator('.year-add [name=source]')).to_contain_text('Private path')
        assert b'Private path' not in db.read_bytes()
        print('PASS cover changes, custom list and year path persisted across devices')
        phone.goto(url+'/#/tracker/all')
        phone.locator('[data-weekly=confirm]').click()
        expect(phone.locator('.backup-line')).to_contain_text('Confirmed by you')
        phone.goto(url+'/account/')
        phone.get_by_role('button',name='Sign out').click()
        expect(phone.locator('[name=username]')).to_be_visible()
        assert phone.request.get(url+'/api/records/?scope=tracker').status==401
        sign(phone,'owner')
        phone.goto(url+'/#/tracker/all')
        expect(phone.locator('.backup-line')).to_contain_text('No confirmed backup')
        expect(phone.locator('[data-weekly=confirm]')).to_have_count(0)
        phone.goto(url+'/account/')
        phone.get_by_role('button',name='Sign out').click()
        expect(phone.locator('[name=username]')).to_be_visible()
        sign(phone,'visitor')
        phone.goto(url+'/#/tracker/all')
        expect(phone.locator('.backup-line')).to_contain_text('Confirmed by you')
        print('PASS same-browser backup history isolated by account and persistent across sign-in')
        assert not errors,errors
        print('PASS sign out invalidates session, no browser errors')
    finally:
        b.close()
        proc.terminate();proc.wait(timeout=12)
