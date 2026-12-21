// src/components/Navbar.jsx
import React, { useEffect, useState } from 'react';
import { useIsMobile } from '../hooks/useViewport';
import { useScrollHints } from '../hooks/useScrollHints';
import { useAuth }     from '../context/AuthContext';
import { useTheme }    from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { stopPresence } from '../utils/presence';
import { NotificationBell } from './Notifications';
import { useEconomy } from '../context/EconomyContext';
import { useShopOpen } from '../context/AppConfigContext';
import { useNotifications } from '../context/NotificationsContext';
import PalettePicker from './settings/PalettePicker';
import TierBadge from './TierBadge';
import BrandLogo from './ui/BrandLogo';

// Icônes thème (inchangées)
const ThemeIcons = { light: '☀️', dark: '🌙', system: '⚙️' };

export default function Navbar() {
  const { user, isAuthenticated, logout, loading } = useAuth();
  const { preference, setTheme, THEMES, PALETTES } = useTheme();
  const { t, language, setLanguage, availableLanguages } = useLanguage();
  const { unreadMessages } = useNotifications();   // lot 6 : non-lus de la messagerie
  const { credits } = useEconomy();                 // lot A3 : solde de crédits
  const shopOpen = useShopOpen();                   // boutique, ou page Don (monétisation désactivée)
  const isMobile = useIsMobile();
  const rawHash = (window.location.hash || '#/').split('?')[0];
  // Toutes les pages du dashboard (#/admin/…) allument le lien « Admin »
  const currentHash = rawHash.startsWith('#/admin/') ? '#/admin' : rawHash;

  // Labels traduits (recalculés à chaque render, donc réactifs au changement de langue)
  const ThemeLabels = {
    light:  t('theme_light'),
    dark:   t('theme_dark'),
    system: t('theme_system'),
  };

  const NAV_LINKS = [
    { label: t('nav_play'),      hash: '#/'            },
    { label: t('nav_multiplayer'), hash: '#/multiplayer', authOnly: true },
    { label: t('nav_friends'),   hash: '#/friends', authOnly: true },
    { label: t('nav_messages'),  hash: '#/messages', authOnly: true, badge: unreadMessages },
    { label: t('nav_leaderboard'), hash: '#/leaderboard' },
    { label: t('dict_nav'),      hash: '#/dictionnaires' },
  ];
  // Compte (menu de l'avatar sur ordinateur, volet sur téléphone)
  const ACCOUNT_LINKS = [
    { label: t('nav_profile'),   hash: '#/profile', authOnly: true },
    shopOpen ? { label: t('nav_shop'), hash: '#/shop', authOnly: true } : { label: t('nav_donate'), hash: '#/donate', authOnly: true },
    { label: t('nav_purchases'), hash: '#/purchases', authOnly: true },
    { label: t('nav_settings'),  hash: '#/settings'  },
    { label: t('nav_support'),   hash: '#/support'   },
    // Dashboard administrateur : visible des seuls administrateurs
    ...(user?.is_admin ? [{ label: t('nav_admin'), hash: '#/admin', authOnly: true }] : []),
  ];

  // Lot A2 : seules les options que l'administrateur laisse au choix ; une seule → sélecteur masqué
  const LANGUAGES = [
    { value: 'fr', emoji: '🇫🇷' },
    { value: 'en', emoji: '🇬🇧' },
  ].filter(l => availableLanguages.includes(l.value));
  const canPickLanguage = LANGUAGES.length > 1;
  const canPickTheme = THEMES.length > 1;
  const canPickPalette = PALETTES.length > 1;

  const handleLogout = async () => {
    await stopPresence();   // tant que le jeton est valide : « hors ligne » pour les amis
    await logout();
    window.location.hash = '#/login';
  };

  if (loading) return null;

  if (isMobile) {
    return (
      <MobileNavbar
        links={[
          ...[...NAV_LINKS, ...ACCOUNT_LINKS].filter(l => !l.authOnly || isAuthenticated),
          ...(isAuthenticated ? [{ label: `${t('nav_credits')} · 🪙 ${credits ?? '…'}`, hash: '#/credits' }] : []),
        ]}
        currentHash={currentHash}
        languages={canPickLanguage ? LANGUAGES : []}
        language={language}
        setLanguage={setLanguage}
        themes={canPickTheme ? THEMES : []}
        canPickPalette={canPickPalette}
        themeIcons={ThemeIcons}
        themeLabels={ThemeLabels}
        preference={preference}
        setTheme={setTheme}
        isAuthenticated={isAuthenticated}
        user={user}
        onLogout={handleLogout}
        t={t}
      />
    );
  }

  return (
    <nav className="app-navbar" aria-label={t('nav_main')}>
      <a href="#/" className="app-nav-brand" aria-label="Verbatile">
        <BrandLogo size={34} className="app-nav-wordmark" />
      </a>

      <NavLinks links={NAV_LINKS.filter(l => !l.authOnly || isAuthenticated)} currentHash={currentHash} t={t} />

      <div className="app-nav-actions">
        {isAuthenticated ? (
          <>
            {credits !== null && (
              <a href="#/credits" className="nav-credits" aria-current={currentHash === '#/credits' ? 'page' : undefined}
                 title={t('nav_credits')} aria-label={t('nav_credits_aria', { count: credits })}>
                <span aria-hidden="true">🪙</span> {credits}
              </a>
            )}
            <NotificationBell />
            <AccountMenu
              user={user}
              currentHash={currentHash}
              languages={canPickLanguage ? LANGUAGES : []}
              language={language}
              setLanguage={setLanguage}
              themes={canPickTheme ? THEMES : []}
              canPickPalette={canPickPalette}
              themeIcons={ThemeIcons}
              themeLabels={ThemeLabels}
              preference={preference}
              setTheme={setTheme}
              onLogout={handleLogout}
              t={t}
            />
          </>
        ) : (
          <>
            <a href="#/login" className="app-nav-link">{t('nav_login')}</a>
            <a href="#/register" className="app-nav-cta">{t('nav_register')}</a>
          </>
        )}
      </div>
    </nav>
  );
}

// ── Menu du compte (ordinateur et tablette) ──────────────────────
// Tout ce qui concerne le joueur, et non la partie : profil, boutique,
// paramètres, apparence, langue, administration, déconnexion.

function AccountMenu({
  user, currentHash, languages, language, setLanguage, themes, canPickPalette,
  themeIcons, themeLabels, preference, setTheme, onLogout, t,
}) {
  const [open, setOpen] = useState(false);
  const shopOpen = useShopOpen();
  const buttonRef = React.useRef(null);
  const menuRef = React.useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    const onClick = (e) => {
      if (!menuRef.current?.contains(e.target) && !buttonRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);

  // Changer de page ferme le menu
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, []);

  const links = [
    { hash: '#/profile', label: t('nav_profile') },
    shopOpen ? { hash: '#/shop', label: t('nav_shop') } : { hash: '#/donate', label: t('nav_donate') },
    { hash: '#/purchases', label: t('nav_purchases') },
    { hash: '#/settings', label: t('nav_settings') },
    { hash: '#/support', label: t('nav_support') },
    ...(user?.is_admin ? [{ hash: '#/admin', label: t('nav_admin') }] : []),
  ];
  const initial = user?.display_name?.[0]?.toUpperCase() ?? '?';

  return (
    <div className="acct">
      <button ref={buttonRef} type="button" className="acct-btn" aria-haspopup="true" aria-expanded={open}
              aria-label={t('nav_account', { name: user?.display_name ?? '' })} onClick={() => setOpen(v => !v)}>
        <span className="acct-avatar" aria-hidden="true">
          {user?.avatar_url ? <img src={user.avatar_url} alt="" /> : initial}
        </span>
        <span className="acct-name">{user?.display_name}</span>
        <span className="acct-caret" aria-hidden="true">▾</span>
      </button>

      {open && (
        <div ref={menuRef} className="acct-menu">
          <div className="acct-head">
            <span className="acct-avatar acct-avatar--lg" aria-hidden="true">
              {user?.avatar_url ? <img src={user.avatar_url} alt="" /> : initial}
            </span>
            <span className="acct-head-name">
              {user?.display_name} <TierBadge tierId={user?.tier_id ?? null} />
            </span>
          </div>

          <nav className="acct-links" aria-label={t('nav_account_links')}>
            {links.map(l => (
              <a key={l.hash} href={l.hash} className="acct-link"
                 aria-current={currentHash === l.hash ? 'page' : undefined}>{l.label}</a>
            ))}
          </nav>

          {(themes.length > 0 || canPickPalette) && (
            <div className="acct-section">
              <span className="acct-label">{t('nav_appearance')}</span>
              {themes.length > 0 && (
                <div className="acct-seg" role="radiogroup" aria-label={t('nav_appearance')}>
                  {themes.map(theme => (
                    <button key={theme} type="button" role="radio" aria-checked={preference === theme}
                            className="acct-seg-btn" onClick={() => setTheme(theme)} title={themeLabels[theme]}>
                      <span aria-hidden="true">{themeIcons[theme]}</span> {themeLabels[theme]}
                    </button>
                  ))}
                </div>
              )}
              {canPickPalette && <PalettePicker variant="compact" />}
            </div>
          )}

          {languages.length > 0 && (
            <div className="acct-section">
              <span className="acct-label">{t('nav_language')}</span>
              <div className="acct-seg" role="radiogroup" aria-label={t('nav_language')}>
                {languages.map(l => (
                  <button key={l.value} type="button" role="radio" aria-checked={language === l.value}
                          className="acct-seg-btn" onClick={() => setLanguage(l.value)}>
                    {l.value === 'fr' ? 'Français' : 'English'}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button type="button" className="acct-logout" onClick={onLogout}>{t('nav_logout')}</button>
        </div>
      )}
    </div>
  );
}

// ── Version téléphone ─────────────────────────────────────────────
// Une seule ligne (logo + page courante + bouton menu). Le menu s'ouvre
// en volet sous la barre : navigation, langue, apparence, compte.

// ── Destinations (ordinateur et tablette) ─────────────────────────
// Quand la barre est trop étroite, les liens défilent à l'horizontale :
// des dégradés et des flèches montrent qu'il en reste à gauche ou à droite,
// et la page courante est ramenée dans la partie visible.

function NavLinks({ links, currentHash, t }) {
  const { ref, start, end, scrollByPage } = useScrollHints('x', [links.length]);

  useEffect(() => {
    const active = ref.current?.querySelector('[aria-current="page"]');
    active?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [currentHash, ref]);

  return (
    <div className="app-nav-scroll" data-start={start || undefined} data-end={end || undefined}>
      {start && (
        <button type="button" className="app-nav-arrow app-nav-arrow--prev" aria-label={t('nav_scroll_prev')}
                onClick={() => scrollByPage(-1)}>‹</button>
      )}
      <div ref={ref} className="app-nav-links">
        {links.map((link, i) => (
          <a key={link.hash} href={link.hash} className="app-nav-link" style={{ '--i': i }}
             aria-current={currentHash === link.hash ? 'page' : undefined}>
            {link.label}
            {link.badge > 0 && <span className="nav-badge" aria-label={t('msg_unread', { count: link.badge })}>{link.badge > 99 ? '99+' : link.badge}</span>}
          </a>
        ))}
      </div>
      {end && (
        <button type="button" className="app-nav-arrow app-nav-arrow--next" aria-label={t('nav_scroll_next')}
                onClick={() => scrollByPage(1)}>›</button>
      )}
    </div>
  );
}

function MobileNavbar({
  links, currentHash, languages, language, setLanguage,
  themes, themeIcons, themeLabels, preference, setTheme, canPickPalette,
  isAuthenticated, user, onLogout, t,
}) {
  const [open, setOpen] = useState(false);
  const current = links.find(l => l.hash === currentHash);
  const { ref: sheetRef, end: sheetEnd, start: sheetStart, scrollByPage: scrollSheet } = useScrollHints('y', [open]);

  // Fermer le volet : changement de page ou touche Échap
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onHash = () => setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('hashchange', onHash);
    };
  }, [open]);

  return (
    <>
      <nav className="mnav" aria-label="Navigation">
        <div style={{ display: 'flex', alignItems: 'baseline', minWidth: 0 }}>
          <a href="#/" className="mnav-logo" aria-label="Verbatile"><BrandLogo size={26} /></a>
          {current && <span className="mnav-page">{current.label}</span>}
        </div>
        <div className="mnav-right">
        {isAuthenticated && <NotificationBell variant="mobile" />}
        <button
          type="button"
          className="mnav-toggle"
          aria-expanded={open}
          aria-controls="mnav-sheet"
          aria-label={t('nav_menu')}
          onClick={() => setOpen(o => !o)}
        >
          {open ? '✕' : '☰'}
        </button>
        </div>
      </nav>

      {open && (
        <>
          <div className="mnav-backdrop" onClick={() => setOpen(false)} />
          <div id="mnav-sheet" ref={sheetRef} className="mnav-sheet"
               data-start={sheetStart || undefined} data-end={sheetEnd || undefined}>
            <div className="mnav-links">
              {links.map((link, i) => (
                <a
                  key={link.hash}
                  href={link.hash}
                  className="mnav-link"
                  style={{ '--i': i }}
                  aria-current={currentHash === link.hash ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  {link.label}
            {link.badge > 0 && <span className="nav-badge" aria-label={t('msg_unread', { count: link.badge })}>{link.badge > 99 ? '99+' : link.badge}</span>}
                </a>
              ))}
            </div>

            {languages.length > 0 && <div className="mnav-row" role="group" aria-label={t('nav_language')}>
              <span className="mnav-row-label">{t('nav_language')}</span>
              {languages.map(l => (
                <button
                  key={l.value}
                  type="button"
                  className="mnav-chip"
                  aria-pressed={language === l.value}
                  onClick={() => setLanguage(l.value)}
                >
                  <span aria-hidden="true">{l.emoji}</span>
                  {l.value === 'fr' ? 'Français' : 'English'}
                </button>
              ))}
            </div>}

            {themes.length > 0 && <div className="mnav-row" role="group" aria-label={t('nav_appearance')}>
              <span className="mnav-row-label">{t('nav_appearance')}</span>
              {themes.map(theme => (
                <button
                  key={theme}
                  type="button"
                  className="mnav-chip"
                  aria-pressed={preference === theme}
                  onClick={() => setTheme(theme)}
                >
                  <span aria-hidden="true">{themeIcons[theme]}</span>
                  {themeLabels[theme]}
                </button>
              ))}
            </div>}

            {canPickPalette && <div className="mnav-row">
              <span className="mnav-row-label">{t('nav_palette')}</span>
              <PalettePicker variant="compact" />
            </div>}

            <div className="mnav-row">
              {isAuthenticated ? (
                <>
                  <span className="mnav-row-label">{user?.display_name}</span>
                  <button type="button" className="mnav-chip mnav-chip--danger" onClick={onLogout}>
                    {t('nav_logout')}
                  </button>
                </>
              ) : (
                <>
                  <a href="#/login" className="mnav-chip" onClick={() => setOpen(false)}>{t('nav_login')}</a>
                  <a href="#/register" className="mnav-chip mnav-chip--primary" onClick={() => setOpen(false)}>{t('nav_register')}</a>
                </>
              )}
            </div>

            {/* Indice de défilement : il reste des options plus bas */}
            {sheetEnd && (
              <button type="button" className="mnav-more" onClick={() => scrollSheet(1)}>
                <span>{t('nav_scroll_more')}</span>
                <span className="mnav-more-arrow" aria-hidden="true">⌄</span>
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
