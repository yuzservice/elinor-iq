"""Read and save a store layout. A designer save replaces the store, door and racks (position, rotation, template) in one
transaction, guarded by `version`; slots follow the rack's template (`templates.py`)."""

from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.products.models import Color, Product, ProductMetrics, Variant

from .codes import display_title, short_code
from .errors import Blocked, Conflict, Invalid  # noqa: F401 (re-exported for the views)
from .models import Rack, RackSlot, RackTemplate, SlotProduct, SlotProductHistory, StoreLayout, StoreUpcomingProduct
from .templates import ROTATIONS, create_slots, live_parts, remove_slots, template_footprint, template_payload

STORE_LIMITS = {"width_cm": (400, 6000), "height_cm": (400, 6000)}
TEHRAN = ZoneInfo("Asia/Tehran")


# ---------------------------------------------------------------- read


def product_cards(product_ids):
    """{id: {id, title, short_code, color, status}} for the given products, in three queries."""
    ids = {pid for pid in product_ids if pid}
    if not ids:
        return {}
    statuses = dict(ProductMetrics.objects.filter(product_id__in=ids).values_list("product_id", "status"))
    colors = {}
    variants = (
        Variant.objects.filter(product_id__in=ids, deleted_at__isnull=True)
        .exclude(color__code="")
        .exclude(color__isnull=True)
        .order_by("product_id", "id")
        .values_list("product_id", "color__code")
    )
    for pid, code in variants:
        colors.setdefault(pid, code)
    # Many variants carry only a colour name: match it to the colour table by name.
    named = {}
    for pid, name in (
        Variant.objects.filter(product_id__in=ids - colors.keys(), deleted_at__isnull=True).exclude(color_name="")
        .order_by("product_id", "id").values_list("product_id", "color_name")
    ):
        named.setdefault(pid, name.strip())
    if named:
        hexes = dict(Color.objects.filter(name__in=set(named.values())).exclude(code="").values_list("name", "code"))
        colors.update({pid: hexes[name] for pid, name in named.items() if name in hexes})
    colors = {pid: code if code.startswith("#") else f"#{code}" for pid, code in colors.items()}
    return {
        p.id: {
            "id": p.id,
            "title": display_title(p.title) or str(p.id),
            "short_code": short_code(p.id, p.title),
            "color": colors.get(p.id),
            "status": statuses.get(p.id),
        }
        for p in Product.objects.filter(id__in=ids).only("id", "title")
    }


def slot_payload(slot, cards):
    items = list(cards or [])
    return {
        "id": slot.id,
        "piece_id": slot.template_piece_id,
        "arm_id": slot.template_arm_id,
        "step": slot.step_index,
        "products": items,
        "product": items[0] if items else None,
    }


def rack_slots(racks):
    """{rack id: [slot payloads]} for live slots, ordered products included."""
    slots = list(RackSlot.objects.filter(rack__in=racks, deleted_at__isnull=True).order_by("rack_id", "id"))
    assigned = list(
        SlotProduct.objects.filter(slot__in=slots)
        .order_by("slot_id", "position", "id")
        .values_list("slot_id", "product_id")
    )
    cards = product_cards([pid for _, pid in assigned])
    by_slot = {}
    for sid, pid in assigned:
        if pid in cards:
            by_slot.setdefault(sid, []).append(cards[pid])
    by_rack = {}
    for slot in slots:
        by_rack.setdefault(slot.rack_id, []).append(slot_payload(slot, by_slot.get(slot.id, [])))
    return by_rack


def _replay_slot_events(events):
    state = {}
    for sid, reason, old_pid, new_pid in events:
        items = state.setdefault(sid, [])
        if reason == "slot_removed":
            items.clear()
        elif reason == "clear":
            if old_pid in items:
                items.remove(old_pid)
        elif reason == "assign":
            if old_pid is not None and old_pid in items:
                idx = items.index(old_pid)
                if new_pid is not None and new_pid not in items:
                    items[idx] = new_pid
                else:
                    items.pop(idx)
            elif new_pid is not None and new_pid not in items:
                items.append(new_pid)
    return state


def slot_products_at(slot_ids, target_dt, *, max_id=None):
    """Reconstruct {slot_id: [product_id, ...]} at `target_dt` by replaying SlotProductHistory."""
    ids = list(slot_ids)
    state = {sid: [] for sid in ids}
    if not ids:
        return state
    qs = SlotProductHistory.objects.filter(slot_id__in=ids, at__lte=target_dt)
    if max_id is not None:
        qs = qs.filter(id__lte=max_id)
    events = qs.order_by("at", "id").values_list("slot_id", "reason", "old_product_id", "new_product_id")
    replayed = _replay_slot_events(events)
    for sid, items in replayed.items():
        state[sid] = items
    return state


def rack_slots_at(racks, target_dt):
    """{rack_id: [slot payloads]} reconstructed at `target_dt`."""
    slots = list(
        RackSlot.objects.filter(rack__in=racks, deleted_at__isnull=True)
        .order_by("rack_id", "id")
    )
    by_slot_ids = slot_products_at([s.id for s in slots], target_dt)
    all_pids = {pid for pids in by_slot_ids.values() for pid in pids}
    cards = product_cards(all_pids)
    by_rack = {}
    for slot in slots:
        items = [cards[pid] for pid in by_slot_ids.get(slot.id, []) if pid in cards]
        by_rack.setdefault(slot.rack_id, []).append(slot_payload(slot, items))
    return by_rack


def rack_payload(rack, slots, template, pieces, arms):
    line = rack.commission_line if rack.commission_line_id and rack.commission_line and rack.commission_line.deleted_at is None else None
    return {
        "id": rack.id,
        "code": rack.code,
        "commission_line_id": line.id if line else None,
        "commission_line_name": line.name if line else None,
        "x_cm": rack.x_cm,
        "y_cm": rack.y_cm,
        "rotation": rack.rotation,
        "template_id": rack.template_id,
        "footprint_cm": list(template_footprint(template, pieces, arms, rack.rotation)) if template else None,
        "slots": slots,
    }


def layout_payload(layout, *, at=None):
    if layout is None:
        return None
    templates = list(RackTemplate.objects.filter(layout=layout, deleted_at__isnull=True).order_by("id"))
    pieces, arms = live_parts(templates)
    racks = list(
        Rack.objects.filter(layout=layout, deleted_at__isnull=True)
        .select_related("commission_line")
        .order_by("id")
    )
    by_rack = rack_slots(racks) if at is None else rack_slots_at(racks, at)
    by_template = {t.id: t for t in templates}
    uses = {}
    for rack in racks:
        uses[rack.template_id] = uses.get(rack.template_id, 0) + 1
    payload = {
        "id": layout.id,
        "branch": layout.branch,
        "width_cm": layout.width_cm,
        "height_cm": layout.height_cm,
        "door_side": layout.door_side,
        "door_offset_cm": layout.door_offset_cm,
        "door_width_cm": layout.door_width_cm,
        "version": layout.version,
        "updated_at": layout.updated_at,
        "updated_by": layout.updated_by.username if layout.updated_by else None,
        "templates": [template_payload(t, pieces.get(t.id, []), arms.get(t.id, []), uses.get(t.id, 0)) for t in templates],
        "racks": [
            rack_payload(rack, by_rack.get(rack.id, []), by_template.get(rack.template_id),
                         pieces.get(rack.template_id, []), arms.get(rack.template_id, []))
            for rack in racks
        ],
    }
    if at is not None:
        payload["at"] = at.isoformat()
    return payload


# ---------------------------------------------------------------- save


def _int(data, key, low, high, default=None):
    value = data.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != int(value):
        raise Invalid(f"مقدار «{key}» نامعتبر است.")
    value = int(value)
    if not low <= value <= high:
        raise Invalid(f"مقدار «{key}» خارج از محدوده است.")
    return value


def _clean(data):
    """Validate the whole document before touching the database (templates are checked against the layout later)."""
    store = {key: _int(data, key, *limits) for key, limits in STORE_LIMITS.items()}
    store["door_side"] = data.get("door_side", "left")
    if store["door_side"] not in dict(StoreLayout.DOOR_SIDES):
        raise Invalid("سمت ورودی نامعتبر است.")
    edge = store["height_cm"] if store["door_side"] in ("left", "right") else store["width_cm"]
    store["door_width_cm"] = _int(data, "door_width_cm", 50, edge, 150)
    store["door_offset_cm"] = _int(data, "door_offset_cm", 0, edge - store["door_width_cm"], 0)
    racks, codes = [], set()
    for raw in data.get("racks") or []:
        if not isinstance(raw, dict):
            raise Invalid("رگال نامعتبر است.")
        code = str(raw.get("code") or "").strip()[:32]
        if not code:
            raise Invalid("هر رگال کد لازم دارد.")
        if code in codes:
            raise Invalid(f"کد رگال «{code}» تکراری است.")
        codes.add(code)
        template_id = raw.get("template_id")
        if isinstance(template_id, bool) or not isinstance(template_id, int):
            raise Invalid(f"رگال «{code}» قالب ندارد.")
        racks.append({
            "id": raw.get("id"),
            "key": str(raw.get("key") or ""),
            "code": code,
            "x_cm": _int(raw, "x_cm", 0, store["width_cm"]),
            "y_cm": _int(raw, "y_cm", 0, store["height_cm"]),
            "rotation": raw.get("rotation", 0),
            "template_id": template_id,
        })
    return store, racks


def _rebind_rack_template(rack, new_template, new_pieces, new_arms, user):
    """Migrate a rack's live slots to `new_template` in-place so SlotProduct & SlotProductHistory stay intact."""
    old_slots = list(
        RackSlot.objects.filter(rack=rack, deleted_at__isnull=True)
        .select_related("template_piece", "template_arm")
        .order_by("id")
    )
    if new_template.kind == "line":
        targets = [
            {"piece": p, "arm": None, "step": None, "key": (p.side, p.kind), "side": p.side}
            for p in sorted(new_pieces, key=lambda x: (x.side, x.offset_cm, x.id))
        ]
    else:
        targets = [
            {"piece": None, "arm": a, "step": step, "key": (a.angle_deg, step), "side": a.angle_deg}
            for a in sorted(new_arms, key=lambda x: (x.angle_deg, x.id))
            for step in range(a.steps)
        ]

    def _old_key(slot):
        if slot.template_piece_id:
            return (slot.template_piece.side, slot.template_piece.kind)
        if slot.template_arm_id:
            return (slot.template_arm.angle_deg, slot.step_index)
        return None

    def _old_side(slot):
        if slot.template_piece_id:
            return slot.template_piece.side
        if slot.template_arm_id:
            return slot.template_arm.angle_deg
        return None

    used_old = set()
    used_tgt = set()
    pairs = []

    for matcher in (
        lambda s, t: _old_key(s) is not None and _old_key(s) == t["key"],
        lambda s, t: _old_side(s) is not None and _old_side(s) == t["side"],
        lambda s, t: True,
    ):
        for i, s in enumerate(old_slots):
            if i in used_old:
                continue
            for j, t in enumerate(targets):
                if j in used_tgt:
                    continue
                if matcher(s, t):
                    used_old.add(i)
                    used_tgt.add(j)
                    pairs.append((s, t))
                    break

    extra_old = [s for i, s in enumerate(old_slots) if i not in used_old]
    if extra_old:
        if SlotProduct.objects.filter(slot__in=extra_old).exists():
            raise Blocked(f"در رگال «{rack.code}» جایگاهی که در قالب جدید نیست کالا دارد؛ اول آن را خالی کنید.")
        remove_slots(extra_old, user)

    now = timezone.now()
    for s, t in pairs:
        s.template_piece = t["piece"]
        s.template_arm = t["arm"]
        s.step_index = t["step"]
        s.updated_at = now
        s.save(update_fields=["template_piece", "template_arm", "step_index", "updated_at"])

    for j, t in enumerate(targets):
        if j not in used_tgt:
            RackSlot.objects.create(
                rack=rack,
                template_piece=t["piece"],
                template_arm=t["arm"],
                step_index=t["step"],
            )


def save_layout(branch, data, user):
    """Replace the branch layout with `data` atomically; returns (layout, {client key: rack payload} for new racks)."""
    store, racks = _clean(data)
    with transaction.atomic():
        layout = StoreLayout.objects.select_for_update().filter(branch=branch).first()
        version = data.get("version")
        if layout is None:
            if version not in (None, 0):
                raise Conflict
            layout = StoreLayout(branch=branch, version=0)
        elif version != layout.version:
            raise Conflict
        for key, value in store.items():
            setattr(layout, key, value)
        layout.version += 1
        layout.updated_by = user
        layout.save()

        templates = {t.id: t for t in RackTemplate.objects.filter(layout=layout, deleted_at__isnull=True)} if layout.pk else {}
        pieces, arms = live_parts(templates.values())
        live = {r.id: r for r in Rack.objects.filter(layout=layout, deleted_at__isnull=True)}
        for rack in racks:
            template = templates.get(rack["template_id"])
            if template is None:
                raise Invalid(f"قالب رگال «{rack['code']}» دیگر وجود ندارد؛ صفحه را دوباره بارگیری کنید.")
            if rack["rotation"] not in ROTATIONS[template.kind]:
                raise Invalid(f"چرخش رگال «{rack['code']}» برای این قالب مجاز نیست.")
            if rack["id"] is not None:
                if rack["id"] not in live:
                    raise Invalid("یکی از رگال‌ها دیگر وجود ندارد؛ صفحه را دوباره بارگیری کنید.")
        kept = {r["id"] for r in racks if r["id"] is not None}
        gone = [rack for rid, rack in live.items() if rid not in kept]
        remove_slots(list(RackSlot.objects.filter(rack__in=gone, deleted_at__isnull=True)), user)
        Rack.objects.filter(id__in=[r.id for r in gone]).update(deleted_at=timezone.now())
        # Codes may swap between racks: park the kept ones on unique temporary codes first (partial unique index).
        for rid in kept:
            Rack.objects.filter(id=rid).update(code=f"~{rid}")

        created = {}
        rebound = {}
        for rack in racks:
            fields = {k: rack[k] for k in ("code", "x_cm", "y_cm", "rotation", "template_id")}
            if rack["id"] is None:
                obj = Rack.objects.create(layout=layout, **fields)
                template = templates[rack["template_id"]]
                create_slots(obj, template, pieces.get(template.id, []), arms.get(template.id, []))
                created[rack["key"] or str(obj.id)] = obj
            else:
                existing = live[rack["id"]]
                if existing.template_id != rack["template_id"]:
                    new_tpl = templates[rack["template_id"]]
                    _rebind_rack_template(existing, new_tpl, pieces.get(new_tpl.id, []), arms.get(new_tpl.id, []), user)
                    rebound[rack["key"] or str(existing.id)] = existing
                Rack.objects.filter(id=rack["id"]).update(**fields, updated_at=timezone.now())
        changed_racks = list(created.values()) + list(rebound.values())
        slots = rack_slots(changed_racks) if changed_racks else {}
        payload = {
            key: rack_payload(obj, slots.get(obj.id, []), templates[obj.template_id], pieces.get(obj.template_id, []), arms.get(obj.template_id, []))
            for key, obj in created.items()
        }
        updated_payload = {
            key: rack_payload(obj, slots.get(obj.id, []), templates[rack_tpl_id], pieces.get(rack_tpl_id, []), arms.get(rack_tpl_id, []))
            for key, obj in rebound.items()
            for rack_tpl_id in [next(r["template_id"] for r in racks if r["id"] == obj.id)]
        }
    return layout, payload, updated_payload


MAX_SLOT_PRODUCTS = 15


def set_slot_products(slot_id, user, *, action=None, product_id=None, product_ids=None, confirmed_upcoming_id=None):
    """Add, remove or replace products on a live slot; every change writes history row(s)."""
    with transaction.atomic():
        layout_id = RackSlot.objects.filter(id=slot_id).values_list("rack__layout_id", flat=True).first()
        layout = StoreLayout.objects.select_for_update().filter(id=layout_id).first()
        if layout is None:
            return None
        slot = RackSlot.objects.select_for_update().filter(id=slot_id, deleted_at__isnull=True, rack__deleted_at__isnull=True).first()
        if slot is None:
            return None
        current = list(SlotProduct.objects.filter(slot=slot).order_by("position", "id"))
        old_ids = [row.product_id for row in current]
        by_pid = {row.product_id: row for row in current}

        if action == "add":
            if product_id not in by_pid and len(old_ids) >= MAX_SLOT_PRODUCTS:
                raise Invalid(f"در هر جایگاه حداکثر {MAX_SLOT_PRODUCTS} کالا قرار می‌گیرد.")
            target_ids = old_ids if product_id in by_pid else [*old_ids, product_id]
        elif action == "remove":
            target_ids = [pid for pid in old_ids if pid != product_id]
        elif product_ids is not None:
            target_ids = list(dict.fromkeys(product_ids))
            if len(target_ids) > MAX_SLOT_PRODUCTS:
                raise Invalid(f"در هر جایگاه حداکثر {MAX_SLOT_PRODUCTS} کالا قرار می‌گیرد.")
        else:
            target_ids = [] if product_id is None else [product_id]

        upcoming = StoreUpcomingProduct.objects.filter(branch=layout.branch, product_id__in=set(target_ids) - set(old_ids))
        if upcoming.exclude(product_id=confirmed_upcoming_id).exists():
            raise Invalid("رگال کردن کالای به‌زودی نیاز به تأیید خروج از فهرست دارد.")

        if target_ids != old_ids:
            if len(old_ids) == 1 and len(target_ids) == 1:
                row = current[0]
                row.product_id, row.position, row.assigned_by = target_ids[0], 0, user
                row.save()
                SlotProductHistory.objects.create(slot=slot, old_product_id=old_ids[0], new_product_id=target_ids[0],
                                                  reason="assign", user=user)
            else:
                target_set = set(target_ids)
                for row in current:
                    if row.product_id not in target_set:
                        row.delete()
                        SlotProductHistory.objects.create(slot=slot, old_product_id=row.product_id, new_product_id=None,
                                                          reason="clear", user=user)
                for pos, pid in enumerate(target_ids):
                    row = by_pid.get(pid)
                    if row is None:
                        SlotProduct.objects.create(slot=slot, product_id=pid, position=pos, assigned_by=user)
                        SlotProductHistory.objects.create(slot=slot, old_product_id=None, new_product_id=pid,
                                                          reason="assign", user=user)
                    elif row.position != pos:
                        row.position = pos
                        row.save(update_fields=["position"])

        upcoming.delete()
        cards = product_cards(target_ids)
    return slot_payload(slot, [cards[pid] for pid in target_ids if pid in cards])


def set_slot_product(slot_id, product_id, user):
    return set_slot_products(slot_id, user, product_id=product_id)


def layout_history(branch, *, date_from=None, date_to=None, limit=80):
    """Grouped revision timeline (minute + user + source) for a branch, newest first."""
    qs = (
        SlotProductHistory.objects.filter(slot__rack__layout__branch=branch)
        .select_related("slot__rack", "user")
        .order_by("-at", "-id")
    )
    if date_from is not None:
        qs = qs.filter(at__gte=date_from)
    if date_to is not None:
        qs = qs.filter(at__lt=date_to)
    rows = list(qs[: max(limit * 10, 400)])
    pids = {pid for row in rows for pid in (row.old_product_id, row.new_product_id) if pid}
    cards = product_cards(pids)

    groups = []
    index = {}
    for row in rows:
        local_at = row.at.astimezone(TEHRAN)
        minute_key = (local_at.strftime("%Y-%m-%d %H:%M"), row.user_id, row.source)
        group = index.get(minute_key)
        if group is None:
            if len(groups) >= limit:
                break
            group = {
                "at": row.at.isoformat(),
                "tehran_date": local_at.strftime("%Y-%m-%d"),
                "tehran_time": local_at.strftime("%H:%M"),
                "user": row.user.username if row.user else None,
                "source": row.source,
                "edits": 0,
                "changes": [],
            }
            index[minute_key] = group
            groups.append(group)
        group["edits"] += 1
        if len(group["changes"]) < 6:
            old_card = cards.get(row.old_product_id)
            new_card = cards.get(row.new_product_id)
            group["changes"].append({
                "rack_code": row.slot.rack.code,
                "slot_id": row.slot_id,
                "reason": row.reason,
                "old_code": old_card["short_code"] if old_card else None,
                "new_code": new_card["short_code"] if new_card else None,
            })
    return groups


def _slot_diff_events(slot_id, old_ids, target_ids, user, *, source, at_dt):
    if target_ids == old_ids:
        return []
    if len(old_ids) == 1 and len(target_ids) == 1:
        return [
            SlotProductHistory(
                slot_id=slot_id,
                old_product_id=old_ids[0],
                new_product_id=target_ids[0],
                reason="assign",
                source=source,
                user=user,
                at=at_dt,
            )
        ]

    target_set = set(target_ids)
    old_set = set(old_ids)
    after_set_diff = [pid for pid in old_ids if pid in target_set] + [pid for pid in target_ids if pid not in old_set]
    rows = []
    if after_set_diff == target_ids:
        for pid in old_ids:
            if pid not in target_set:
                rows.append(
                    SlotProductHistory(
                        slot_id=slot_id,
                        old_product_id=pid,
                        new_product_id=None,
                        reason="clear",
                        source=source,
                        user=user,
                        at=at_dt,
                    )
                )
        for pid in target_ids:
            if pid not in old_set:
                rows.append(
                    SlotProductHistory(
                        slot_id=slot_id,
                        old_product_id=None,
                        new_product_id=pid,
                        reason="assign",
                        source=source,
                        user=user,
                        at=at_dt,
                    )
                )
        return rows

    for pid in old_ids:
        rows.append(
            SlotProductHistory(
                slot_id=slot_id,
                old_product_id=pid,
                new_product_id=None,
                reason="clear",
                source=source,
                user=user,
                at=at_dt,
            )
        )
    for pid in target_ids:
        rows.append(
            SlotProductHistory(
                slot_id=slot_id,
                old_product_id=None,
                new_product_id=pid,
                reason="assign",
                source=source,
                user=user,
                at=at_dt,
            )
        )
    return rows


def _historical_slot_payloads(slot_ids, target_dt):
    """Reconstruct serialized slot payloads only for `slot_ids` at `target_dt` without loading the entire branch layout."""
    ids = sorted(slot_ids)
    if not ids:
        return []
    slots = list(RackSlot.objects.filter(id__in=ids).order_by("id"))
    by_slot_ids = slot_products_at(ids, target_dt)
    cards = product_cards({pid for pids in by_slot_ids.values() for pid in pids})
    return [
        slot_payload(slot, [cards[pid] for pid in by_slot_ids.get(slot.id, []) if pid in cards])
        for slot in slots
    ]


def save_historical_slots(branch, target_dt, slots_items, user, *, source="backfill", include_layout=True):
    """Save a past-date slot assignment snapshot into SlotProductHistory without altering live SlotProduct or later snapshots."""
    if target_dt > timezone.now():
        raise Invalid("برای ویرایش تاریخ آینده از نمای زنده استفاده کنید.")
    layout = StoreLayout.objects.filter(branch=branch).first()
    if layout is None:
        raise Invalid("نقشه‌ای برای این شعبه ثبت نشده است.")

    cleaned = {}
    for item in slots_items:
        sid = item.get("slot_id")
        pids = item.get("product_ids")
        if isinstance(sid, bool) or not isinstance(sid, int):
            raise Invalid("جایگاه نامعتبر است.")
        if not isinstance(pids, list) or any(isinstance(p, bool) or not isinstance(p, int) for p in pids):
            raise Invalid("لیست کالا نامعتبر است.")
        unique_pids = list(dict.fromkeys(pids))
        if len(unique_pids) > MAX_SLOT_PRODUCTS:
            raise Invalid(f"در هر جایگاه حداکثر {MAX_SLOT_PRODUCTS} کالا قرار می‌گیرد.")
        cleaned[sid] = unique_pids

    if not cleaned:
        return {"written": 0, "layout": layout_payload(layout, at=target_dt)} if include_layout else {"written": 0, "slots": []}

    with transaction.atomic():
        valid_slots = set(
            RackSlot.objects.select_for_update()
            .filter(id__in=cleaned.keys(), rack__layout=layout, deleted_at__isnull=True, rack__deleted_at__isnull=True)
            .values_list("id", flat=True)
        )
        if len(valid_slots) != len(cleaned):
            raise Invalid("یکی از جایگاه‌های انتخاب‌شده در این شعبه معتبر نیست.")

        # Capture the earliest future state before modifying `target_dt` so out-of-order backfills never bleed forward.
        t_next = (
            SlotProductHistory.objects.filter(slot__rack__layout=layout, at__gt=target_dt)
            .order_by("at", "id")
            .values_list("at", flat=True)
            .first()
        )
        expected_next = slot_products_at(valid_slots, t_next) if t_next is not None else None

        before = slot_products_at(valid_slots, target_dt)
        history_rows = []
        for sid, target_ids in cleaned.items():
            history_rows.extend(
                _slot_diff_events(sid, before.get(sid, []), target_ids, user, source=source, at_dt=target_dt)
            )
        if history_rows:
            SlotProductHistory.objects.bulk_create(history_rows)
            if t_next is not None and expected_next is not None:
                actual_next = slot_products_at(valid_slots, t_next)
                restore_rows = []
                for sid in valid_slots:
                    restore_rows.extend(
                        _slot_diff_events(
                            sid,
                            actual_next.get(sid, []),
                            expected_next.get(sid, []),
                            user,
                            source=source,
                            at_dt=t_next,
                        )
                    )
                if restore_rows:
                    SlotProductHistory.objects.bulk_create(restore_rows)

    if include_layout:
        return {"written": len(history_rows), "layout": layout_payload(layout, at=target_dt)}
    return {"written": len(history_rows), "slots": _historical_slot_payloads(valid_slots, target_dt)}


def repair_historical_backfill_overlap(branch=None, *, apply=False):
    """Repair existing later snapshots polluted when an earlier historical date was entered after a later date."""
    layouts = StoreLayout.objects.order_by("branch")
    if branch:
        layouts = layouts.filter(branch=branch)

    report = {"applied": apply, "branches": [], "total_slots": 0, "total_events": 0}
    with transaction.atomic():
        for layout in layouts:
            rows = list(
                SlotProductHistory.objects.filter(slot__rack__layout=layout)
                .order_by("at", "id")
                .values_list("id", "slot_id", "at", "reason", "old_product_id", "new_product_id", "user_id")
            )
            if not rows:
                continue

            distinct_ats = sorted({r[2] for r in rows})
            branch_summary = {"branch": layout.branch, "snapshots": []}
            for target_at in distinct_ats:
                up_to = [r for r in rows if r[2] <= target_at]
                # Compare per slot so post-backfill edits on a handful of slots never mask earlier overlap elsewhere.
                per_slot_cut = {}
                for r in up_to:
                    if r[2] == target_at and r[0] > per_slot_cut.get(r[1], 0):
                        per_slot_cut[r[1]] = r[0]
                if not any(r[2] < target_at and r[0] > per_slot_cut.get(r[1], 0) for r in up_to):
                    continue

                slot_ids = sorted({r[1] for r in up_to})
                intended = _replay_slot_events(
                    [(r[1], r[3], r[4], r[5]) for r in up_to if r[2] == target_at or r[0] <= per_slot_cut.get(r[1], 0)]
                )
                actual = _replay_slot_events([(r[1], r[3], r[4], r[5]) for r in up_to])
                user_id = next((r[6] for r in reversed(up_to) if r[2] == target_at and r[6] is not None), None)

                fix_rows = []
                fixed_slots = set()
                for sid in slot_ids:
                    exp_ids = intended.get(sid, [])
                    act_ids = actual.get(sid, [])
                    if exp_ids != act_ids:
                        fixed_slots.add(sid)
                        fix_rows.extend(
                            _slot_diff_events(sid, act_ids, exp_ids, None, source="backfill", at_dt=target_at)
                        )
                if fix_rows:
                    for row in fix_rows:
                        row.user_id = user_id
                    if apply:
                        created = SlotProductHistory.objects.bulk_create(fix_rows)
                        for obj in created:
                            rows.append((obj.id, obj.slot_id, obj.at, obj.reason, obj.old_product_id, obj.new_product_id, obj.user_id))
                        rows.sort(key=lambda r: (r[2], r[0]))
                    else:
                        # Simulate in-memory for dry-run accuracy across multiple chronological snapshots.
                        max_sim_id = max(r[0] for r in rows)
                        for idx, obj in enumerate(fix_rows, start=1):
                            rows.append((max_sim_id + idx, obj.slot_id, obj.at, obj.reason, obj.old_product_id, obj.new_product_id, obj.user_id))
                        rows.sort(key=lambda r: (r[2], r[0]))
                    branch_summary["snapshots"].append({
                        "at": target_at.astimezone(TEHRAN).strftime("%Y-%m-%d %H:%M"),
                        "slots": len(fixed_slots),
                        "events": len(fix_rows),
                    })
                    report["total_slots"] += len(fixed_slots)
                    report["total_events"] += len(fix_rows)
            if branch_summary["snapshots"]:
                report["branches"].append(branch_summary)
    return report
