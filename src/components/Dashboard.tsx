import {
  ArrowRight,
  Clock3,
  HardDrive,
  Heart,
  Laptop,
  Search,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  categories,
  toolPath,
  tools,
  toolsForCategory,
  type ToolCategoryId,
} from "../lib/tools";

export function ToolCard({
  tool,
  favorite,
  onFavorite,
}: {
  tool: (typeof tools)[number];
  favorite: boolean;
  onFavorite: () => void;
}) {
  return (
    <article
      className="tool-card"
      style={{ "--tool-accent": tool.accent } as React.CSSProperties}
    >
      <button
        className={`favorite-button ${favorite ? "is-active" : ""}`}
        onClick={onFavorite}
        aria-label={favorite ? `取消收藏 ${tool.title}` : `收藏 ${tool.title}`}
      >
        <Heart size={17} fill={favorite ? "currentColor" : "none"} />
      </button>
      <Link to={toolPath(tool)}>
        <span className="tool-card__mode">
          {tool.local ? <Laptop size={14} /> : <HardDrive size={14} />}
          {tool.local ? "本地" : "NAS"}
        </span>
        <h3>{tool.title}</h3>
        <p>{tool.description}</p>
        <span className="tool-card__open">
          打开工具 <ArrowRight size={16} />
        </span>
      </Link>
    </article>
  );
}

export function Dashboard({
  favorites,
  recent,
  toggleFavorite,
}: {
  favorites: string[];
  recent: string[];
  toggleFavorite: (id: string) => void;
}) {
  const favoriteTools = favorites
    .map((id) => tools.find((tool) => tool.id === id))
    .filter(Boolean) as typeof tools;
  const recentTools = recent
    .map((id) => tools.find((tool) => tool.id === id))
    .filter(Boolean) as typeof tools;
  return (
    <div className="dashboard">
      <section className="dashboard-hero">
        <div>
          <p className="hero-overline">拾光 / PERSONAL NAS WORKSPACE</p>
          <h1>
            把日常工具
            <br />
            <span>收进一处</span>
          </h1>
        </div>
      </section>

      {(favoriteTools.length > 0 || recentTools.length > 0) && (
        <section className="quick-section">
          <div className="section-title">
            <div>
              <Clock3 size={18} />
              <h2>快速继续</h2>
            </div>
          </div>
          <div className="quick-grid">
            {(favoriteTools.length ? favoriteTools : recentTools)
              .slice(0, 4)
              .map((tool) => (
                <ToolCard
                  key={tool.id}
                  tool={tool}
                  favorite={favorites.includes(tool.id)}
                  onFavorite={() => toggleFavorite(tool.id)}
                />
              ))}
          </div>
        </section>
      )}

      <section className="category-overview">
        <div className="section-title">
          <div>
            <Search size={18} />
            <h2>全部分类</h2>
          </div>
          <span>{tools.length} 个工具入口</span>
        </div>
        <div className="category-grid">
          {(Object.keys(categories) as ToolCategoryId[]).map((id) => {
            const category = categories[id];
            return (
              <Link
                className="category-card"
                style={
                  {
                    "--category-accent": category.accent,
                  } as React.CSSProperties
                }
                to={`/category/${id}`}
                key={id}
              >
                <span>
                  {String(toolsForCategory(id).length).padStart(2, "0")}
                </span>
                <div>
                  <h2>{category.title}</h2>
                  <p>{category.description}</p>
                </div>
                <ArrowRight size={22} />
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function CategoryPage({
  categoryId,
  favorites,
  toggleFavorite,
}: {
  categoryId: ToolCategoryId;
  favorites: string[];
  toggleFavorite: (id: string) => void;
}) {
  const category = categories[categoryId];
  return (
    <div
      className="category-page"
      style={{ "--category-accent": category.accent } as React.CSSProperties}
    >
      <header>
        <p>工具分类</p>
        <h1>{category.title}</h1>
        <span>{category.description}</span>
      </header>
      <div className="tool-grid">
        {toolsForCategory(categoryId).map((tool) => (
          <ToolCard
            key={tool.id}
            tool={tool}
            favorite={favorites.includes(tool.id)}
            onFavorite={() => toggleFavorite(tool.id)}
          />
        ))}
      </div>
    </div>
  );
}
