#!/bin/sh
set -eu
umask 077
python manage.py migrate --noinput
python manage.py check
exec gunicorn server.wsgi:application --no-control-socket --bind 0.0.0.0:8000 --workers 2 --threads 2 --timeout 90 --limit-request-line 4094
