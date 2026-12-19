# app/core/mailer.py
#
# Envoi de courriels (support technique). Deux transports, au choix :
#   - Resend (API HTTPS)  : RESEND_API_KEY défini. Recommandé sur Railway, qui
#     bloque les ports SMTP sortants sur les offres Trial et Hobby.
#   - SMTP (smtplib)      : SMTP_HOST défini (Gmail, Zoho, OVH, Mailjet…).
# Sans l'un ni l'autre, rien n'est envoyé : le message est seulement journalisé,
# et tout reste consultable dans le tableau de bord admin.
#
# send_email() ne lève jamais d'exception : un courriel perdu ne doit pas faire
# échouer la requête du joueur. Elle retourne True si le courriel est parti.
from __future__ import annotations

import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from typing import Optional

from app.core.config import get_settings

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


def transport() -> Optional[str]:
    """« resend », « smtp » ou None (aucun envoi configuré)."""
    s = get_settings()
    if s.RESEND_API_KEY.strip():
        return "resend"
    if s.SMTP_HOST.strip():
        return "smtp"
    return None


def enabled() -> bool:
    return transport() is not None


def sender() -> str:
    s = get_settings()
    if s.MAIL_FROM.strip():
        return s.MAIL_FROM.strip()
    # Resend refuse les domaines non vérifiés : son adresse de test par défaut
    if transport() == "resend":
        return formataddr(("Verbatile", "onboarding@resend.dev"))
    return formataddr(("Verbatile", s.SMTP_USER.strip() or "no-reply@localhost"))


async def _send_resend(to: list[str], subject: str, text: str, html: Optional[str], reply_to: Optional[str]) -> bool:
    import httpx
    payload = {"from": sender(), "to": to, "subject": subject, "text": text}
    if html:
        payload["html"] = html
    if reply_to:
        payload["reply_to"] = reply_to
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(RESEND_URL, json=payload,
                              headers={"Authorization": f"Bearer {get_settings().RESEND_API_KEY.strip()}"})
    if r.status_code >= 300:
        logger.warning("Courriel refusé par Resend (%s) : %s", r.status_code, r.text[:300])
        return False
    return True


def _send_smtp(to: list[str], subject: str, text: str, html: Optional[str], reply_to: Optional[str]) -> bool:
    s = get_settings()
    msg = EmailMessage()
    msg["From"] = sender()
    msg["To"] = ", ".join(to)
    msg["Subject"] = subject
    msg["Message-ID"] = make_msgid(domain="verbatile")
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    context = ssl.create_default_context()
    port = s.SMTP_PORT
    if port == 465:
        server = smtplib.SMTP_SSL(s.SMTP_HOST.strip(), port, timeout=15, context=context)
    else:
        server = smtplib.SMTP(s.SMTP_HOST.strip(), port, timeout=15)
    with server:
        if port != 465 and s.SMTP_STARTTLS:
            server.starttls(context=context)
        if s.SMTP_USER.strip():
            server.login(s.SMTP_USER.strip(), s.SMTP_PASSWORD)
        server.send_message(msg)
    return True


async def send_email(to: list[str] | str, subject: str, text: str, *,
                     html: Optional[str] = None, reply_to: Optional[str] = None) -> bool:
    recipients = [to] if isinstance(to, str) else [a for a in to if a]
    if not recipients:
        return False
    kind = transport()
    if kind is None:
        logger.info("Courriel non envoyé (aucun transport configuré) : « %s » → %s", subject, recipients)
        return False
    try:
        if kind == "resend":
            return await _send_resend(recipients, subject, text, html, reply_to)
        return await asyncio.to_thread(_send_smtp, recipients, subject, text, html, reply_to)
    except Exception as exc:
        logger.warning("Courriel non envoyé (%s) : « %s » → %s : %s", kind, subject, recipients, exc)
        return False
