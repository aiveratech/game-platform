import { useMemo, useState } from "react";
import {
  Bell, ChevronRight, CircleHelp, Crown, Gamepad2, Menu,
  Search, ShieldCheck, Sparkles, Users, X
} from "lucide-react";

type Game = {
  id: string;
  name: string;
  description: string;
  players: string;
  category: "Masa Oyunları" | "Kart Oyunları" | "Zekâ Oyunları";
  symbol: string;
  status: "Yakında" | "Hazırlanıyor";
};

const games: Game[] = [
  { id: "okey", name: "Okey", description: "Klasik dört kişilik masa keyfi.", players: "2–4 oyuncu", category: "Masa Oyunları", symbol: "🀄", status: "Hazırlanıyor" },
  { id: "101", name: "101 Okey", description: "Seri ve çift açma heyecanı.", players: "2–4 oyuncu", category: "Masa Oyunları", symbol: "🎴", status: "Yakında" },
  { id: "batak", name: "Batak", description: "Eşli veya bireysel kart mücadelesi.", players: "4 oyuncu", category: "Kart Oyunları", symbol: "♠", status: "Yakında" },
  { id: "tavla", name: "Tavla", description: "Strateji ve şans aynı masada.", players: "2 oyuncu", category: "Masa Oyunları", symbol: "🎲", status: "Yakında" },
  { id: "pisti", name: "Pişti", description: "Hızlı, eğlenceli kart oyunu.", players: "2–4 oyuncu", category: "Kart Oyunları", symbol: "🂡", status: "Yakında" },
  { id: "chess", name: "Satranç", description: "Hamlelerini planla, rakibini geç.", players: "2 oyuncu", category: "Zekâ Oyunları", symbol: "♟", status: "Yakında" },
];

const filters = ["Tümü", "Masa Oyunları", "Kart Oyunları", "Zekâ Oyunları"] as const;

export default function App() {
  const [filter, setFilter] = useState<(typeof filters)[number]>("Tümü");
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const visibleGames = useMemo(
    () => games.filter((game) =>
      (filter === "Tümü" || game.category === filter) &&
      game.name.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr"))
    ),
    [filter, query],
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Ana sayfa">
          <span className="brand-mark"><Gamepad2 size={23} /></span>
          <span>OYUN<span className="brand-accent">ARENA</span><small>OYUNUN BULUŞMA NOKTASI</small></span>
        </a>
        <nav className={menuOpen ? "nav-links open" : "nav-links"}>
          <a href="#games" onClick={() => setMenuOpen(false)}>Oyunlar</a>
          <a href="#community" onClick={() => setMenuOpen(false)}>Topluluk</a>
          <a href="#about" onClick={() => setMenuOpen(false)}>Hakkımızda</a>
        </nav>
        <div className="top-actions">
          <button className="icon-button" aria-label="Bildirimler" title="Bildirimler"><Bell size={18} /></button>
          <button className="login-button" disabled title="Üyelik modülü sonraki aşamada bağlanacak">Giriş yap</button>
          <button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menüyü aç/kapat">
            {menuOpen ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><Sparkles size={14} /> YENİ NESİL SOSYAL OYUN PLATFORMU</div>
            <h1>Oyun senin.<br /><span>Masa senin.</span></h1>
            <p>Sevdiğin oyunlarda yerini al, arkadaşlarınla buluş ve rekabetin keyfini çıkar.</p>
            <a className="primary-cta" href="#games">Oyunları keşfet <ChevronRight size={18} /></a>
            <div className="hero-trust"><ShieldCheck size={16} /> Güvenli oyun deneyimi için tasarlanıyor</div>
          </div>
          <div className="hero-art" aria-label="Oyun kartları illüstrasyonu">
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="floating-card card-one">🀄<small>OKEY</small></div>
            <div className="floating-card card-two">♠<small>BATAK</small></div>
            <div className="floating-card card-three">♟<small>SATRANÇ</small></div>
            <div className="hero-center"><Gamepad2 size={66} /><span>OYUN<br />ZAMANI</span></div>
            <div className="spark spark-a">✦</div><div className="spark spark-b">✧</div>
          </div>
        </section>

        <section className="stats-strip" id="community">
          <div><Users /><strong>Birlikte oyna</strong><span>Arkadaşlarınla aynı masada</span></div>
          <div><Crown /><strong>Rekabet et</strong><span>Ligler ve başarımlar yolda</span></div>
          <div><ShieldCheck /><strong>Adil oyun</strong><span>Sunucu doğrulamalı oyun kuralları</span></div>
        </section>

        <section className="games-section" id="games">
          <div className="section-heading">
            <div><div className="eyebrow">OYUN MERKEZİ</div><h2>Sana uygun masayı seç</h2><p>İlk oyunlarımız hazırlanıyor. Yeni masalar sırayla açılacak.</p></div>
            <label className="search-box"><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Oyun ara..." /></label>
          </div>
          <div className="filter-row">
            {filters.map((item) => <button key={item} className={filter === item ? "filter active" : "filter"} onClick={() => setFilter(item)}>{item}</button>)}
          </div>
          <div className="game-grid">
            {visibleGames.map((game) => <article className="game-card" key={game.id}>
              <div className={"game-art game-" + game.id}><span>{game.symbol}</span><small>{game.category}</small></div>
              <div className="game-info"><div className="game-title-row"><h3>{game.name}</h3><span className="coming-pill">{game.status}</span></div>
                <p>{game.description}</p><div className="game-card-footer"><span><Users size={14} /> {game.players}</span><button disabled aria-label={game.name + " yakında"}>Yakında <ChevronRight size={15} /></button></div>
              </div>
            </article>)}
          </div>
          {visibleGames.length === 0 && <div className="empty-state">Aramana uygun oyun bulunamadı.</div>}
        </section>

        <section className="community-banner" id="about">
          <div className="community-icon"><Users size={30} /></div>
          <div><div className="eyebrow">TOPLULUĞUN PARÇASI OL</div><h2>Güzel oyun, güzel arkadaşlıkla başlar.</h2><p>Profil, arkadaşlık, sohbet ve turnuva özellikleri geliştirme planımızda.</p></div>
          <div className="banner-note"><CircleHelp size={17} /> Üyelik sistemi henüz açılmadı.</div>
        </section>
      </main>

      <footer><a className="brand footer-brand" href="/"><span className="brand-mark"><Gamepad2 size={20} /></span><span>OYUN<span className="brand-accent">ARENA</span><small>OYUNUN BULUŞMA NOKTASI</small></span></a><span>© 2026 · Geliştirme aşamasında</span><span>Adil oyun · Güvenli topluluk · Birlikte eğlence</span></footer>
    </div>
  );
}
