import os
from pathlib import Path
from datetime import timedelta
from urllib.parse import urlparse
from django.core.exceptions import ImproperlyConfigured

BASE = Path(__file__).resolve().parent.parent
ORIGIN = os.environ.get('ATLAS_ORIGIN', 'http://127.0.0.1:8790').rstrip('/')
origin = urlparse(ORIGIN)
LOCAL = origin.hostname in {'localhost','127.0.0.1'} and origin.scheme == 'http'
if not origin.hostname or origin.username or origin.path or origin.query or origin.fragment or (not LOCAL and origin.scheme!='https'):
    raise ImproperlyConfigured("Set ATLAS_ORIGIN to your public HTTPS origin.")
SECRET_KEY = os.environ.get('ATLAS_SECRET','')
if len(SECRET_KEY)<50:
    raise ImproperlyConfigured("Set a random, private ATLAS_SECRET of at least 50 characters.")
ALLOWED_HOSTS = [origin.hostname]
DEBUG = False
ROOT_URLCONF = 'server.urls'
INSTALLED_APPS = ['django.contrib.auth','django.contrib.contenttypes','django.contrib.sessions','axes','server']
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'server.views.Privacy',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'axes.middleware.AxesMiddleware',
]
TEMPLATES = [dict(BACKEND='django.template.backends.django.DjangoTemplates',DIRS=[BASE/'templates'],
                  OPTIONS={'context_processors':['django.contrib.auth.context_processors.auth']})]
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
DATA = Path(os.environ.get("ATLAS_DATA",BASE/'private')).resolve()
if DATA == BASE/'public' or BASE/'public' in DATA.parents:
    raise ImproperlyConfigured("Private data cannot be in public assets.")
DATA.mkdir(exist_ok=True,parents=True,mode=0o700)
DATABASES = {'default':{'ENGINE':'django.db.backends.sqlite3','NAME':DATA/'readers.sqlite3',
                        'OPTIONS':{'timeout':10,'transaction_mode':'IMMEDIATE'}}}
AUTHENTICATION_BACKENDS=['axes.backends.AxesStandaloneBackend','django.contrib.auth.backends.ModelBackend']
AXES_FAILURE_LIMIT=6
AXES_COOLOFF_TIME=timedelta(minutes=15)
AXES_LOCKOUT_PARAMETERS=['username','ip_address']
AXES_RESET_ON_SUCCESS=True
AXES_ENABLE_ACCESS_LOG=False
AXES_CLIENT_IP_CALLABLE='server.views.client_ip'
PASSWORD_HASHERS=['django.contrib.auth.hashers.Argon2PasswordHasher']
AUTH_PASSWORD_VALIDATORS=[
    {'NAME':'django.contrib.auth.password_validation.MinimumLengthValidator','OPTIONS':{'min_length':15}},
    {'NAME':'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME':'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
]
LOGIN_URL='/login/'
LOGIN_REDIRECT_URL='/'
LOGOUT_REDIRECT_URL='/login/'
SESSION_COOKIE_AGE=60*60*24*7
SESSION_COOKIE_HTTPONLY=True
SESSION_COOKIE_SAMESITE='Lax'
SESSION_COOKIE_SECURE=CSRF_COOKIE_SECURE=SECURE_SSL_REDIRECT=not LOCAL
SESSION_COOKIE_NAME='atlas_session' if LOCAL else '__Host-atlas_session'
CSRF_USE_SESSIONS=True
SECURE_REFERRER_POLICY='same-origin'
SECURE_HSTS_SECONDS=0 if LOCAL else 86400
DATA_UPLOAD_MAX_MEMORY_SIZE=33*1024*1024
USE_TZ=True
if not LOCAL:
    SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO','https')
