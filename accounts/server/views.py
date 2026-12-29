import json
import re
import secrets
from django import forms
from django.conf import settings
from django.contrib.auth import login, logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import AuthenticationForm, UserCreationForm
from django.contrib.auth.models import User
from django.db import IntegrityError, transaction
from django.http import FileResponse, Http404, JsonResponse, HttpResponse
from django.middleware.csrf import get_token
from django.shortcuts import render, redirect
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.views.decorators.http import require_http_methods, require_POST
from .models import Invitation, Record, ReaderSalt
from . import guide_service

@require_POST
def guide(request):
    vault=request.headers.get("X-Atlas-Vault")
    if not request.user.is_authenticated or not vault or request.session.get("vault")!=vault:
        return fail("Sign in again before continuing.",401)
    if request.content_type!="application/json" or len(request.body)>4096:
        return fail("Only book details are accepted.")
    try:
        return JsonResponse(guide_service.generate(json.loads(request.body),request.user.pk))
    except ValueError as exc:
        return fail(str(exc))


def client_ip(request):
    if settings.LOCAL:
        return request.META.get('REMOTE_ADDR')
    return request.headers.get('X-Real-IP') or request.META.get('REMOTE_ADDR')

class Privacy:
    def __init__(self,get_response):
        self.next=get_response
    def __call__(self,request):
        response=self.next(request)
        response['Content-Security-Policy']=("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self' https://openlibrary.org https://itunes.apple.com https://covers.openlibrary.org https://archive.org https://*.archive.org")
        if 'Cache-Control' not in response:
            response['Cache-Control']='no-store, private'
        return response

class Registration(UserCreationForm):
    username=forms.RegexField(regex=r'^[a-z0-9][a-z0-9_.-]{2,31}\Z',max_length=32,
        error_messages={'invalid':'Use 3–32 letters, numbers, dots, underscores or hyphens.'})
    saved=forms.BooleanField(required=True)
    class Meta:
        model=User
        fields=('username',)

def fail(message,status=400):
    return JsonResponse({'error':message},status=status)

@require_http_methods(['GET','POST'])
def access(request,joining=False):
    if request.method=='GET':
        return render(request,'access.html',{'joining':joining})
    fields=request.POST.copy()
    fields['username']=fields.get('username','').strip().lower()
    if joining:
        digest=Invitation.fingerprint(fields.get('invitation',''))
        problem="This invitation has expired or was used. Ask for a new link."
        if not Invitation.objects.filter(digest=digest,expires__gt=timezone.now()).exists():
            return fail(problem)
        form=Registration(fields)
        if not form.is_valid():
            return fail(' '.join(str(msg) for errors in form.errors.values() for msg in errors))
        user=form.save(commit=False)
        try:
            with transaction.atomic():
                invite=Invitation.objects.filter(digest=digest,expires__gt=timezone.now()).first()
                if not invite:
                    return fail(problem)
                invite.delete()
                user.is_staff=invite.owner
                user.save()
                ReaderSalt.objects.create(reader=user,salt=secrets.token_urlsafe(32))
        except IntegrityError:
            return fail('Choose a different username.')
    else:
        form=AuthenticationForm(request,data=fields)
        if not form.is_valid():
            return fail("Check your username and password.",403)
        user=form.get_user()
    login(request,user,backend='django.contrib.auth.backends.ModelBackend')
    request.session['vault']=secrets.token_urlsafe(22)
    return JsonResponse({'vault':request.session['vault'],'salt':user.readersalt.salt})

@login_required
def atlas(request):
    backup=salted_hmac("atlas-weekly",request.user.readersalt.salt).hexdigest()
    return render(request,'reader.html',{'backup':backup,'vault':request.session.get('vault',''),'token':get_token(request),'guide_enabled':'yes' if guide_service.enabled() else 'no'})

@login_required
@require_http_methods(['GET','POST'])
def account(request):
    link=None
    if request.method=='POST':
        if not request.user.is_staff:
            return HttpResponse(status=403)
        link=Invitation.issue()
    return render(request,'account.html',{'link':link})

@require_POST
def leave(request):
    logout(request)
    return redirect('/login/')

SCOPES={'tracker','club','lists','favourites'}
class Stale(Exception):
    pass

@require_http_methods(['GET','PUT'])
def records(request):
    vault=request.headers.get('X-Atlas-Vault')
    if not request.user.is_authenticated or not vault or request.session.get('vault')!=vault:
        return fail('Sign in again before continuing.',401)
    if request.method=='GET':
        keys=set(request.GET.getlist('scope'))
        if not keys or not keys<=SCOPES:
            return fail('Unknown shelf.')
        rows=Record.objects.filter(reader=request.user,scope__in=keys)
        return JsonResponse({row.scope:{'revision':row.revision,'body':row.body} for row in rows})
    if request.content_type!='application/json':
        return fail('Expected JSON.')
    try:
        updates=json.loads(request.body)
        if not isinstance(updates,dict) or not updates or not set(updates)<=SCOPES:
            raise ValueError()
        for row in updates.values():
            if not isinstance(row,dict) or set(row)!={'revision','body'}:
                raise ValueError()
            rev=row['revision']
            if type(rev)!=int or not 0<=rev<2**53-1:
                raise ValueError()
            body=row['body']
            if not isinstance(body,str) or not 40<=len(body)<=12*1024*1024 or not re.fullmatch('[a-zA-Z0-9+/=]+',body):
                raise ValueError()
    except (ValueError,RecursionError):
        return fail('Invalid reading update.')
    try:
        with transaction.atomic():
            for key,row in updates.items():
                current=Record.objects.filter(reader=request.user,scope=key)
                rev=row['revision']
                if rev==0:
                    if current.exists():
                        raise Stale()
                    Record.objects.create(reader=request.user,scope=key,revision=1,body=row['body'])
                elif not current.filter(revision=rev).update(body=row['body'],revision=rev+1):
                    raise Stale()
    except (Stale,IntegrityError):
        return fail('Another device saved changes. Copy any draft, then reload before editing again.',409)
    return JsonResponse({'saved':True})

def asset(request,name):
    if not re.fullmatch(r'[a-zA-Z0-9._-]+\.(?:jpg|webp|png|woff2|js|css)',name):
        raise Http404
    file=settings.BASE/'public'/name
    if not file.is_file() or file.is_symlink():
        raise Http404
    response=FileResponse(file.open('rb'))
    response['Cache-Control']='public, max-age=86400' if file.suffix in ('.jpg','.webp','.woff2') else 'no-cache'
    return response
