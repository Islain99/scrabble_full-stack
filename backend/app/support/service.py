# app/support/service.py
#
# Courriels et notifications du support technique. Rien ici n'importe un router.
#   - nouvelle demande / nouveau message du joueur → courriel à la boîte du support
#     (SUPPORT_EMAIL, sinon ADMIN_EMAILS), avec « Répondre à » = le joueur ;
#   - réponse de l'équipe → notification dans l'appli (cloche + push) et
#     courriel au joueur, dans sa langue.
from __future__ import annotations

import html
import logging
from datetime import datetime, timezone
from typing import Optional

from app.core import mailer
from app.core.config import get_settings
from app.support.models import SupportTicket

logger = logging.getLogger(__name__)

CATEGORY_LABELS = {
    "fr": {"account": "Compte et connexion", "payment": "Paiement et abonnement", "bug": "Bogue",
           "game": "Règles et parties", "suggestion": "Suggestion", "other": "Autre"},
    "en": {"account": "Account and sign-in", "payment": "Payment and subscription", "bug": "Bug",
           "game": "Rules and games", "suggestion": "Suggestion", "other": "Other"},
}

TEXTS = {
    "fr": {
        "reply_subject": "Re : [Verbatile #{id}] {subject}",
        "reply_intro": "Bonjour {name},\n\nL'équipe Verbatile a répondu à votre demande « {subject} » :",
        "reply_link": "Pour répondre, ouvrez votre demande dans l'application : {url}",
        "reply_mail": "Vous pouvez aussi répondre directement à ce courriel.",
        "closed": "Cette demande est maintenant marquée comme résolue.",
        "signature": "— L'équipe Verbatile",
        "received_subject": "[Verbatile #{id}] Nous avons bien reçu votre demande",
        "received_intro": "Bonjour {name},\n\nNous avons bien reçu votre demande « {subject} ». "
                          "Nous vous répondrons au plus vite à cette adresse.",
    },
    "en": {
        "reply_subject": "Re: [Verbatile #{id}] {subject}",
        "reply_intro": "Hello {name},\n\nThe Verbatile team replied to your request \"{subject}\":",
        "reply_link": "To reply, open your request in the app: {url}",
        "reply_mail": "You can also reply to this email directly.",
        "closed": "This request is now marked as resolved.",
        "signature": "— The Verbatile team",
        "received_subject": "[Verbatile #{id}] We received your request",
        "received_intro": "Hello {name},\n\nWe received your request \"{subject}\". "
                          "We'll get back to you at this address as soon as we can.",
    },
}

AUBERGINE, CREAM, MUSTARD = "#4A1F3D", "#F6F1E7", "#E0AE2E"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _t(lang: str) -> dict:
    return TEXTS.get(lang) or TEXTS["fr"]


def _html_page(paragraphs: list[str], quote: Optional[str] = None) -> str:
    """Courriel HTML sobre aux couleurs Verbatile (aubergine, crème, moutarde)."""
    esc = lambda s: html.escape(s).replace("\n", "<br>")                  # noqa: E731
    body = "".join(f'<p style="margin:0 0 14px">{esc(p)}</p>' for p in paragraphs[:1])
    if quote:
        body += (f'<div style="margin:0 0 16px;padding:12px 16px;border-left:3px solid {MUSTARD};'
                 f'background:#fff;border-radius:6px">{esc(quote)}</div>')
    body += "".join(f'<p style="margin:0 0 14px">{esc(p)}</p>' for p in paragraphs[1:])
    return (
        f'<div style="background:{CREAM};padding:24px;font-family:Georgia,serif;color:#2a1a24">'
        f'<div style="max-width:560px;margin:0 auto">'
        f'<div style="font-weight:700;font-size:22px;color:{AUBERGINE};margin-bottom:16px">verbatile</div>'
        f'{body}</div></div>'
    )


def app_url(path: str) -> str:
    return f"{get_settings().public_app_url}/{path.lstrip('/')}"


async def mail_staff_new_message(ticket: SupportTicket, body: str, *, first: bool,
                                 account: Optional[str] = None) -> bool:
    """Prévient la boîte du support d'une nouvelle demande (first) ou d'une relance du joueur."""
    to = get_settings().support_emails
    if not to:
        return False
    category = CATEGORY_LABELS["fr"].get(ticket.category, ticket.category)
    head = "Nouvelle demande" if first else "Nouveau message du joueur"
    lines = [
        f"{head} — #{ticket.id}",
        "",
        f"De : {ticket.name or '—'} <{ticket.email}>" + (f" (compte : {account})" if account else " (invité)"),
        f"Catégorie : {category}",
        f"Sujet : {ticket.subject}",
        f"Langue : {ticket.lang}",
    ]
    if ticket.user_agent:
        lines.append(f"Appareil : {ticket.user_agent}")
    url = app_url(f"#/admin/support/{ticket.id}")
    text = "\n".join(lines) + f"\n\n{body}\n\n---\nRépondre dans le tableau de bord : {url}\n"
    page = _html_page(["\n".join(lines), f"Répondre dans le tableau de bord : {url}"], quote=body)
    prefix = "" if first else "Re : "
    return await mailer.send_email(to, f"{prefix}[Support Verbatile #{ticket.id}] {ticket.subject}", text,
                                   html=page, reply_to=ticket.email)


async def mail_player_received(ticket: SupportTicket) -> bool:
    """Accusé de réception, seulement pour un invité (un joueur connecté suit sa demande dans l'appli)."""
    tx = _t(ticket.lang)
    intro = tx["received_intro"].format(name=ticket.name or ticket.email, subject=ticket.subject)
    text = f"{intro}\n\n{tx['signature']}\n"
    return await mailer.send_email(ticket.email, tx["received_subject"].format(id=ticket.id, subject=ticket.subject),
                                   text, html=_html_page([intro, tx["signature"]]),
                                   reply_to=", ".join(get_settings().support_emails) or None)


async def mail_player_reply(ticket: SupportTicket, body: str, *, closed: bool, has_account: bool) -> bool:
    tx = _t(ticket.lang)
    intro = tx["reply_intro"].format(name=ticket.name or "", subject=ticket.subject).replace("  ", " ")
    tail = []
    if closed:
        tail.append(tx["closed"])
    if has_account:
        tail.append(tx["reply_link"].format(url=app_url(f"#/support?ticket={ticket.id}")))
    tail.append(tx["reply_mail"])
    tail.append(tx["signature"])
    text = f"{intro}\n\n{body}\n\n" + "\n\n".join(tail) + "\n"
    return await mailer.send_email(ticket.email, tx["reply_subject"].format(id=ticket.id, subject=ticket.subject),
                                   text, html=_html_page([intro, *tail], quote=body),
                                   reply_to=", ".join(get_settings().support_emails) or None)


async def notify_player_reply(uid: Optional[str], ticket: SupportTicket) -> None:
    """Cloche (base temps réel) + notification push : « L'équipe a répondu »."""
    if not uid:
        return
    from app.notifications.service import notify
    await notify(uid, f"sup-{ticket.id}", {
        "type": "support_reply", "ticket_id": ticket.id, "subject": ticket.subject,
        "from_name": "Verbatile",
    })


async def clear_player_notification(uid: Optional[str], ticket_id: int) -> None:
    if not uid:
        return
    from app.notifications.service import notify
    await notify(uid, f"sup-{ticket_id}", None)
