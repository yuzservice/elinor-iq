from django.urls import path

from . import views

urlpatterns = [
    path("layout/", views.layout),
    path("slots/<int:slot_id>/", views.slot_product),
    path("products/", views.products),
    path("commission/", views.commission),
    path("commission/lines/", views.commission_lines),
    path("commission/lines/<int:line_id>/", views.commission_line_detail),
    path("commission/staff/", views.commission_staff),
    path("commission/staff/<int:staff_id>/", views.commission_staff_detail),
    path("templates/", views.templates),
    path("templates/<int:template_id>/", views.template),
]
