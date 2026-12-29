from django.core.management.base import BaseCommand
from server.models import Invitation
class Command(BaseCommand):
    help="Print one new link, usable once within 72 hours."
    def add_arguments(self,parser):
        parser.add_argument("--owner",action="store_true",help="Allow this reader to invite others.")
    def handle(self,*args,**options):
        self.stdout.write(Invitation.issue(owner=options['owner']))
