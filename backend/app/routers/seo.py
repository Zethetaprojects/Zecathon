"""Search-engine files generated from the database.

nginx serves /sitemap-hackathons.xml from here; /sitemap.xml (written at frontend
build time) lists it next to the static pages' sitemap.
"""
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import Hackathon

router = APIRouter()


def hackathon_path(h: Hackathon) -> str:
    """Mirrors hackathonPath() in the frontend: partner URL when there is one."""
    if h.partner_slug and h.partner_number:
        return f"/hackathons/{h.partner_slug}/{h.partner_number}"
    return f"/hackathons/{h.id}"


@router.get("/sitemap-hackathons.xml", include_in_schema=False)
def sitemap_hackathons(db: Session = Depends(get_db)):
    base = settings.site_url.rstrip("/")
    rows = (
        db.query(Hackathon.id, Hackathon.partner_slug, Hackathon.partner_number, Hackathon.created_at, Hackathon.updated_at)
        .filter(Hackathon.private.isnot(True))
        .order_by(Hackathon.id)
        .all()
    )
    urls = []
    for h in rows:
        changed = h.updated_at or h.created_at
        lastmod = f"\n    <lastmod>{changed.strftime('%Y-%m-%dT%H:%M:%SZ')}</lastmod>" if changed else ""
        urls.append(f"  <url>\n    <loc>{escape(base + hackathon_path(h))}</loc>{lastmod}\n  </url>")
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + ("\n" if urls else "")
        + "</urlset>\n"
    )
    return Response(content=body, media_type="application/xml", headers={"Cache-Control": "public, max-age=3600"})
