# 0016 · Optional variant assignment on store racks

## Decision

The rack picker searches parent products first to keep its initial results compact. After choosing a parent, the picker may assign the whole product or one of that product's variants. Variant selection stays optional.

## Data and reporting

- A rack assignment with no variant means the whole parent product and continues to match its POS variants.
- A variant assignment identifies only that variant and its POS items in rack commission attribution.
- Live assignments and historical layout events store the optional variant id. Existing parent-only assignments remain valid and unchanged.
- Parent and variant entries can coexist; each POS item is still processed once, while rack attribution follows the active matching rack set and existing staff share rules.

## Migration

`store_map.0016_optional_slot_variants` adds nullable variant ids to live and historical rack assignments and changes uniqueness to `(slot, product, variant)`. Existing rows migrate with a null variant.
