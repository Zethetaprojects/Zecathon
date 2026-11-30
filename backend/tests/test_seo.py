import datetime as dt
import xml.etree.ElementTree as ET

from app.models import Hackathon, User

NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def test_hackathon_sitemap_lists_every_hackathon_at_its_public_url(client, db):
    owner = User(username="seo-owner", email="seo@example.com", hashed_password="x")
    db.add(owner)
    db.flush()
    plain = Hackathon(name="Plain", created_by=owner.id, created_at=dt.datetime(2026, 1, 2, 3, 4, 5))
    partner = Hackathon(name="Partner", created_by=owner.id, partner_slug="iit-patna", partner_number=2)
    db.add_all([plain, partner])
    db.commit()

    r = client.get("/api/seo/sitemap-hackathons.xml")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/xml")
    root = ET.fromstring(r.text)
    entries = {u.find("s:loc", NS).text: u.find("s:lastmod", NS) for u in root.findall("s:url", NS)}
    assert f"https://www.zeckathon.com/hackathons/{plain.id}" in entries
    assert "https://www.zeckathon.com/hackathons/iit-patna/2" in entries
    assert all(lastmod is not None for lastmod in entries.values())


def test_hackathon_updated_at_moves_on_edit(db):
    owner = User(username="seo-owner2", email="seo2@example.com", hashed_password="x")
    db.add(owner)
    db.flush()
    h = Hackathon(name="Edit me", created_by=owner.id)
    db.add(h)
    db.commit()
    before = h.updated_at
    h.name = "Edited"
    db.commit()
    assert h.updated_at is not None and h.updated_at >= before
