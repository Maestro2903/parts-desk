import pytest

from app.matching import match_part
from app.replies import T, rupees
from app.text import choice_number, numbers_in


@pytest.mark.parametrize("text,vehicle,sku", [
    ("rear brake shoe", "activa", "BSR-ACTIVA6G"),
    ("brakepad", "pulsar 150", "BPF-PULSAR150"),
    ("clutch cabel", "splender", "CLC-SPLENDORPLUS"),
    ("kestro engine oil 20w40", None, "OIL-20W40-K"),
    ("CSK-SHINE125", None, "CSK-SHINE125"),
    ("tyre 90/90-12", None, "TYR-9012-G"),
    ("tube 17 inch", None, "TUB-17-G"),
    ("முன்னாடி டிஸ்க் பேட்", "பல்சர் 150", "BPF-PULSAR150"),
    ("chain set", "splendor", "CSK-SPLENDORPLUS"),
    ("pinnadi brake shoe", "activa", "BSR-ACTIVA6G"),
    ("brake pad 2 set", "pulsar 150", "BPF-PULSAR150"),
])
def test_sure_matches(db, text, vehicle, sku):
    found = match_part(db, [text], vehicle)
    assert found.sure and found.best.sku == sku, found


@pytest.mark.parametrize("text,vehicle", [
    ("brake shoe", "activa"),  # front or rear
    ("clutch cable", None),  # which bike
    ("clutch cable", "Yamaha R15"),  # a bike we don't know
    ("engine oil 20w40", None),  # two brands
    ("engine oil 5w30", None),  # a grade we don't sell
    ("CSK-SHINE125", "activa"),  # part number for another bike
    ("silencer", "activa"),  # not in the catalogue
    ("helmet", None),
])
def test_unsure_matches(db, text, vehicle):
    assert not match_part(db, [text], vehicle).sure


def test_meaning_search_only_suggests(db):
    vector = [1.0] + [0.0] * 1023
    db.execute("UPDATE part_aliases SET embedding = %s::vector WHERE alias = 'horn'",
               (str(vector),))
    found = match_part(db, ["zzqq"], None, lambda texts: [vector])
    assert found.method == "meaning" and not found.sure and found.best.sku == "HRN-12-L"


@pytest.mark.parametrize("text,expected", [
    ("pulsar 150 brake pad 2", [2]), ("20w40 oil", []), ("ரெண்டு", [2]), ("ஒன்னு", [1]),
    ("५ प्लग", [5]),
    ("௩ plug", [3]), ("x10", [10]), ("2pcs", [2]),
])
def test_numbers(text, expected):
    assert numbers_in(text) == expected


def test_choice_number():
    assert [choice_number(t) for t in ("2", "2nd thing maybe", "ரெண்டாவது", "one")] == [2, None, 2,
                                                                                        1]


def test_money_and_translations():
    assert rupees(123456700) == "₹12,34,567" and rupees(9950) == "₹99.50"
    assert all(set(v) == {"en", "ta", "hi"} for v in T.values())


def test_a_side_comes_only_from_the_customer(client, db):
    from app.matching import match_part

    def find(said, english):
        with client.app.state.desk.pool.connection() as conn:
            return match_part(conn, [english], "Shine", said=said)
    # The model said left. The customer said right.
    swapped = find("shine valathu kannadi rendu", "Left side mirror")
    assert swapped.sure and swapped.best.sku == "MRR-SHINE125"
    dropped = find("shine peeche ka brake shoe", "Brake shoe")
    assert dropped.sure and dropped.best.sku == "BSR-SHINE125"
    # A side only the model mentioned is never used to decide.
    assert not find("shine kannadi rendu", "Left side mirror").sure


def test_another_model_number_is_another_bike(client):
    from app.matching import match_part
    from app.text import resolve_vehicle
    assert resolve_vehicle("Pulsar 220") is None and resolve_vehicle("Pulsar 100 50") is None
    assert resolve_vehicle("Pulsr 150") == "Pulsar 150"
    with client.app.state.desk.pool.connection() as conn:
        assert not match_part(conn, ["pulsar 220 brake pad"], "Pulsar 220").sure
