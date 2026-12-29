from django.urls import path
from . import views
urlpatterns=[
    path('',views.atlas),
    path('login/',views.access),
    path('join/',views.access,{'joining':True}),
    path('account/',views.account),
    path('logout/',views.leave),
    path('api/records/',views.records),
    path('api/guide/',views.guide),
    path('<str:name>',views.asset),
]
