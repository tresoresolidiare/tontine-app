"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

type User = { id: string; phone: string; whatsappName: string; role: "ADMIN" | "MEMBER"; status: string };
type Member = { id: string; phone: string; whatsappName: string; status: string; createdAt: string };
type Task = { id: number; label: string; done: boolean };
type Branding = { site_name: string; admin_display_name: string; logo_url: string | null; group_name: string };

function Icon({ name, size = 18 }: { name: "spark" | "moon" | "sun" | "shield" | "users" | "key" | "clock" | "check" | "logout" | "plus" | "refresh" | "eye" | "eye-off"; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const paths: Record<string, React.ReactNode> = {
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/></>,
    moon: <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.6 8.6 0 1 0 20.5 14.2Z"/>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    key: <><circle cx="8" cy="15" r="5"/><path d="m21 2-9.6 9.6M15.5 7.5l2 2M18.5 4.5l2 2"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    refresh: <><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/></>,
    eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
    "eye-off": <><path d="m3 3 18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.1 3.8M6.2 6.2C3.5 8.1 2 12 2 12s3.6 7 10 7a10 10 0 0 0 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></>
  };
  return <svg {...common}>{paths[name]}</svg>;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: "same-origin", headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) throw new Error("Numéro ou mot de passe incorrect");
    throw new Error(data.error || `Erreur HTTP ${response.status}`);
  }
  return data as T;
}

export default function Home() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [user, setUser] = useState<User | null>(null);
  const [branding, setBranding] = useState<Branding>({ site_name: "Tontine", admin_display_name: "", logo_url: null, group_name: "" });
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<"login" | "register" | "dashboard">("login");
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regOtp, setRegOtp] = useState("");
  const [otpPhone, setOtpPhone] = useState("");
  const [otpValue, setOtpValue] = useState("");
  const [otpExpiry, setOtpExpiry] = useState<number | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tasksReady, setTasksReady] = useState(false);
  const [taskInput, setTaskInput] = useState("");
  const [now, setNow] = useState(new Date(0));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const refreshUser = useCallback(async () => {
    const result = await api<{ authenticated: boolean; user?: User }>("/api/auth/me");
    setUser(result.user ?? null);
    setView(result.authenticated ? "dashboard" : "login");
  }, []);

  useEffect(() => {
    api<Branding>("/api/site/branding").then(setBranding).catch(() => {});
    const saved = window.localStorage.getItem("tontine-theme");
    if (saved === "light" || saved === "dark") setTheme(saved);
    const requestedMode = new URLSearchParams(window.location.search).get("mode");
    if (requestedMode === "login" || requestedMode === "register") setView(requestedMode);
    api<{ authenticated: boolean; user?: User }>("/api/auth/me")
      .then(result => { setUser(result.user ?? null); setView(result.authenticated ? "dashboard" : "login"); })
      .catch(() => setNotice({ kind: "error", text: "Connexion au serveur indisponible." }))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!user || user.role !== "MEMBER") return;
    let timer: number | undefined;
    const heartbeat = () => {
      if (document.visibilityState === "visible") {
        void fetch("/api/member/presence", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" } }).catch(() => {});
      }
    };
    const start = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
      if (document.visibilityState !== "visible") return;
      heartbeat();
      timer = window.setInterval(heartbeat, 30_000);
    };
    const onVisibility = () => { if (document.visibilityState === "visible") start(); else if (timer !== undefined) { window.clearInterval(timer); timer = undefined; } };
    start(); document.addEventListener("visibilitychange", onVisibility);
    return () => { if (timer !== undefined) window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let events: EventSource | null = null;
    let timer: number | undefined;
    let inFlight = false;
    let queued = false;
    const syncBranding = async () => {
      if (inFlight) { queued = true; return; }
      inFlight = true;
      try { setBranding(await api<Branding>("/api/site/branding")); } catch { /* prochain intervalle */ }
      finally { inFlight = false; if (queued && document.visibilityState === "visible") { queued = false; void syncBranding(); } }
    };
    const stop = () => { if (timer !== undefined) window.clearInterval(timer); timer = undefined; if (events) { events.close(); events = null; } };
    const start = () => {
      stop();
      if (document.visibilityState !== "visible") return;
      timer = window.setInterval(() => void syncBranding(), 60_000);
      events = new EventSource("/api/realtime/events");
      events.addEventListener("update", (event: Event) => {
        try {
          const payload = JSON.parse((event as MessageEvent<string>).data) as { table?: string };
          if (payload.table === "site_settings" || payload.table === "site_logo_versions") void syncBranding();
        } catch { /* ignore malformed event */ }
      });
      events.onerror = () => { events?.close(); events = null; };
    };
    start();
    const onVisibility = () => { if (document.visibilityState === "visible") { start(); void syncBranding(); } else stop(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stop(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [user]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("tontine-theme", theme);
  }, [theme]);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      const savedTasks = window.localStorage.getItem("tontine-todo-tasks");
      if (savedTasks) setTasks(JSON.parse(savedTasks) as Task[]);
    } catch {
      window.localStorage.removeItem("tontine-todo-tasks");
    } finally {
      setTasksReady(true);
    }
  }, []);

  useEffect(() => {
    if (tasksReady) window.localStorage.setItem("tontine-todo-tasks", JSON.stringify(tasks));
  }, [tasks, tasksReady]);

  const dateLabel = useMemo(() => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(now), [now]);
  const timeLabel = useMemo(() => new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now), [now]);

  const loadMembers = useCallback(async () => {
    const result = await api<{ members: Member[] }>("/api/admin/members");
    setMembers(result.members);
  }, []);

  useEffect(() => {
    if (user?.role === "ADMIN") loadMembers().catch(error => setNotice({ kind: "error", text: error.message }));
  }, [user, loadMembers]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ identifier: loginIdentifier, password: loginPassword }) });
      await refreshUser(); setNotice({ kind: "ok", text: "Connexion réussie. Bienvenue dans votre espace." });
    } catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "Connexion impossible." }); }
    finally { setBusy(false); }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice(null);
    try {
      await api("/api/auth/register", { method: "POST", body: JSON.stringify({ whatsappName: regName, phone: regPhone, password: regPassword, otp: regOtp.toUpperCase() }) });
      await refreshUser(); setNotice({ kind: "ok", text: "Inscription confirmée. Votre session est ouverte." });
    } catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "Inscription impossible." }); }
    finally { setBusy(false); }
  }

  async function handleGenerateOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice(null); setOtpValue("");
    try {
      const result = await api<{ otp: string; expiresInSeconds: number }>("/api/admin/otp", { method: "POST", body: JSON.stringify({ phone: otpPhone }) });
      setOtpValue(result.otp); setOtpExpiry(Date.now() + result.expiresInSeconds * 1000);
      setNotice({ kind: "ok", text: "Code généré. Copiez-le et transmettez-le au membre par un canal sûr." });
    } catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "Génération impossible." }); }
    finally { setBusy(false); }
  }

  async function handleRevokeOtp() {
    if (!otpPhone) { setNotice({ kind: "error", text: "Saisissez le téléphone à révoquer." }); return; }
    setBusy(true); setNotice(null);
    try {
      const result = await api<{ revokedCount: number }>("/api/admin/otp", { method: "DELETE", body: JSON.stringify({ phone: otpPhone }) });
      setOtpValue(""); setOtpExpiry(null); setNotice({ kind: "ok", text: `${result.revokedCount} invitation(s) révoquée(s).` });
    } catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "Révocation impossible." }); }
    finally { setBusy(false); }
  }

  async function handleLogout() {
    setBusy(true);
    try { await api("/api/auth/logout", { method: "POST", body: "{}" }); setUser(null); setView("login"); setNotice({ kind: "ok", text: "Vous êtes déconnecté." }); }
    catch (error) { setNotice({ kind: "error", text: error instanceof Error ? error.message : "Déconnexion impossible." }); }
    finally { setBusy(false); }
  }

  function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const label = taskInput.trim(); if (!label) return;
    setTasks(current => [...current, { id: Date.now(), label, done: false }]); setTaskInput("");
  }

  if (booting) return <main className="loading-screen"><div className="loader-orb"/><span>Préparation de votre espace sécurisé…</span></main>;

  return (
    <main className="app-shell">
      <div className="ambient ambient-one"/><div className="ambient ambient-two"/><div className="ambient ambient-three"/>
      <header className="topbar glass-panel">
        <a className="brand" href="/" aria-label={`Accueil ${branding.site_name}`}>
          {branding.logo_url ? <img className="home-brand-logo" src={branding.logo_url} alt="Logo du site"/> : <span className="brand-mark"><Icon name="spark" size={21}/></span>}
          <span><strong>{branding.site_name || "Tontine"}</strong><small>{branding.group_name ? `${branding.group_name} · ` : ""}{branding.admin_display_name ? `Agent : ${branding.admin_display_name}` : "REGISTRE DE CONFIANCE"}</small></span>
        </a>
        <div className="top-actions"><span className="secure-label"><Icon name="shield" size={15}/> Espace sécurisé</span><button className="icon-button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Changer de thème"><Icon name={theme === "dark" ? "sun" : "moon"}/></button>{user && <button className="icon-button" onClick={handleLogout} disabled={busy} aria-label="Déconnexion"><Icon name="logout"/></button>}</div>
      </header>

      <section className="hero-grid">
        <div className="hero-copy"><div className="eyebrow"><span className="pulse-dot"/> LA TRANSPARENCE, EN TEMPS RÉEL</div><h1>Votre tontine.<br/><span>En toute confiance.</span></h1><p className="hero-description">Un espace simple et sécurisé pour suivre la vie du groupe, garder une trace fiable des opérations et rester connecté à l’essentiel.</p><div className="hero-points"><span><Icon name="shield" size={16}/> Accès protégé</span><span><Icon name="users" size={16}/> Groupe unique</span><span><Icon name="spark" size={16}/> Suivi transparent</span></div></div>
        <aside className="clock-card glass-panel"><div className="card-kicker"><Icon name="clock" size={16}/> VOTRE REPÈRE</div><div className="clock-time">{timeLabel}</div><div className="clock-date">{dateLabel}</div><div className="clock-line"/><div className="clock-foot"><span className="status-indicator"/> Horloge locale de votre appareil</div></aside>
      </section>

      {notice && <div className={`notice ${notice.kind}`} role="status"><span>{notice.kind === "ok" ? "✓" : "!"}</span>{notice.text}<button onClick={() => setNotice(null)} aria-label="Fermer">×</button></div>}

      {!user ? <section className="auth-layout">
        <div className="auth-card glass-panel">
          <div className="tabs"><button className={view === "login" ? "tab active" : "tab"} onClick={() => setView("login")}>Connexion</button><button className={view === "register" ? "tab active" : "tab"} onClick={() => setView("register")}>Inscription</button></div>
          {view === "login" ? <form onSubmit={handleLogin} className="form-stack"><div className="section-heading"><span className="mini-icon"><Icon name="shield"/></span><div><h2>Ravi de vous revoir</h2><p>Connectez-vous à votre espace personnel.</p></div></div><label>Identifiant de connexion<input type="text" inputMode="tel" autoComplete="username" maxLength={32} placeholder="Votre téléphone ou identifiant" value={loginIdentifier} onChange={e => setLoginIdentifier(e.target.value)} required/></label><label>Mot de passe<div className="password-field"><input type={showLoginPassword ? "text" : "password"} autoComplete="current-password" placeholder="Votre mot de passe" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} required/><button type="button" className="password-visibility-toggle" onClick={() => setShowLoginPassword(value => !value)} aria-label={showLoginPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={showLoginPassword} title={showLoginPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}><Icon name={showLoginPassword ? "eye-off" : "eye"} size={18}/></button></div></label><button className="primary-button" disabled={busy}>{busy ? "Connexion…" : "Accéder à mon espace"}<span>→</span></button><p className="form-hint">Un problème d’accès ? Contactez l’administrateur du groupe.</p></form> : <form onSubmit={handleRegister} className="form-stack"><div className="section-heading"><span className="mini-icon"><Icon name="users"/></span><div><h2>Rejoindre le groupe</h2><p>Les quatre informations sont obligatoires.</p></div></div><label>Nom WhatsApp<input autoComplete="name" placeholder="Nom utilisé sur WhatsApp" value={regName} onChange={e => setRegName(e.target.value)} minLength={2} maxLength={80} required/></label><label>Téléphone<input type="tel" autoComplete="tel" placeholder="+229XXXXXXXX" value={regPhone} onChange={e => setRegPhone(e.target.value)} required/></label><label>Mot de passe<div className="password-field"><input type={showRegPassword ? "text" : "password"} autoComplete="new-password" placeholder="12 caractères minimum" value={regPassword} onChange={e => setRegPassword(e.target.value)} minLength={12} maxLength={128} required/><button type="button" className="password-visibility-toggle" onClick={() => setShowRegPassword(value => !value)} aria-label={showRegPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={showRegPassword} title={showRegPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}><Icon name={showRegPassword ? "eye-off" : "eye"} size={18}/></button></div></label><label>Code d’invitation OTP<input className="otp-input" placeholder="8 CARACTÈRES" value={regOtp} onChange={e => setRegOtp(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))} minLength={8} maxLength={8} required/></label><button className="primary-button" disabled={busy || regOtp.length !== 8}>{busy ? "Création du compte…" : "Créer mon compte"}<span>→</span></button><p className="form-hint">Le code est fourni par l’administrateur et ne peut être utilisé qu’une seule fois.</p></form>}
        </div>
        <div className="auth-aside"><div className="aside-symbol"><Icon name="shield" size={28}/></div><h3>La confiance se construit avec des règles claires.</h3><p>Chaque accès est contrôlé. Les opérations de la tontine sont enregistrées côté serveur et l’historique doit rester vérifiable.</p><div className="aside-stat"><strong>01</strong><span>Un groupe, un registre officiel.</span></div><div className="aside-stat"><strong>02</strong><span>Des invitations à usage unique.</span></div><div className="aside-stat"><strong>03</strong><span>Une gestion réservée aux rôles autorisés.</span></div></div>
      </section> : <section className="dashboard-layout">
        <div className="welcome-row"><div><div className="eyebrow"><span className="pulse-dot"/> SESSION ACTIVE</div><h2>Bonjour, {user.whatsappName || "Administrateur"}</h2><p>{user.role === "ADMIN" ? "Votre espace de pilotage du groupe." : "Bienvenue dans votre espace membre."}</p></div><span className={`role-pill ${user.role.toLowerCase()}`}><Icon name={user.role === "ADMIN" ? "shield" : "users"} size={15}/>{user.role === "ADMIN" ? "Administrateur" : "Membre"}</span>{user.role === "ADMIN" && <a className="secondary-button" href="/gestion">Ouvrir la gestion complète →</a>}</div>
        {user.role === "ADMIN" && <div className="admin-grid"><section className="glass-panel panel-card"><div className="panel-title"><span className="mini-icon"><Icon name="key"/></span><div><h3>Invitations OTP</h3><p>Générer ou révoquer un code à usage unique.</p></div></div><form onSubmit={handleGenerateOtp} className="form-stack compact"><label>Téléphone du futur membre<input type="tel" placeholder="+229XXXXXXXX" value={otpPhone} onChange={e => setOtpPhone(e.target.value)} required/></label><div className="button-row"><button className="primary-button" disabled={busy}>Générer un OTP <Icon name="plus" size={17}/></button><button type="button" className="secondary-button" onClick={handleRevokeOtp} disabled={busy || !otpPhone}>Révoquer</button></div></form>{otpValue && <div className="otp-result"><span>CODE À TRANSMETTRE</span><strong>{otpValue}</strong><small>Valable 15 minutes · Affiché une seule fois</small><button className="copy-button" onClick={() => navigator.clipboard?.writeText(otpValue).then(() => setNotice({ kind: "ok", text: "Code copié." })).catch(() => setNotice({ kind: "error", text: "Copie non disponible sur cet appareil." }))}>Copier le code</button></div>}</section>
        <section className="glass-panel panel-card members-card"><div className="panel-title"><span className="mini-icon"><Icon name="users"/></span><div><h3>Membres du groupe</h3><p>{members.length} compte(s) membre(s) enregistré(s).</p></div><button className="icon-button small" onClick={() => loadMembers().catch(error => setNotice({ kind: "error", text: error.message }))} aria-label="Actualiser"><Icon name="refresh" size={16}/></button></div>{members.length ? <div className="member-list">{members.map(member => <div className="member-row" key={member.id}><span className="avatar">{member.whatsappName.slice(0, 1).toUpperCase()}</span><span className="member-info"><strong>{member.whatsappName}</strong><small>{member.phone}</small></span><span className={`member-status ${member.status.toLowerCase()}`}>{member.status === "ACTIVE" ? "Actif" : member.status === "SUSPENDED" ? "Suspendu" : "Archivé"}</span></div>)}</div> : <div className="empty-state">Aucun membre inscrit pour le moment.</div>}</section></div>}
        {user.role === "MEMBER" && <section className="glass-panel panel-card"><div className="panel-title"><span className="mini-icon"><Icon name="shield"/></span><div><h3>Espace membre</h3><p>Votre espace personnel est prêt. Consultez vos cotisations, vos tours attribués et les ramassages enregistrés.</p><a className="secondary-button" href="/suivi">Consulter mon suivi →</a></div></div></section>}
      </section>}

      <section className="utility-grid"><div className="glass-panel todo-card"><div className="panel-title"><span className="mini-icon"><Icon name="check"/></span><div><h3>Mes petites tâches</h3><p>Un pense-bête personnel sur cet appareil.</p></div></div><form className="todo-form" onSubmit={addTask}><input value={taskInput} onChange={e => setTaskInput(e.target.value)} placeholder="Ajouter une tâche…" aria-label="Nouvelle tâche"/><button className="icon-button add-button" aria-label="Ajouter"><Icon name="plus"/></button></form><div className="todo-list">{tasks.length === 0 ? <p className="empty-todo">Rien à faire pour l’instant. Profitez-en !</p> : tasks.map(task => <div className="todo-item" key={task.id}><label><input type="checkbox" checked={task.done} onChange={e => setTasks(current => current.map(item => item.id === task.id ? { ...item, done: e.target.checked } : item))}/><span className={task.done ? "completed" : ""}>{task.label}</span></label><button onClick={() => setTasks(current => current.filter(item => item.id !== task.id))} aria-label="Supprimer la tâche">×</button></div>)}</div></div><div className="glass-panel note-card"><div className="card-kicker"><Icon name="spark" size={16}/> LE RAPPEL DU JOUR</div><h3>La transparence protège tout le monde.</h3><p>Une opération enregistrée doit être vérifiable. Une correction doit laisser une trace, jamais effacer le passé.</p><span className="note-orbit"/></div></section>
      <footer className="footer"><span>© {now.getFullYear()} · Registre sécurisé de tontine</span><span><span className="status-indicator"/> Interface connectée au serveur</span></footer>
    </main>
  );
}
