from django.urls import path

from . import views

urlpatterns = [
    path("status/", views.status_view),
    path("sync/coverage/", views.sync_coverage),
    path("sync/", views.trigger_sync),
    path("sync/stop/", views.stop_sync),
    path("levels-export/", views.trigger_levels_export),
    path("levels-export/mapping/", views.levels_export_mapping),
    path("api-config/", views.api_config),
    path("branding/", views.branding_config),
    path("admins/", views.admins),
    path("admins/<int:user_id>/", views.admin_detail),
]
