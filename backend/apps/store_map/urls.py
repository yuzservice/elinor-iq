from django.urls import path

from . import views

urlpatterns = [
    path("layout/", views.layout),
    path("layout/historical/", views.layout_historical),
    path("history/", views.history),
    path("slots/<int:slot_id>/", views.slot_product),
    path("racks/<int:rack_id>/", views.rack_meta),
    path("products/", views.products),
    path("products/<int:product_id>/variants/", views.product_variants),
    path("upcoming/", views.upcoming_products),
    path("upcoming/<int:product_id>/", views.upcoming_product),
    path("layout/product-sales/", views.layout_product_sales),
    path("commission/", views.commission),
    path("commission/rack-report/", views.commission_rack_report),
    path("commission/cashier-report/", views.commission_cashier_report),
    path("commission/cashiers/", views.commission_cashiers),
    path("commission/rack-lines/", views.commission_rack_lines),
    path("commission/shifts/", views.commission_shifts),
    path("commission/shifts/preview/", views.commission_shifts_preview),
    path("commission/shifts/range/", views.commission_shifts_range),
    path("commission/rates/", views.commission_rates),
    path("commission/overrides/<int:pos_item_id>/", views.commission_override),
    path("commission/lines/", views.commission_lines),
    path("commission/lines/<int:line_id>/", views.commission_line_detail),
    path("commission/staff/", views.commission_staff),
    path("commission/staff/<int:staff_id>/", views.commission_staff_detail),
    path("templates/", views.templates),
    path("templates/<int:template_id>/", views.template),
]
