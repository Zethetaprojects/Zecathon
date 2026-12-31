"""Sign-up links: admin makes them, a visit is counted once and sets the cookie, and an account the
ZeTheta sign-in creates while the cookie is set is tagged with the link."""
import datetime as dt

from app.models import Hackathon, SignupLink, SignupLinkClick, Team, TeamMember, User
from app.routers import signup_links

from tests.test_zetheta_games import _sign_in, zetheta  # noqa: F401  (fixture)


def _contest(db, name="Links test contest"):
    owner = db.query(User).first()
    h = Hackathon(name=name, description="d", start_date=dt.datetime(2027, 1, 1), end_date=dt.datetime(2027, 2, 1), created_by=owner.id)
    db.add(h)
    db.commit()
    return h


def test_admin_creates_links_and_participants_cannot(admin_client, participant_client, db):
    h = _contest(db)
    r = admin_client.post("/api/signup-links", json={"name": "IIT Delhi poster", "hackathon_id": h.id, "utm_source": "poster"})
    assert r.status_code == 201, r.text
    link = r.json()
    assert link["slug"] == "iit-delhi-poster" and link["live"] and link["hackathon_name"] == h.name
    assert link["clicks"] == 0 and link["signups"] == 0

    # Same name again gets its own ending; a taken custom ending is refused.
    assert admin_client.post("/api/signup-links", json={"name": "IIT Delhi poster"}).json()["slug"] == "iit-delhi-poster-2"
    assert admin_client.post("/api/signup-links", json={"name": "x y", "slug": "iit-delhi-poster"}).status_code == 409
    assert admin_client.post("/api/signup-links", json={"name": "x y", "slug": "Bad Slug!"}).status_code == 400

    assert participant_client.get("/api/signup-links").status_code == 403
    assert participant_client.post("/api/signup-links", json={"name": "mine"}).status_code == 403


def test_bulk_makes_one_link_per_name(admin_client):
    r = admin_client.post("/api/signup-links/bulk", json={
        "names": ["IIT Delhi", "BITS Pilani", "iit delhi", " "], "name_template": "MegaThon · {name}", "utm_campaign": "megathon",
    })
    assert r.status_code == 201, r.text
    got = {l["name"]: l["slug"] for l in r.json()}
    assert got == {"MegaThon · IIT Delhi": "megathon-iit-delhi", "MegaThon · BITS Pilani": "megathon-bits-pilani"}
    assert all(l["utm_campaign"] == "megathon" for l in r.json())


def test_click_counts_once_per_browser_and_ended_links_404(admin_client, client, db):
    link = admin_client.post("/api/signup-links", json={"name": "Insta bio"}).json()
    r = client.post(f"/api/signup-links/{link['slug']}/click", json={"referrer": "https://l.instagram.com/?u=secret"})
    assert r.status_code == 200 and "zk_src" in r.cookies
    client.post(f"/api/signup-links/{link['slug']}/click", json={})
    clicks = db.query(SignupLinkClick).filter(SignupLinkClick.link_id == link["id"]).all()
    assert len(clicks) == 1 and clicks[0].referer == "l.instagram.com"  # host only

    admin_client.patch(f"/api/signup-links/{link['id']}", json={"is_active": False})
    assert client.post(f"/api/signup-links/{link['slug']}/click", json={}).status_code == 404
    admin_client.patch(f"/api/signup-links/{link['id']}", json={"is_active": True, "valid_to": "2020-01-01"})
    assert client.post(f"/api/signup-links/{link['slug']}/click", json={}).status_code == 404
    assert admin_client.patch(f"/api/signup-links/{link['id']}", json={"valid_from": "2027-02-01", "valid_to": "2027-01-01"}).status_code == 400


def test_new_account_is_tagged_and_counted(admin_client, client, db, zetheta):  # noqa: F811
    h = _contest(db)
    link = admin_client.post("/api/signup-links", json={"name": "Campus WhatsApp", "hackathon_id": h.id, "utm_source": "whatsapp"}).json()
    r = client.post(f"/api/signup-links/{link['slug']}/click", json={"utm_campaign": "jan"})
    assert r.json() == {"hackathon_id": h.id, "utm": {"utm_source": "whatsapp", "utm_campaign": "jan"}}

    _code, token = _sign_in(client, zetheta, {"sub": "zt-link-1", "email": "new@example.com", "email_verified": True, "name": "New One"})
    user = db.query(User).filter(User.email == "new@example.com").one()
    assert user.signup_link_id == link["id"]
    assert user.signup_utm == {"utm_source": "whatsapp", "utm_campaign": "jan"}
    assert "zk_src" not in client.cookies  # used up: a second account in this browser isn't tagged

    team = Team(hackathon_id=h.id, name="Linkers")
    db.add(team)
    db.commit()
    db.add(TeamMember(team_id=team.id, user_id=user.id, role="leader"))
    db.commit()

    row = next(l for l in admin_client.get("/api/signup-links").json() if l["id"] == link["id"])
    assert (row["clicks"], row["signups"], row["registered"], row["teams"]) == (1, 1, 1, 1)

    csv = admin_client.get(f"/api/signup-links/{link['id']}/signups.csv")
    assert csv.status_code == 200 and "new@example.com" in csv.text and h.name in csv.text

    # Can't delete a link people signed up through.
    assert admin_client.delete(f"/api/signup-links/{link['id']}").status_code == 409


def test_returning_user_is_not_tagged(admin_client, client, db, zetheta):  # noqa: F811
    _sign_in(client, zetheta, {"sub": "zt-old", "email": "old@example.com", "email_verified": True})
    link = admin_client.post("/api/signup-links", json={"name": "Later link"}).json()
    client.post(f"/api/signup-links/{link['slug']}/click", json={})
    _sign_in(client, zetheta, {"sub": "zt-old", "email": "old@example.com", "email_verified": True})
    assert db.query(User).filter(User.email == "old@example.com").one().signup_link_id is None
    assert admin_client.delete(f"/api/signup-links/{link['id']}").status_code == 204
    assert db.get(SignupLink, link["id"]) is None


def test_csv_cells_cannot_be_formulas():
    assert signup_links._cell("=HYPERLINK(1)") == "'=HYPERLINK(1)"
    assert signup_links._cell("Priya") == "Priya"
