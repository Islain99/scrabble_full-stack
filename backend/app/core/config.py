# app/core/config.py
from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache


def _bare_host(value: str) -> str:
    """« https://api.exemple.com/ » → « api.exemple.com » (TrustedHost attend un nom d'hôte nu)."""
    v = value.strip()
    if "://" in v:
        v = v.split("://", 1)[1]
    return v.split("/", 1)[0].strip()


class Settings(BaseSettings):
    APP_ENV: str = "production"
    # Origines CORS (domaines du FRONTEND, ex. Vercel), séparées par des virgules.
    # Le défaut ne couvre que le dev local et l'app Capacitor : en production,
    # les domaines Vercel / personnalisés viennent de la variable ALLOWED_ORIGINS.
    ALLOWED_ORIGINS: str = (
        "http://localhost:5173,http://localhost:3000,http://localhost:8081,"
        "capacitor://localhost,http://localhost,https://localhost"
    )
    # Hôtes acceptés par TrustedHostMiddleware (domaines du BACKEND, ex. Railway),
    # séparés par des virgules. Jokers permis : *.mondomaine.com
    # Le domaine public Railway (RAILWAY_PUBLIC_DOMAIN, fourni par Railway) est
    # ajouté automatiquement.
    ALLOWED_HOSTS: str = "localhost,127.0.0.1"
    RAILWAY_PUBLIC_DOMAIN: str = ""
    DATABASE_URL: str = ""
    FIREBASE_SERVICE_ACCOUNT_PATH: str = "./firebase-service-account.json"
    FIREBASE_SERVICE_ACCOUNT_JSON: str = ""
    # Dashboard admin : e-mails promus administrateurs à la connexion (séparés par des virgules).
    # Sert à nommer le premier administrateur ; retirer un e-mail ne rétrograde personne.
    ADMIN_EMAILS: str = ""
    # Service lexical (dictionnaires, phase 7) : administration depuis le dashboard.
    # La clé doit être identique sur le service verbatile-lexique ; vide = administration fermée.
    LEXICON_SERVICE_URL: str = "https://verbatile-lex-api.up.railway.app"
    LEXICON_SERVICE_KEY: str = ""
    # Journal d'audit (actions des joueurs et du système) : lignes effacées après ce délai.
    AUDIT_RETENTION_DAYS: int = 180
    # Suivi des erreurs (Sentry). Vide = désactivé.
    SENTRY_DSN: str = ""
    SENTRY_ENVIRONMENT: str = ""          # vide = APP_ENV
    SENTRY_TRACES_SAMPLE_RATE: float | None = None   # vide = 0.1 en production, 1.0 ailleurs
    # Paiements (Stripe). Clé secrète vide = boutique désactivée.
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    # Calcul automatique des taxes par Stripe Tax (à activer dans Stripe d'abord)
    STRIPE_AUTOMATIC_TAX: bool = False
    # Adresse du site (retour après paiement). Vide = première origine https d'ALLOWED_ORIGINS.
    PUBLIC_APP_URL: str = ""
    # Courriels du support technique (app/core/mailer.py). Rien de défini = aucun envoi.
    RESEND_API_KEY: str = ""              # API Resend (recommandé sur Railway)
    SMTP_HOST: str = ""                   # ou serveur SMTP
    SMTP_PORT: int = 587                  # 465 = SSL direct, sinon STARTTLS
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_STARTTLS: bool = True
    MAIL_FROM: str = ""                   # ex. « Verbatile <support@verbatile.app> »
    # Boîte qui reçoit les demandes de support. Vide = les adresses d'ADMIN_EMAILS.
    SUPPORT_EMAIL: str = ""

    @property
    def origins_list(self) -> list[str]:
        # rstrip("/") : une origine envoyée par le navigateur n'a jamais de « / » final
        return [o.strip().rstrip("/") for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]

    @property
    def public_app_url(self) -> str:
        if self.PUBLIC_APP_URL.strip():
            return self.PUBLIC_APP_URL.strip().rstrip("/")
        https = [o for o in self.origins_list if o.startswith("https://")]
        return https[0] if https else "http://localhost:5173"

    @property
    def hosts_list(self) -> list[str]:
        hosts = [_bare_host(h) for h in self.ALLOWED_HOSTS.split(",") if h.strip()]
        if self.RAILWAY_PUBLIC_DOMAIN:
            hosts.append(_bare_host(self.RAILWAY_PUBLIC_DOMAIN))
        return list(dict.fromkeys(h for h in hosts if h))   # sans doublons, ordre conservé

    @property
    def admin_emails(self) -> set[str]:
        return {e.strip().lower() for e in self.ADMIN_EMAILS.split(",") if e.strip()}

    @property
    def support_emails(self) -> list[str]:
        raw = self.SUPPORT_EMAIL.strip() or self.ADMIN_EMAILS
        return [e.strip() for e in raw.split(",") if e.strip()]

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    @property
    def db_enabled(self) -> bool:
        """La DB est activée seulement si DATABASE_URL est défini."""
        return bool(self.DATABASE_URL)

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()