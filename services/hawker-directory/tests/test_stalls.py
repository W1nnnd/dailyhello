import json
from pathlib import Path

from tests.conftest import H

DATA = Path(__file__).resolve().parent.parent / "data"
TAGS = {"soft", "less_oil_salt", "beef", "pork"}
DEMO_CENTRE = "redhill-lane-blk-85-redhill-food-centre"


def test_stalls_and_dish_lookup(client):
    stalls = client.get(f"/centres/{DEMO_CENTRE}/stalls", headers=H).json()
    assert 3 <= len(stalls) <= 4
    stall = stalls[0]
    assert set(stall) == {"id", "name", "name_zh", "dishes"}
    assert stall["id"] == f"{DEMO_CENTRE}-s1"
    dish = stall["dishes"][0]
    assert set(dish) == {"id", "name", "name_zh", "price_cents", "tags"}

    r = client.get(f"/dishes/{dish['id']}", headers=H)
    assert r.status_code == 200
    body = r.json()
    assert body["dish"] == dish
    assert body["stall_name"] == stall["name"]
    assert body["stall_name_zh"] == stall["name_zh"]
    assert body["centre_id"] == DEMO_CENTRE
    assert body["centre_name"] == "Redhill Lane Blk 85 (Redhill Food Centre)"


def test_centre_without_stalls_is_empty_and_unknown_is_404(client):
    assert client.get("/centres/commonwealth-crescent-market/stalls", headers=H).json() == []
    assert client.get("/centres/nowhere/stalls", headers=H).status_code == 404
    assert client.get("/dishes/nope", headers=H).status_code == 404


def test_committed_data_files_are_well_formed():
    centres = json.loads((DATA / "hawker_centres.json").read_text())
    ids = [c["id"] for c in centres]
    assert len(ids) == len(set(ids)) > 100
    for c in centres:
        assert isinstance(c["x"], float) and 2000 <= c["x"] <= 50000, c["id"]
        assert isinstance(c["y"], float) and 21000 <= c["y"] <= 51000, c["id"]
        assert c["name"] and c["address"]

    stalls = json.loads((DATA / "stalls.json").read_text())
    dish_ids = []
    for centre_id, centre_stalls in stalls.items():
        assert centre_id in ids
        for stall in centre_stalls:
            for dish in stall["dishes"]:
                dish_ids.append(dish["id"])
                assert 300 <= dish["price_cents"] <= 650, dish["id"]
                assert dish["tags"] and set(dish["tags"]) <= TAGS, dish["id"]
    assert len(dish_ids) == len(set(dish_ids))

    closures = json.loads((DATA / "hawker_closures.json").read_text())
    for cl in closures:
        assert cl["centre_id"] in ids
        assert cl["kind"] in ("cleaning", "other_works") and cl["start"] <= cl["end"]


def _has_cjk(text: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in text)


def test_every_stall_and_dish_has_a_chinese_name():
    stalls = json.loads((DATA / "stalls.json").read_text())
    for centre_stalls in stalls.values():
        for stall in centre_stalls:
            assert stall.get("name_zh") and _has_cjk(stall["name_zh"]), stall["id"]
            zh = [dish.get("name_zh") for dish in stall["dishes"]]
            for dish in stall["dishes"]:
                assert dish.get("name_zh") and _has_cjk(dish["name_zh"]), dish["id"]
            assert len(set(zh)) == len(zh), f"two dishes of {stall['id']} share a Chinese name"


def test_menu_and_dish_carry_name_zh(client):
    stalls = client.get(f"/centres/{DEMO_CENTRE}/stalls", headers=H).json()
    assert all(_has_cjk(s["name_zh"]) and all(_has_cjk(d["name_zh"]) for d in s["dishes"]) for s in stalls)
    dish = stalls[0]["dishes"][0]
    body = client.get(f"/dishes/{dish['id']}", headers=H).json()
    assert body["dish"]["name_zh"] == dish["name_zh"] and _has_cjk(body["dish"]["name_zh"])
    assert body["stall_name_zh"] == stalls[0]["name_zh"]
    # A centre keeps its official English name only.
    assert "centre_name_zh" not in body
