import hashlib
import secrets
from datetime import timedelta
from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone
from django.conf import settings

class Invitation(models.Model):
    digest=models.CharField(max_length=64,unique=True)
    expires=models.DateTimeField()
    owner=models.BooleanField(default=False)

    @staticmethod
    def fingerprint(token):
        return hashlib.sha256(token.encode()).hexdigest()

    @classmethod
    def issue(cls,owner=False):
        token=secrets.token_urlsafe(32)
        cls.objects.filter(expires__lte=timezone.now()).delete()
        cls.objects.create(digest=cls.fingerprint(token),owner=owner,expires=timezone.now()+timedelta(hours=72))
        return settings.ORIGIN+'/join/#'+token

class Record(models.Model):
    reader=models.ForeignKey(User,on_delete=models.CASCADE)
    scope=models.CharField(max_length=16)
    revision=models.PositiveBigIntegerField(default=0)
    body=models.JSONField()
    class Meta:
        constraints=[models.UniqueConstraint(fields=['reader','scope'],name='reader_scope')]

class ReaderSalt(models.Model):
    reader=models.OneToOneField(User,on_delete=models.CASCADE)
    salt=models.CharField(max_length=64)
