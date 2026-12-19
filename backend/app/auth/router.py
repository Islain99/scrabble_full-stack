# app/auth/router.py

import time
import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from pydantic import BaseModel, ConfigDict, field_validator

from app.core.firebase import verify_firebase_token
from app.db.database import get_db
from app.db.models import User
from app.auth.dependencies import get_current_user
from app.audit import service as audit

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["Authentification"])
bearer_scheme = HTTPBearer(auto_error=True)


# ── Rate limiter en mémoire ────────────────────────────────────────
# Fenêtre glissante par IP. Sans dépendance externe.
# Convient pour Railway single-worker.
# Pour multi-workers → remplacer par Redis + slowapi.

class _SlidingWindowLimiter:
    def __init__(self, max_calls: int, window_seconds: int):
        self.max_calls = max_calls
        self.window_seconds = window_seconds
        self._timestamps: dict[str, list[float]] = defaultdict(list)

    def is_allowed(self, key: str) -> bool:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        # Purge des appels hors fenêtre
        self._timestamps[key] = [t for t in self._timestamps[key] if t > cutoff]
        if len(self._timestamps[key]) >= self.max_calls:
            return False
        self._timestamps[key].append(now)
        return True


# 10 appels / minute par IP sur /register et /login
_auth_limiter = _SlidingWindowLimiter(max_calls=10, window_seconds=60)
# Journal d'audit : une ligne par IP bloquée toutes les 10 minutes, une connexion par heure
_rate_limit_audit = audit.Throttle(600)
LOGIN_AUDIT_EVERY = 3600


def _get_client_ip(request: Request) -> str:
    """Extrait l'IP réelle en tenant compte des proxies Railway/Vercel."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _check_rate_limit(request: Request) -> None:
    """
    Dépendance FastAPI. Déclarée AVANT bearer_scheme et get_db dans les
    routes : un appel bloqué n'ouvre ni vérification de token ni session DB.
    """
    ip = _get_client_ip(request)
    if not _auth_limiter.is_allowed(ip):
        logger.warning("Rate limit atteint ip=%s", ip)
        if _rate_limit_audit.allow(ip):
            audit.write_soon("security.rate_limited", details={"route": request.url.path})
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Trop de tentatives. Réessayez dans une minute.",
            headers={"Retry-After": "60"},
        )


# ── Schemas ────────────────────────────────────────────────────────

class RegisterRequest(BaseModel):
    display_name: str

    @field_validator("display_name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Le pseudo doit contenir au moins 2 caractères.")
        if len(v) > 32:
            raise ValueError("Le pseudo ne peut pas dépasser 32 caractères.")
        return v


class UserOut(BaseModel):
    id: int
    firebase_uid: str
    email: str
    display_name: str
    first_name: str | None
    last_name: str | None
    age: int | None
    country: str | None
    avatar_url: str | None
    bio: str | None
    auth_provider: str
    is_verified: bool
    profile_complete: bool
    games_played: int
    games_won: int
    total_score: int
    best_score: int
    best_word: str | None
    best_word_score: int
    average_score: float
    win_rate: float
    is_admin: bool = False      # messagerie : modération du salon universel
    # Multijoueur (lot 7) : statistiques séparées et cote Elo
    mp_rating: int = 1200
    mp_peak_rating: int = 1200
    mp_games: int = 0
    mp_wins: int = 0
    mp_draws: int = 0
    mp_best_score: int = 0
    mp_win_rate: float = 0.0
    # Confidentialité (lot 8) : mes réglages « qui voit quoi »
    privacy: dict = {}
    # Lot A3 : niveau d'abonnement en vigueur (None = niveau par défaut) et crédits
    tier_id: int | None = None
    tier_expires_at: datetime | None = None
    credits: int = 0
    created_at: datetime
    last_login_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @classmethod
    def from_user(cls, user: "User") -> "UserOut":
        return cls(
            id=user.id,
            firebase_uid=user.firebase_uid,
            email=user.email,
            display_name=user.display_name,
            first_name=user.first_name,
            last_name=user.last_name,
            age=user.age,
            country=user.country,
            avatar_url=user.avatar_url,
            bio=user.bio,
            auth_provider=user.auth_provider,
            is_verified=user.is_verified,
            profile_complete=user.profile_complete,
            games_played=user.games_played,
            games_won=user.games_won,
            total_score=user.total_score,
            best_score=user.best_score,
            best_word=user.best_word,
            best_word_score=user.best_word_score,
            average_score=user.average_score,
            win_rate=user.win_rate,
            is_admin=bool(getattr(user, "is_admin", False)),
            mp_rating=user.mp_rating or 1200,
            mp_peak_rating=user.mp_peak_rating or 1200,
            mp_games=user.mp_games or 0,
            mp_wins=user.mp_wins or 0,
            mp_draws=user.mp_draws or 0,
            mp_best_score=user.mp_best_score or 0,
            mp_win_rate=user.mp_win_rate,
            privacy=_privacy_of(user),
            tier_id=user.effective_tier_id(),
            tier_expires_at=user.tier_expires_at if user.effective_tier_id() else None,
            credits=user.credits or 0,
            created_at=user.created_at,
            last_login_at=user.last_login_at,
        )


def _privacy_of(user) -> dict:
    from app.users.privacy import settings_of        # import tardif : pas de cycle
    return settings_of(user).model_dump()


def _promote_if_listed(user: User) -> bool:
    """Dashboard admin : l'e-mail figure dans ADMIN_EMAILS → administrateur."""
    from app.core.config import get_settings
    if not user.is_admin and (user.email or "").lower() in get_settings().admin_emails:
        user.is_admin = True
        logger.info("Utilisateur %s promu administrateur (ADMIN_EMAILS).", user.firebase_uid)
        return True
    return False


def _audit_login(db: AsyncSession, user: User, previous_login: Optional[datetime], promoted: bool) -> None:
    """Connexion consignée au plus une fois par heure (l'appli rappelle /login à chaque ouverture)."""
    if previous_login is None or (datetime.now(timezone.utc) - _aware(previous_login)).total_seconds() >= LOGIN_AUDIT_EVERY:
        audit.record(db, "account.login", actor=user, details={"provider": user.auth_provider})
    if promoted:
        audit.record(db, "security.admin_from_config", actor=user, target_type="user", target_id=user.id)


async def _apply_privacy_defaults(db: AsyncSession, user: User) -> None:
    """Lot A2 : un nouveau compte reçoit les défauts de confidentialité de l'administrateur."""
    from app.appconfig.catalog import privacy_defaults
    from app.appconfig.service import get_policy
    for column, value in privacy_defaults(await get_policy(db)).items():
        setattr(user, column, value)


async def _credits_on_login(db: AsyncSession, user: User, *, new: bool) -> None:
    """
    Lot A3 : bonus d'inscription (nouveau compte) et de connexion quotidienne.
    Jamais bloquant : un souci de crédits ne doit pas empêcher de se connecter.
    """
    from app.economy import service as economy
    try:
        async with db.begin_nested():
            if new:
                await economy.earn_signup(db, user)
            await economy.earn_daily(db, user)
    except Exception as exc:
        logger.warning("Crédits de connexion non versés (user %s) : %s", user.id, exc)


class LoginResponse(BaseModel):
    user: UserOut
    is_new_user: bool


async def _find_user(db: AsyncSession, firebase_uid: str) -> User | None:
    result = await db.execute(select(User).where(User.firebase_uid == firebase_uid))
    return result.scalar_one_or_none()


def _aware(dt: datetime) -> datetime:
    """SQLite (tests) renvoie des dates sans fuseau : on les considère en UTC."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _default_name(decoded: dict) -> str:
    """Pseudo donné à un compte créé par /login (Google, ou inscription pas encore finie)."""
    email = decoded.get("email", "")
    return (decoded.get("name") or email.split("@")[0] or "Joueur")[:64]


async def _find_or_create(db: AsyncSession, decoded: dict, display_name: str) -> tuple[User, bool]:
    """
    Renvoie (compte, créé ?) pour un jeton Firebase vérifié.

    À l'inscription, le navigateur appelle /login (changement d'état Firebase)
    et /register presque en même temps : les deux peuvent tenter de créer le
    même compte. Le second insert viole l'unicité de firebase_uid ; on reprend
    alors le compte que l'autre requête vient de créer, au lieu d'une erreur 500.
    """
    firebase_uid = decoded["uid"]
    user = await _find_user(db, firebase_uid)
    if user:
        return user, False

    email = decoded.get("email", "")
    result = await db.execute(select(User).where(User.email == email))
    if result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Un compte avec cet email existe déjà (autre méthode de connexion).",
        )

    user = User(
        firebase_uid=firebase_uid,
        email=email,
        display_name=display_name,
        avatar_url=decoded.get("picture"),
        auth_provider=decoded.get("firebase", {}).get("sign_in_provider", "email"),
        is_verified=decoded.get("email_verified", False),
        is_admin=False,
    )
    _promote_if_listed(user)
    await _apply_privacy_defaults(db, user)
    try:
        async with db.begin_nested():          # point de sauvegarde : la session reste utilisable
            db.add(user)
            await db.flush()
    except IntegrityError:
        existing = await _find_user(db, firebase_uid)
        if existing is None:                   # conflit sur l'email, pas une création simultanée
            raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                                detail="Un compte avec cet email existe déjà.")
        return existing, False

    await db.refresh(user)
    await _credits_on_login(db, user, new=True)
    audit.record(db, "account.register", actor=user, target_type="user", target_id=user.id,
                 details={"provider": user.auth_provider})
    if user.is_admin:
        audit.record(db, "security.admin_from_config", actor=user, target_type="user", target_id=user.id)
    logger.info("Nouvel utilisateur : uid=%s provider=%s", firebase_uid, user.auth_provider)
    return user, True


async def _verify(credentials: HTTPAuthorizationCredentials) -> dict:
    try:
        return verify_firebase_token(credentials.credentials)
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token Firebase invalide.")


# ── Routes ─────────────────────────────────────────────────────────

@router.post("/register", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    _rl: None = Depends(_check_rate_limit),  # en premier : avant token et DB
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
):
    decoded = await _verify(credentials)
    user, created = await _find_or_create(db, decoded, payload.display_name)
    if not created:
        # Compte créé une seconde plus tôt par /login, avec le pseudo par défaut :
        # c'est bien cette inscription, on garde le pseudo choisi.
        fresh = (datetime.now(timezone.utc) - _aware(user.created_at)).total_seconds() < 600
        if fresh and user.games_played == 0 and user.display_name == _default_name(decoded):
            user.display_name = payload.display_name
        previous = user.last_login_at
        user.last_login_at = datetime.now(timezone.utc)
        promoted = _promote_if_listed(user)
        await _credits_on_login(db, user, new=False)
        _audit_login(db, user, previous, promoted)
    return LoginResponse(user=UserOut.from_user(user), is_new_user=created)


@router.post("/login", response_model=LoginResponse)
async def login(
    _rl: None = Depends(_check_rate_limit),  # en premier : avant token et DB
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
):
    decoded = await _verify(credentials)
    user, created = await _find_or_create(db, decoded, _default_name(decoded))
    if not created:
        previous = user.last_login_at
        user.last_login_at = datetime.now(timezone.utc)
        promoted = _promote_if_listed(user)
        await _credits_on_login(db, user, new=False)
        _audit_login(db, user, previous, promoted)
    return LoginResponse(user=UserOut.from_user(user), is_new_user=created)


@router.get("/me", response_model=UserOut)
async def me(current_user: User = Depends(get_current_user)):
    return UserOut.from_user(current_user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(current_user: User = Depends(get_current_user)):
    """Logout côté serveur — la révocation Firebase est gérée côté client."""
    logger.info("Logout : user_id=%s", current_user.id)