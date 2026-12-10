# tests/test_config.py — domaines lus depuis les variables d'environnement
from app.core.config import Settings


def test_hosts_from_env_are_normalized_and_include_railway_domain():
    s = Settings(
        ALLOWED_HOSTS="https://api.exemple.com/, *.exemple.com,api.exemple.com",
        RAILWAY_PUBLIC_DOMAIN="mon-api.up.railway.app",
    )
    assert s.hosts_list == ["api.exemple.com", "*.exemple.com", "mon-api.up.railway.app"]


def test_origins_from_env_drop_trailing_slash():
    s = Settings(ALLOWED_ORIGINS="https://exemple.com/, https://www.exemple.com")
    assert s.origins_list == ["https://exemple.com", "https://www.exemple.com"]


def test_defaults_contain_no_production_domain():
    s = Settings(_env_file=None, ALLOWED_ORIGINS=Settings.model_fields["ALLOWED_ORIGINS"].default)
    assert not any("vercel" in o or "railway" in o for o in s.origins_list)
