"""Store floor map («فروشگاه»): one layout per branch; every rack is an instance of a rack template (line: a spine with
full/half pieces; hub: a post with stepped arms); each template element gives the rack one slot with 0..N product entries.

Templates, their elements, racks and slots are soft-deleted (`deleted_at`) so their history rows always keep their target; nothing cascades into
`store_slot_product_history`. Rack assignments can target a whole product or one optional variant. Catalog references have no DB constraints.
"""

from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models
from django.utils import timezone

from apps.sales.models import SalesLine


class StoreLayout(models.Model):
    DOOR_SIDES = [("left", "left"), ("right", "right"), ("top", "top"), ("bottom", "bottom")]

    branch = models.CharField(max_length=16, choices=SalesLine.choices, unique=True)
    width_cm = models.PositiveIntegerField()
    height_cm = models.PositiveIntegerField()
    door_side = models.CharField(max_length=8, choices=DOOR_SIDES, default="left")
    door_offset_cm = models.PositiveIntegerField(default=0)  # from the top (left/right sides) or the left (top/bottom)
    door_width_cm = models.PositiveIntegerField(default=150)
    version = models.PositiveIntegerField(default=1)  # optimistic lock: every designer save sends the version it read
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "store_layouts"


class RackTemplate(models.Model):
    KINDS = [("line", "line"), ("hub", "hub")]

    layout = models.ForeignKey(StoreLayout, on_delete=models.PROTECT, related_name="templates")
    name = models.CharField(max_length=64)
    kind = models.CharField(max_length=4, choices=KINDS)
    length_cm = models.PositiveIntegerField(null=True, blank=True)  # line only
    arm_cm = models.PositiveIntegerField(null=True, blank=True)  # line only: depth of one side
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "store_rack_templates"


class StoreUpcomingProduct(models.Model):
    branch = models.CharField(max_length=16, choices=SalesLine.choices)
    product = models.ForeignKey("products.Product", on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")

    class Meta:
        db_table = "store_upcoming_products"
        constraints = [
            models.UniqueConstraint(fields=["branch", "product"], name="store_upcoming_branch_product"),
        ]


class TemplatePiece(models.Model):
    """Line template element: a full piece (with a length) or a half piece (a point) on side a or b."""

    template = models.ForeignKey(RackTemplate, on_delete=models.PROTECT, related_name="pieces")
    side = models.CharField(max_length=1, choices=[("a", "a"), ("b", "b")])
    kind = models.CharField(max_length=4, choices=[("full", "full"), ("half", "half")])
    offset_cm = models.PositiveIntegerField()  # from the rack's right end
    length_cm = models.PositiveIntegerField(null=True, blank=True)  # full only
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "store_template_pieces"


class TemplateArm(models.Model):
    """Hub template element: an arm from the post at `angle_deg` (0 = right, counter-clockwise), stepped; one slot per step."""

    template = models.ForeignKey(RackTemplate, on_delete=models.PROTECT, related_name="arms")
    angle_deg = models.PositiveSmallIntegerField()  # 0–315, multiples of 45
    length_cm = models.PositiveSmallIntegerField()  # 20–90
    steps = models.PositiveSmallIntegerField()  # 1–5
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "store_template_arms"
        constraints = [
            models.UniqueConstraint(fields=["template", "angle_deg"], condition=models.Q(deleted_at__isnull=True), name="store_arm_angle_unique_live"),
        ]


class Rack(models.Model):
    ROTATIONS = [(0, "0"), (90, "90"), (180, "180"), (270, "270")]  # 180/270: hub templates only

    layout = models.ForeignKey(StoreLayout, on_delete=models.PROTECT, related_name="racks")
    template = models.ForeignKey(RackTemplate, null=True, blank=True, on_delete=models.PROTECT, related_name="racks")
    commission_line = models.ForeignKey("StoreCommissionLine", null=True, blank=True, on_delete=models.SET_NULL, related_name="racks")
    code = models.CharField(max_length=32)
    x_cm = models.IntegerField()
    y_cm = models.IntegerField()
    rotation = models.PositiveSmallIntegerField(choices=ROTATIONS, default=0)
    length_cm = models.PositiveIntegerField(null=True, blank=True)  # before templates (0002); no longer read
    arm_cm = models.PositiveIntegerField(null=True, blank=True)  # before templates (0002); no longer read
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "store_racks"
        constraints = [
            models.UniqueConstraint(fields=["layout", "code"], condition=models.Q(deleted_at__isnull=True), name="store_rack_code_unique_live"),
        ]


class RackSlot(models.Model):
    SIDES = [("a", "a"), ("b", "b")]
    KINDS = [("full", "full"), ("half", "half")]

    rack = models.ForeignKey(Rack, on_delete=models.PROTECT, related_name="slots")
    # The template element this slot comes from: a line piece, or a hub arm step (0 = next to the post).
    template_piece = models.ForeignKey(TemplatePiece, null=True, blank=True, on_delete=models.PROTECT, related_name="slots")
    template_arm = models.ForeignKey(TemplateArm, null=True, blank=True, on_delete=models.PROTECT, related_name="slots")
    step_index = models.PositiveSmallIntegerField(null=True, blank=True)
    # Geometry before templates (0002); kept for history, no longer read.
    side = models.CharField(max_length=1, choices=SIDES, blank=True, null=True)
    kind = models.CharField(max_length=4, choices=KINDS, blank=True, null=True)
    offset_cm = models.PositiveIntegerField(null=True, blank=True)
    length_cm = models.PositiveIntegerField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "store_rack_slots"


class SlotProduct(models.Model):
    slot = models.ForeignKey(RackSlot, on_delete=models.PROTECT, related_name="assignments")
    product = models.ForeignKey("products.Product", on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")
    variant = models.ForeignKey("products.Variant", null=True, blank=True, on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")
    position = models.PositiveSmallIntegerField(default=0)
    assigned_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    assigned_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "store_slot_products"
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["slot", "product", "variant"], nulls_distinct=False, name="store_slot_product_variant_unique"),
        ]


class SlotProductHistory(models.Model):
    REASONS = [("assign", "assign"), ("clear", "clear"), ("slot_removed", "slot_removed")]
    SOURCES = [("live", "live"), ("backfill", "backfill"), ("sheet_import", "sheet_import")]

    slot = models.ForeignKey(RackSlot, on_delete=models.PROTECT, related_name="history")
    old_product = models.ForeignKey("products.Product", null=True, blank=True, on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")
    new_product = models.ForeignKey("products.Product", null=True, blank=True, on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")
    old_variant = models.ForeignKey("products.Variant", null=True, blank=True, on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")
    new_variant = models.ForeignKey("products.Variant", null=True, blank=True, on_delete=models.DO_NOTHING, db_constraint=False, related_name="+")
    reason = models.CharField(max_length=16, choices=REASONS)
    source = models.CharField(max_length=16, choices=SOURCES, default="live")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = "store_slot_product_history"
        ordering = ["-at", "-id"]
        indexes = [
            models.Index(fields=["slot", "at"], name="store_slot_hist_slot_at_idx"),
        ]


class StoreCommissionLine(models.Model):
    """Named store merchandising line grouping website category_ids for commission presets."""

    name = models.CharField(max_length=80)
    category_ids = ArrayField(models.BigIntegerField(), default=list, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "store_commission_lines"
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["name"], condition=models.Q(deleted_at__isnull=True), name="store_comm_line_name_uniq_live"),
        ]


class StoreCommissionStaff(models.Model):
    """In-store staff member: one branch (optional), commission lines (racks), and the Elinor cashiers they ring for."""

    name = models.CharField(max_length=80)
    branch = models.CharField(max_length=16, blank=True, default="")
    lines = models.ManyToManyField(StoreCommissionLine, related_name="staff_members", blank=True)
    # Elinor cashiers (`pos_sales.cashier_source_id`) this staff member works at; cashier commission is the counted
    # invoices of those cashiers inside the staff's shift.
    cashier_ids = ArrayField(models.BigIntegerField(), default=list, blank=True)
    # Deprecated (migration 0012): kept only so the additive column stays, never read or written by the app.
    cashier_rate = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    grade = models.CharField(max_length=4, blank=True, default="")
    monthly_target_commission = models.BigIntegerField(default=0)
    default_minute_from = models.PositiveSmallIntegerField(default=570)  # 09:30
    default_minute_to = models.PositiveSmallIntegerField(default=1350)  # 22:30
    deleted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "store_commission_staff"
        ordering = ["name", "id"]
        constraints = [
            models.UniqueConstraint(fields=["name"], condition=models.Q(deleted_at__isnull=True), name="store_comm_staff_name_uniq_live"),
        ]


class StoreStaffShift(models.Model):
    """Daily shift & rack/warehouse responsibility for a staff member in a branch (Tehran local minutes [from, to))."""

    branch = models.CharField(max_length=16, choices=SalesLine.choices, db_index=True)
    date = models.DateField(db_index=True)
    staff = models.ForeignKey(StoreCommissionStaff, on_delete=models.CASCADE, related_name="shifts")
    minute_from = models.PositiveSmallIntegerField(default=540)  # 09:00
    minute_to = models.PositiveSmallIntegerField(default=1320)  # 22:00 (max 1440)
    use_staff_lines = models.BooleanField(default=True)
    lines = models.ManyToManyField(StoreCommissionLine, blank=True, related_name="staff_shifts")
    racks = models.ManyToManyField(Rack, blank=True, related_name="staff_shifts")
    is_warehouse = models.BooleanField(default=False)
    is_cashier = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "store_staff_shifts"
        ordering = ["date", "minute_from", "staff_id", "id"]
        indexes = [
            models.Index(fields=["branch", "date"], name="store_shift_branch_date_idx"),
        ]


class StoreStaffShiftLine(models.Model):
    """Per-shift rack category allocation with optional share percentage (default 100%)."""

    shift = models.ForeignKey(StoreStaffShift, on_delete=models.CASCADE, related_name="line_allocations")
    line = models.ForeignKey(StoreCommissionLine, on_delete=models.CASCADE, related_name="shift_allocations")
    share_percent = models.DecimalField(max_digits=5, decimal_places=2, default=100)

    class Meta:
        db_table = "store_staff_shift_lines"
        constraints = [
            models.UniqueConstraint(fields=["shift", "line"], name="store_shift_line_uniq"),
        ]


class StoreCommissionRate(models.Model):
    """Per-unit commission rate (Toman per unit) for a (staff, commission line) pair."""

    staff = models.ForeignKey(StoreCommissionStaff, on_delete=models.CASCADE, related_name="rates")
    line = models.ForeignKey(StoreCommissionLine, on_delete=models.CASCADE, related_name="rates")
    rate_percent = models.DecimalField(max_digits=18, decimal_places=2, default=0)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "store_commission_rates"
        constraints = [
            models.UniqueConstraint(fields=["staff", "line"], name="store_comm_rate_staff_line_uniq"),
        ]


class PosItemCommissionOverride(models.Model):
    """Manual staff assignment for a POS sale item (e.g. items sold while not on any rack)."""

    pos_item_id = models.BigIntegerField(unique=True)
    staff = models.ForeignKey(StoreCommissionStaff, null=True, blank=True, on_delete=models.SET_NULL, related_name="item_overrides")
    note = models.CharField(max_length=160, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        db_table = "store_pos_item_overrides"
