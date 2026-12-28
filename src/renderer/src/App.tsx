import {AutomaticLyrics} from "@/components/player/LyricsPanel";
import "@/components/settings/taste.css";
import {DislikeNotice} from "@/components/player/Taste";
import Glass from "@/design/Glass";
import WetGlass from "@/design/WetGlass";
import { MiniPlayer } from "@/design/Deck";
import "./styles/atelier.css";
import { useStudio, useDesign } from "@/design/store";
import { useT } from "@/i18n";
import CatalogPlayer, { useCatalogPlayer } from "@/components/player/CatalogPlayer";
import { lazy, Suspense } from "react";
import { motion } from "framer-motion";
import LivingBackdrop from "@/components/deco/LivingBackdrop";
import Weather from "@/components/deco/Weather";
import SvgDefs from "@/components/deco/SvgDefs";
import NowPlaying from "@/components/player/NowPlaying";
import AppearancePopover from "@/components/studio/AppearancePopover";
import StudioPlayerBar from "@/components/studio/PlayerBar";
import StudioQueue from "@/components/studio/Queue";
import StudioSidebar from "@/components/studio/Sidebar";
import StudioTitleBar from "@/components/studio/TitleBar";
import { useUi } from "@/state/ui";
import ScreenBoundary from "@/components/ui/ScreenBoundary";
import History from "@/screens/History";
import Local from "@/screens/Local";
import Home from "@/screens/Home";
import Login from "@/screens/Login";
import { Albums, Following, Stations } from "@/screens/Library";
import SendSheet from "@/components/social/SendSheet";
import InviteFloat from "@/components/room/Invites";
import RoomSheet from "@/components/room/RoomSheet";
import SkipNotice from "@/components/player/SkipNotice";
import UpdateNotice from "@/components/UpdateNotice";
import ReportNotice from "@/components/ReportNotice";
import Feed from "@/screens/Feed";
import Likes from "@/screens/Likes";
import Playlist from "@/screens/Playlist";
import Playlists from "@/screens/Playlists";
import Profile from "@/screens/Profile";
import Search from "@/screens/Search";
import Track from "@/screens/Track";
import TrackMenu from "@/components/tracks/TrackMenu";
import Toast from "@/components/ui/Toast";
import PlaylistPicker from "@/components/tracks/PlaylistPicker";
import CheckDialog from "@/components/CheckDialog";
import Dialog from "@/components/Dialog";
import { useNav, type Route } from "@/state/nav";

const Top = lazy(() => import("@/screens/Top"));
const Settings = lazy(() => import("@/screens/Settings"));
const Import = lazy(() => import("@/screens/Import"));
const Workshop = lazy(() => import("@/screens/Workshop"));
const Moderation = lazy(() => import("@/screens/Moderation"));
const Inbox = lazy(() => import("@/screens/Inbox"));

function ScreenFor({ route }: { route: Route }) {
  switch (route.name) {
    case "home":
      return <Home />;
    case "likes":
      return <Likes />;
    case "feed":
      return <Feed />;
    case "playlists":
      return <Playlists />;
    case "playlist":
      return <Playlist id={route.id} />;
    case "track":
      return <Track id={route.id} />;
    case "profile":
      return <Profile userId={route.userId} />;
    case "history":
      return <History />;
    case "top":
      return <Top />;
    case "local":
      return <Local />;
    case "search":
      return <Search />;
    case "albums":
      return <Albums />;
    case "stations":
      return <Stations />;
    case "following":
      return <Following />;
    case "inbox":
      return <Inbox />;
    case "workshop":
      return <Workshop />;
    case "settings":
      return <Settings />;
    case "moderation":
      return <Moderation />;
    case "signin":
      return <Login />;
    case "import":
      return <Import />;
  }
}

function Page() {
  const route = useNav((s) => s.route);
  return (
    // short screen transition (~180 ms)
    <motion.div
      key={JSON.stringify(route)}
      className="h-full"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <ScreenBoundary>
        <Suspense fallback={<div role="progressbar" className="h-0.5 w-1/3 bg-glow" />}>
          <ScreenFor route={route} />
        </Suspense>
      </ScreenBoundary>
    </motion.div>
  );
}

/**
 * The window: title bar with search, sidebar, the page, the queue on the right, the player, over the living
 * background. While the workshop takes its picture of the look (`posing`), the page and the toasts step aside so
 * the background shows in the middle.
 */
export default function App() {
  const preview = useStudio((s) => s.preview);
  const a = useT().atelier;
  const mode = useDesign((s) => s.design.mini.mode);
  const footer = mode === "classic" || mode === "combined";
  const timeline=useDesign(s=>s.design.timeline);
  const external = useCatalogPlayer((s) => !!s.current);
  const full = useUi((s) => s.fullOpen);
  const sideQueue = useUi((s) => s.sideQueue);
  const posing = useUi((s) => s.posing);
  return (
    <>
      <SvgDefs />
      <Glass />
      <LivingBackdrop />
      <TrackMenu />
      <PlaylistPicker />
      <CheckDialog />
      <SendSheet />
      <RoomSheet />
      <InviteFloat />
      <SkipNotice />
      {!posing && <UpdateNotice />}
      {!posing && !full && <ReportNotice />}
      <div
        style={{ gridTemplateRows: external ? "44px minmax(0,1fr) auto" : footer ? timeline.style==="cat"?"44px minmax(0,1fr) "+(58+timeline.size)+"px":undefined : "44px minmax(0,1fr) 0px" }}
        className={`s-shell relative z-10${sideQueue ? " with-queue" : ""}${full ? " full-open" : ""}`}
      >
        <StudioTitleBar />
        <StudioSidebar />
        <main className="relative flex min-h-0 min-w-0 overflow-hidden">
          <div className="studio-page min-w-0 min-h-0 flex-1" style={{ visibility: preview ? "hidden" : undefined }}>
            {!posing && <Page />}
          </div>
          {!external && !posing && mode !== "classic" && <MiniPlayer />}
          {preview && (
            <button className="s-btn s-glass absolute left-2 top-3 z-30" onClick={() => useStudio.setState({ preview: false })}>
              {a.back} · Esc
            </button>
          )}
          {!posing && <Toast />}
        </main>
        {sideQueue && <StudioQueue />}
        {external ? <CatalogPlayer /> : footer && <StudioPlayerBar />}
        <NowPlaying />
      </div>
      {!posing && (
        <>
          <Weather />
          <WetGlass />
        </>
      )}
      <AutomaticLyrics/>
      <DislikeNotice/>
      <AppearancePopover />
      <Dialog />
    </>
  );
}
