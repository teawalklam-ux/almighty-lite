import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { isAbortError, readApiJson } from "./lib/http";
import {
  Clock3,
  Heart,
  FileText,
  Github,
  HardDrive,
  Home,
  Image,
  Menu,
  Moon,
  Search,
  Sun,
  Type,
  Video,
  X,
  ArrowUpRight,
} from "lucide-react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";
import { CategoryPage, Dashboard } from "./components/Dashboard";
import {
  categories,
  findToolByPath,
  tools,
  type ToolCategoryId,
  type ToolDefinition,
} from "./lib/tools";

const TextTools = lazy(() => import("./tools/TextTools"));
const ImageTools = lazy(() => import("./tools/ImageTools"));
const PdfTools = lazy(() => import("./tools/PdfTools"));
const MediaTools = lazy(() => import("./tools/MediaTools"));
const VideoTools = lazy(() => import("./tools/VideoTools"));

const categoryIcons = { image: Image, pdf: FileText, text: Type, video: Video };

function readList(key: string) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

function ToolRenderer({ tool }: { tool: ToolDefinition }) {
  if (tool.category === "text") return <TextTools tool={tool} />;
  if (tool.category === "image") return <ImageTools tool={tool} />;
  if (tool.category === "pdf") return <PdfTools tool={tool} />;
  if (tool.id === "video-transcode" || tool.id === "video-h264") {
    return <VideoTools tool={tool} />;
  }
  return <MediaTools tool={tool} />;
}

function CategoryRoute({
  favorites,
  toggleFavorite,
}: {
  favorites: string[];
  toggleFavorite: (id: string) => void;
}) {
  const { category } = useParams();
  if (!category || !(category in categories)) return <NotFound />;
  return (
    <CategoryPage
      categoryId={category as ToolCategoryId}
      favorites={favorites}
      toggleFavorite={toggleFavorite}
    />
  );
}

function NotFound() {
  return (
    <section className="not-found">
      <span>404</span>
      <h1>这里没有工具</h1>
      <p>链接可能已经改变，返回工作台重新选择。</p>
      <Link to="/">返回首页</Link>
    </section>
  );
}

function CapabilityNotice({
  tool,
  onClose,
}: {
  tool?: ToolDefinition;
  onClose: () => void;
}) {
  const heavy =
    tool &&
    [
      "image-ocr",
      "image-remove-background",
      "image-collage",
      "pdf-compress",
      "pdf-watermark",
      "pdf-invoice",
      "account-collector",
      "video-transcode",
      "video-h264",
    ].includes(tool.id);
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (heavy && mobile && !dialog.current?.open) dialog.current?.showModal();
  }, [heavy, mobile]);
  if (!heavy || !mobile) return null;
  return (
    <dialog
      ref={dialog}
      className="capability-modal"
      aria-labelledby="capability-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button onClick={onClose} aria-label="关闭提示">
        <X size={18} />
      </button>
      <p>设备能力提示</p>
      <h2 id="capability-title">建议在桌面端使用</h2>
      <span>
        当前工具需要较多内存和计算资源。移动设备可能出现处理缓慢或页面被系统终止，桌面
        Chrome 或 Edge 的体验更稳定。
      </span>
      <button className="primary-action" onClick={onClose}>
        仍然继续
      </button>
    </dialog>
  );
}

function Workspace() {
  const location = useLocation();
  const [favorites, setFavorites] = useState(() =>
    readList("allmighty-favorites"),
  );
  const [recent, setRecent] = useState(() => readList("allmighty-recent"));
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    localStorage.getItem("allmighty-theme") === "light" ? "light" : "dark",
  );
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [engineReady, setEngineReady] = useState<boolean | null>(null);
  const [noticeKey, setNoticeKey] = useState("");
  const currentTool = useMemo(
    () => findToolByPath(location.pathname),
    [location.pathname],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("allmighty-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("allmighty-favorites", JSON.stringify(favorites));
  }, [favorites]);

  useEffect(() => {
    localStorage.setItem("allmighty-recent", JSON.stringify(recent));
  }, [recent]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", { signal: controller.signal })
      .then((response) =>
        readApiJson<{ engine?: { ready?: boolean } }>(response),
      )
      .then((payload) => setEngineReady(Boolean(payload?.engine?.ready)))
      .catch((error) => {
        if (!isAbortError(error)) setEngineReady(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setSearch("");
    if (!currentTool) return;
    setRecent((items) =>
      [currentTool.id, ...items.filter((id) => id !== currentTool.id)].slice(
        0,
        8,
      ),
    );
    const key = `capability-${currentTool.id}`;
    if (!sessionStorage.getItem(key)) setNoticeKey(key);
  }, [currentTool]);

  function toggleFavorite(id: string) {
    setFavorites((items) =>
      items.includes(id) ? items.filter((item) => item !== id) : [id, ...items],
    );
  }

  function closeCapabilityNotice() {
    if (noticeKey) sessionStorage.setItem(noticeKey, "1");
    setNoticeKey("");
  }

  const searchResults = search.trim()
    ? tools
        .filter((tool) =>
          `${tool.title}${tool.description}${categories[tool.category].title}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
        .slice(0, 7)
    : [];

  return (
    <div className="workspace-shell">
      <aside className={`sidebar ${menuOpen ? "is-open" : ""}`}>
        <div className="sidebar-brand">
          <Link to="/" aria-label="拾光工作台首页">
            <span className="brand-symbol">
              <i />
            </span>
            <span>
              <strong>拾光工作台</strong>
              <small>ALMIGHTY LITE</small>
            </span>
          </Link>
          <button onClick={() => setMenuOpen(false)} aria-label="关闭导航">
            <X size={18} />
          </button>
        </div>
        <nav aria-label="工具分类">
          <NavLink to="/" end>
            <Home size={19} />
            <span>首页</span>
          </NavLink>
          {(Object.keys(categories) as ToolCategoryId[]).map((id) => {
            const Icon = categoryIcons[id];
            return (
              <NavLink key={id} to={`/category/${id}`}>
                <Icon size={19} />
                <span>{categories[id].title}</span>
                <small>
                  {tools.filter((tool) => tool.category === id).length}
                </small>
              </NavLink>
            );
          })}
        </nav>
        <p className="sidebar-section-label">
          {favorites.length ? "我的收藏" : "最近使用"}
        </p>
        <div className="sidebar-shortcuts">
          {(favorites.length ? favorites : recent).slice(0, 5).map((id) => {
            const tool = tools.find((item) => item.id === id);
            return tool ? (
              <Link key={id} to={`/tools/${tool.category}/${tool.slug}`}>
                {favorites.length ? <Heart size={13} /> : <Clock3 size={13} />}
                {tool.title}
              </Link>
            ) : null;
          })}
          {!favorites.length && !recent.length && (
            <p className="sidebar-section-label">打开一个工具，即可在此继续</p>
          )}
        </div>
        <div className="sidebar-foot">
          <div className={`engine-state ${engineReady ? "is-ready" : ""}`}>
            <HardDrive size={16} />
            <span>
              {engineReady === null
                ? "正在检查 NAS"
                : engineReady
                  ? "NAS 引擎就绪"
                  : "NAS 引擎离线"}
            </span>
          </div>
          <a
            className="social-link"
            href="https://github.com/teawalklam-ux/almighty-lite"
            target="_blank"
            rel="noreferrer"
          >
            <span className="social-link__mark" aria-hidden="true">
              <Github className="social-link__brand" size={16} />
              <ArrowUpRight className="social-link__arrow" size={16} />
            </span>
            GitHub
          </a>
        </div>
      </aside>
      {menuOpen && (
        <button
          className="sidebar-scrim"
          aria-label="关闭导航"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="workspace-main">
        <header className="topbar">
          <button
            className="menu-button"
            onClick={() => setMenuOpen(true)}
            aria-label="打开导航"
          >
            <Menu size={20} />
          </button>
          <div className="global-search">
            <Search size={18} aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索工具"
              aria-label="搜索工具"
            />
            {search.trim() && (
              <div className="search-results">
                {searchResults.length ? (
                  searchResults.map((tool) => (
                    <Link
                      key={tool.id}
                      to={`/tools/${tool.category}/${tool.slug}`}
                    >
                      <span>{tool.title}</span>
                      <small>
                        {categories[tool.category].title} ·{" "}
                        {tool.local ? "本地" : "NAS"}
                      </small>
                    </Link>
                  ))
                ) : (
                  <p className="search-empty">
                    未找到匹配工具，试试“图片”或“PDF”
                  </p>
                )}
              </div>
            )}
          </div>
          <button
            className="theme-button"
            onClick={() =>
              setTheme((value) => (value === "dark" ? "light" : "dark"))
            }
            aria-label={theme === "dark" ? "切换浅色主题" : "切换深色主题"}
          >
            <span
              className="theme-button-swap theme-button-current"
              aria-hidden="true"
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </span>
            <span
              className="theme-button-swap theme-button-next"
              aria-hidden="true"
            >
              {theme === "dark" ? <Moon size={18} /> : <Sun size={18} />}
            </span>
          </button>
        </header>

        <main id="main-content" tabIndex={-1}>
          <Suspense
            fallback={
              <div className="route-loading">
                <span />
                <p>正在打开工具</p>
              </div>
            }
          >
            <Routes>
              <Route
                path="/"
                element={
                  <Dashboard
                    favorites={favorites}
                    recent={recent}
                    toggleFavorite={toggleFavorite}
                  />
                }
              />
              <Route
                path="/category/:category"
                element={
                  <CategoryRoute
                    favorites={favorites}
                    toggleFavorite={toggleFavorite}
                  />
                }
              />
              <Route
                path="*"
                element={
                  currentTool ? (
                    <ToolRenderer key={currentTool.id} tool={currentTool} />
                  ) : (
                    <NotFound />
                  )
                }
              />
            </Routes>
          </Suspense>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="移动端工具分类">
        <NavLink to="/" end>
          <Home size={19} />
          <span>首页</span>
        </NavLink>
        {(Object.keys(categories) as ToolCategoryId[]).map((id) => {
          const Icon = categoryIcons[id];
          return (
            <NavLink key={id} to={`/category/${id}`}>
              <Icon size={19} />
              <span>{categories[id].title}</span>
            </NavLink>
          );
        })}
      </nav>
      {noticeKey && (
        <CapabilityNotice tool={currentTool} onClose={closeCapabilityNotice} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Workspace />
    </BrowserRouter>
  );
}
