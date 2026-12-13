import { useState } from 'react';
import { AuthModal } from './components/AuthModal.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ListEditorModal } from './components/ListEditorModal.tsx';
import { MangaReaderModal } from './components/MangaReaderModal.tsx';
import { Navbar } from './components/Navbar.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { BrowsePage } from './pages/BrowsePage.tsx';
import { DailyFeedPage } from './pages/DailyFeedPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { MangaPage } from './pages/MangaPage.tsx';
import { MediaDetailPage } from './pages/MediaDetailPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { SocialPage } from './pages/SocialPage.tsx';
import { StatsPage } from './pages/StatsPage.tsx';
import { TrackerPage } from './pages/TrackerPage.tsx';
import { WatchPage } from './pages/WatchPage.tsx';
import { WatchRoomPage } from './pages/WatchRoomPage.tsx';
import type { AppView, BrowseParams, MediaSummary, StreamAudioTrack } from './types.ts';

const STREAM_AUDIO_STORAGE_KEY = 'animeverse:stream-audio:v1';

function readStoredAudioTrack(): StreamAudioTrack {
  try {
    const raw = window.localStorage.getItem(STREAM_AUDIO_STORAGE_KEY);
    if (raw === 'dub-en' || raw === 'dub-hi' || raw === 'sub') return raw;
  } catch {
    // ignore
  }
  return 'sub';
}

function AnimeVerseShell() {
  const { user, myListMap, openAuthModal } = useAuth();
  const [activeView, setActiveView] = useState<AppView>('home');
  const [previousView, setPreviousView] = useState<AppView>('home');
  const [selectedMediaId, setSelectedMediaId] = useState<number | null>(null);
  const [watchMediaId, setWatchMediaId] = useState<number | null>(null);
  const [watchEpisode, setWatchEpisode] = useState<number | undefined>(undefined);
  const [watchAudio, setWatchAudio] = useState<StreamAudioTrack>(() => readStoredAudioTrack());
  const [readingManga, setReadingManga] = useState<{
    media: MediaSummary;
    initialChapter?: number;
  } | null>(null);
  const [selectedUsername, setSelectedUsername] = useState<string>('');
  const [browseParams, setBrowseParams] = useState<BrowseParams>({
    type: 'ANIME',
    sort: 'TRENDING_DESC',
  });
  const [editingMedia, setEditingMedia] = useState<MediaSummary | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const navigate = (view: AppView, param?: string) => {
    if (view === 'detail' && param) {
      const id = Number(param);
      if (Number.isInteger(id) && id > 0) {
        setPreviousView(activeView === 'detail' ? previousView : activeView);
        setSelectedMediaId(id);
        setActiveView('detail');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    if (view === 'profile' && param) {
      setSelectedUsername(param);
      setActiveView('profile');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectMedia = (mediaId: number) => {
    setPreviousView(activeView === 'detail' ? previousView : activeView);
    setSelectedMediaId(mediaId);
    setActiveView('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleChangeAudioTrack = (track: StreamAudioTrack) => {
    setWatchAudio(track);
    try {
      window.localStorage.setItem(STREAM_AUDIO_STORAGE_KEY, track);
    } catch {
      // ignore
    }
  };

  const handleWatchMedia = (mediaId: number, episode?: number, audio?: StreamAudioTrack) => {
    setPreviousView(activeView === 'watch-room' ? previousView : activeView);
    setWatchMediaId(mediaId);
    setWatchEpisode(episode);
    if (audio) {
      handleChangeAudioTrack(audio);
    }
    setActiveView('watch-room');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReadManga = (media: MediaSummary, initialChapter?: number) => {
    setReadingManga({ media, initialChapter });
  };

  const handleQuickTrack = (media: MediaSummary) => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    setEditingMedia(media);
  };

  const handleOpenBrowse = (params: BrowseParams) => {
    setBrowseParams(params);
    setActiveView('browse');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectProfile = (username: string) => {
    setSelectedUsername(username);
    setActiveView('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      <Navbar activeView={activeView} onNavigate={navigate} />

      <main className="flex-1">
        {activeView === 'home' && (
          <HomePage
            onSelectMedia={handleSelectMedia}
            onWatchMedia={handleWatchMedia}
            onReadManga={handleReadManga}
            onQuickTrack={handleQuickTrack}
            onOpenBrowse={handleOpenBrowse}
            onOpenDailyFeed={() => navigate('daily')}
            onOpenWatch={() => navigate('watch')}
            onOpenManga={() => navigate('manga')}
          />
        )}

        {activeView === 'daily' && (
          <DailyFeedPage
            onSelectMedia={handleSelectMedia}
            onWatchMedia={handleWatchMedia}
            onReadManga={handleReadManga}
            onQuickTrack={handleQuickTrack}
            onOpenWatch={() => navigate('watch')}
          />
        )}

        {activeView === 'watch' && (
          <WatchPage
            audioTrack={watchAudio}
            onChangeAudioTrack={handleChangeAudioTrack}
            onWatchMedia={handleWatchMedia}
            onSelectMedia={handleSelectMedia}
            onQuickTrack={handleQuickTrack}
            onOpenDailyFeed={() => navigate('daily')}
          />
        )}

        {activeView === 'watch-room' && watchMediaId !== null && (
          <WatchRoomPage
            mediaId={watchMediaId}
            initialEpisode={watchEpisode}
            audioTrack={watchAudio}
            onChangeAudioTrack={handleChangeAudioTrack}
            onBack={() =>
              setActiveView(previousView === 'watch-room' ? 'watch' : previousView)
            }
            onWatchMedia={handleWatchMedia}
            onSelectMedia={handleSelectMedia}
            onQuickTrack={handleQuickTrack}
          />
        )}

        {activeView === 'manga' && (
          <MangaPage
            onSelectMedia={handleSelectMedia}
            onReadManga={handleReadManga}
            onQuickTrack={handleQuickTrack}
            onOpenBrowse={handleOpenBrowse}
          />
        )}

        {activeView === 'browse' && (
          <BrowsePage
            initialParams={browseParams}
            onSelectMedia={handleSelectMedia}
            onQuickTrack={handleQuickTrack}
            onReadManga={handleReadManga}
          />
        )}

        {activeView === 'detail' && selectedMediaId !== null && (
          <MediaDetailPage
            mediaId={selectedMediaId}
            onBack={() => setActiveView(previousView === 'detail' ? 'home' : previousView)}
            onSelectMedia={handleSelectMedia}
            onWatchMedia={handleWatchMedia}
            onReadManga={handleReadManga}
            onQuickTrack={handleQuickTrack}
            onSelectProfile={handleSelectProfile}
            refreshSignal={refreshSignal}
          />
        )}

        {activeView === 'list' && (
          <TrackerPage
            onSelectMedia={handleSelectMedia}
            onEditEntry={handleQuickTrack}
            onReadManga={handleReadManga}
            onOpenBrowse={() => handleOpenBrowse({ type: 'ANIME', sort: 'TRENDING_DESC' })}
            refreshSignal={refreshSignal}
          />
        )}

        {activeView === 'social' && (
          <SocialPage
            onSelectMedia={handleSelectMedia}
            onSelectProfile={handleSelectProfile}
          />
        )}

        {activeView === 'stats' && (
          <StatsPage
            onOpenBrowse={() => handleOpenBrowse({ type: 'ANIME', sort: 'TRENDING_DESC' })}
            refreshSignal={refreshSignal}
          />
        )}

        {activeView === 'profile' && (selectedUsername || user?.username) && (
          <ProfilePage
            username={selectedUsername || user!.username}
            onSelectMedia={handleSelectMedia}
            onSelectProfile={handleSelectProfile}
            onOpenSettings={() => setActiveView('settings')}
          />
        )}

        {activeView === 'settings' && (
          <SettingsPage onAccountDeleted={() => setActiveView('home')} />
        )}

        {activeView === 'admin' && <AdminPage onSelectMedia={handleSelectMedia} />}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0F17]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Anime<span className="text-rose-600 dark:text-rose-500">Verse</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>Live metadata powered by the AniList GraphQL API</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => navigate('daily')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Daily Feed
            </button>
            <button
              type="button"
              onClick={() => navigate('watch')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Watch Free
            </button>
            <button
              type="button"
              onClick={() => handleOpenBrowse({ type: 'ANIME', sort: 'TRENDING_DESC' })}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Anime
            </button>
            <button
              type="button"
              onClick={() => navigate('manga')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Manga
            </button>
            <button
              type="button"
              onClick={() => setActiveView('social')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Community
            </button>
            <button
              type="button"
              onClick={() => setActiveView('admin')}
              className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Admin
            </button>
          </div>
        </div>
      </footer>

      <AuthModal />
      <OfflineIndicator />

      {editingMedia && (
        <ListEditorModal
          media={editingMedia}
          existingEntry={myListMap.get(editingMedia.id) ?? null}
          onClose={() => setEditingMedia(null)}
          onSaved={() => setRefreshSignal((s) => s + 1)}
        />
      )}

      {readingManga && (
        <MangaReaderModal
          media={readingManga.media}
          initialChapter={readingManga.initialChapter}
          onClose={() => setReadingManga(null)}
          onProgressSynced={() => setRefreshSignal((s) => s + 1)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <AnimeVerseShell />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
