// src/App.jsx
// Rôle unique : providers + routing hash-based.
// Toute la logique de jeu est dans src/hooks/useGameLogic.js
// Tout le rendu du jeu est dans src/pages/GamePage.jsx

import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { startPresence, stopPresence } from './utils/presence';
import { NotificationsProvider } from './context/NotificationsContext';
import { InviteBanner } from './components/Notifications';
import { ThemeProvider }    from './context/ThemeContext';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { AppConfigProvider, useShopOpen } from './context/AppConfigContext';
import { EconomyProvider } from './context/EconomyContext';

import Navbar         from './components/Navbar';
import AnnouncementBar from './components/AnnouncementBar';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary  from './components/ErrorBoundary';
import { setMonitoringUser } from './monitoring';

// La page de jeu est l'accueil : chargée tout de suite.
import GamePage       from './pages/GamePage';

// Les autres pages sont téléchargées seulement quand on les ouvre.
// Le multijoueur emporte la base temps réel Firebase, le profil Firebase
// Storage : ni l'un ni l'autre ne pèse plus sur le premier chargement.
const ProfilePage     = lazy(() => import('./pages/ProfilePage'));
const SettingsPage    = lazy(() => import('./pages/SettingsPage'));
const LoginPage       = lazy(() => import('./pages/LoginPage'));
const RegisterPage    = lazy(() => import('./pages/RegisterPage'));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage'));
const MultiplayerPage = lazy(() => import('./pages/MultiplayerPage'));
const FriendsPage     = lazy(() => import('./pages/FriendsPage'));
const MessagesPage    = lazy(() => import('./pages/MessagesPage'));
const PrivacyPage     = lazy(() => import('./pages/PrivacyPage'));
// Dashboard administrateur : jamais téléchargé par les joueurs ordinaires
const AdminPage       = lazy(() => import('./pages/AdminPage'));
const CreditsPage     = lazy(() => import('./pages/CreditsPage'));
const ShopPage        = lazy(() => import('./pages/ShopPage'));
const PurchasesPage        = lazy(() => import('./pages/PurchasesPage'));
// Monétisation désactivée par l'administrateur : la page Don remplace la boutique
const DonatePage      = lazy(() => import('./pages/DonatePage'));
const TermsPage       = lazy(() => import('./pages/TermsPage'));
// Support technique : ouvert aux invités (problème de connexion…)
const SupportPage     = lazy(() => import('./pages/SupportPage'));
// Dictionnaires (phase 5) : ouverts à tous, sauf si l'administrateur les réserve aux connectés
const DictionariesPage = lazy(() => import('./pages/DictionariesPage'));

import './index.css';
import './styles/mobile.css';
import './styles/desktop.css';
import './styles/navbar.css';
import './styles/game.css';
import './styles/payments.css';
import './styles/account.css';
import './styles/motion.css';
import './styles/modern.css';
import './styles/dictionary.css';
import { MotionSync } from './hooks/useMotion';
import { BrandLoader } from './components/ui/BrandLogo';
import { listenPushClicks } from './utils/push';
import { TutorialProvider } from './context/TutorialContext';

// ── Router hash-based ─────────────────────────────────────────────

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onHash = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return hash;
}

// Affiché le temps de télécharger une page (souvent imperceptible)
function PageLoader() {
  const { t } = useLanguage();
  return (
    <div
      role="status"
      style={{
        minHeight: '50vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column', gap: '14px',
        fontFamily: "'Libre Baskerville', Georgia, serif", fontStyle: 'italic',
        color: 'var(--text-muted)',
      }}
    >
      <BrandLoader size={56} />
      {t('common_loading')}
    </div>
  );
}

// Présence en ligne (lot 4) : visible des amis tant que le joueur est connecté
function PresenceKeeper() {
  const { user } = useAuth();
  const uid = user?.firebase_uid ?? null;
  // Lot 8 : présence masquée → rien n'est publié (et le serveur ferme la lecture)
  const hidden = user?.privacy?.presence === 'nobody';
  useEffect(() => {
    if (!uid || hidden) return undefined;
    startPresence(uid);
    return () => stopPresence();
  }, [uid, hidden]);
  return null;
}

// Suivi des erreurs : les erreurs sont rattachées au joueur connecté (id interne)
function MonitoringUser() {
  const { user } = useAuth();
  const id = user?.id ?? null;
  useEffect(() => { setMonitoringUser(id); }, [id]);
  return null;
}

// Notifications push (lot 7) : un appui sur une notification ouvre la bonne page
function PushClickListener() {
  useEffect(() => listenPushClicks(), []);
  return null;
}

function Router() {
  const hash = useHashRoute();
  // Paramètres après « ? » ignorés pour le choix de la page (ex. #/multiplayer?code=ABC234)
  const route = hash.split('?')[0];
  const shopOpen = useShopOpen();

  const renderPage = () => {
    if (route === '#/login')       return <LoginPage />;
    if (route === '#/register')    return <RegisterPage />;
    if (route === '#/settings')    return <SettingsPage />;
    if (route === '#/leaderboard') return <LeaderboardPage />;
    if (route === '#/privacy')     return <PrivacyPage />;
    if (route === '#/terms')       return <TermsPage />;
    if (route === '#/support')     return <SupportPage />;
    if (route === '#/dictionnaires') return <DictionariesPage />;
    if (route === '#/multiplayer') return (
      <ProtectedRoute>
        <MultiplayerPage />
      </ProtectedRoute>
    );
    if (route === '#/friends') return (
      <ProtectedRoute>
        <FriendsPage />
      </ProtectedRoute>
    );
    if (route === '#/credits') return (
      <ProtectedRoute>
        <CreditsPage />
      </ProtectedRoute>
    );
    // Boutique ouverte ou page Don, selon le dashboard (les deux adresses mènent au bon endroit)
    if (route === '#/shop' || route === '#/donate') return (
      <ProtectedRoute>
        {shopOpen ? <ShopPage /> : <DonatePage />}
      </ProtectedRoute>
    );
    if (route === '#/purchases') return (
      <ProtectedRoute>
        <PurchasesPage />
      </ProtectedRoute>
    );
    if (route === '#/admin' || route.startsWith('#/admin/')) return (
      <ProtectedRoute>
        <AdminPage />
      </ProtectedRoute>
    );
    if (route === '#/messages') return (
      <ProtectedRoute>
        <MessagesPage />
      </ProtectedRoute>
    );

    return (
      <ProtectedRoute>
        {route === '#/profile' ? <ProfilePage /> : <GamePage />}
      </ProtectedRoute>
    );
  };

  return (
    <div>
      <PresenceKeeper />
      <MotionSync />
      <MonitoringUser />
      <PushClickListener />
      <Navbar />
      {/* Lot A4 : annonces de l'administrateur */}
      <AnnouncementBar />
      <InviteBanner />
      {/* Un plantage de page garde la navigation ; changer de page efface l'erreur */}
      <ErrorBoundary key={route} name="page">
        <Suspense fallback={<PageLoader />}>
          {/* Changement de page : la nouvelle page monte en fondu */}
          <div key={route} className="fx-page">
            {renderPage()}
          </div>
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function AppWithTutorial({ children }) {
  const { settings } = useSettings();
  return (
    <TutorialProvider settings={settings}>
      {children}
    </TutorialProvider>
  );
}

// ── Racine ────────────────────────────────────────────────────────

export default function App() {
  return (
    // Paramètres fixés par l'administrateur (lot A2) : lus par la langue, les réglages et le thème
    <AppConfigProvider>
      <LanguageProvider>
        <AuthProvider>
          {/* Lot A3 : crédits et abonnements (palettes premium lues par le thème) */}
          <EconomyProvider>
            <SettingsProvider>
              {/* Sous SettingsProvider : le thème est synchronisé avec les préférences du compte */}
              <ThemeProvider>
                <AppWithTutorial>
                  <NotificationsProvider>
                    <Router />
                  </NotificationsProvider>
                </AppWithTutorial>
              </ThemeProvider>
            </SettingsProvider>
          </EconomyProvider>
        </AuthProvider>
      </LanguageProvider>
    </AppConfigProvider>
  );
}
