"""Outgoing email over SMTP (Google Workspace with an app password; settings in app/config.py).

Bodies are written as plain text with *bold* markers; render() turns them into a text part
and a simple HTML part (bold, clickable links, paragraphs)."""
from __future__ import annotations

import html
import logging
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

from app.config import settings

log = logging.getLogger(__name__)

_URL = re.compile(r"(https?://[^\s<>()]+[^\s<>().,;:!?])")
_BOLD = re.compile(r"\*([^*\n]+)\*")


class MailQuotaError(Exception):
    """Gmail refused because the account hit its sending limit: stop and try later."""


def enabled() -> bool:
    return bool(settings.smtp_host and settings.smtp_user and settings.smtp_password and sender())


def sender() -> str:
    return settings.mail_from or settings.smtp_user


def render(body: str) -> tuple[str, str]:
    """(text, html) for a body written with *bold* markers."""
    text = _BOLD.sub(r"\1", body).strip() + "\n"
    parts = []
    for para in re.split(r"\n\s*\n", body.strip()):
        out = html.escape(para)
        out = _BOLD.sub(r"<b>\1</b>", out)
        out = _URL.sub(lambda m: f'<a href="{m.group(1)}">{m.group(1)}</a>', out)
        parts.append("<p>" + out.replace("\n", "<br>") + "</p>")
    page = ('<!DOCTYPE html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;'
            'line-height:1.55;color:#1f2937">' + "\n".join(parts) + "</body></html>")
    return text, page


class Mailer:
    """One SMTP connection reused for a batch; reconnects when the server drops it."""

    def __init__(self):
        self.smtp: smtplib.SMTP | None = None

    def _connect(self):
        s = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=30)
        s.starttls(context=ssl.create_default_context())
        s.login(settings.smtp_user, settings.smtp_password)
        self.smtp = s

    def send(self, to: str, subject: str, body: str, headers: dict | None = None) -> None:
        text, page = render(body)
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = formataddr((settings.mail_from_name or "Zeckathon", sender()))
        msg["To"] = to
        if settings.mail_reply_to:
            msg["Reply-To"] = settings.mail_reply_to
        msg["Message-ID"] = make_msgid(domain=sender().split("@")[-1])
        for name, value in (headers or {}).items():
            msg[name] = value
        msg.set_content(text)
        msg.add_alternative(page, subtype="html")
        for attempt in range(2):
            try:
                if self.smtp is None:
                    self._connect()
                self.smtp.send_message(msg)
                return
            except (smtplib.SMTPServerDisconnected, ConnectionError, TimeoutError):
                self.close()
                if attempt:
                    raise
            except smtplib.SMTPResponseException as e:
                detail = (e.smtp_error or b"").decode(errors="ignore") if isinstance(e.smtp_error, bytes) else str(e.smtp_error)
                if e.smtp_code in (421, 450, 451, 452, 550) and re.search(r"limit|quota|5\.4\.5|rate", detail, re.I):
                    self.close()
                    raise MailQuotaError(detail) from e
                raise

    def close(self):
        if self.smtp is not None:
            try:
                self.smtp.quit()
            except Exception:  # noqa: BLE001
                pass
        self.smtp = None
