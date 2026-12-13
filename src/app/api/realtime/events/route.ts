import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { Pool, type PoolClient } from "pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Subscriber = (payload: string) => void;
type RealtimeHub = {
  client: PoolClient | null;
  connecting: Promise<void> | null;
  subscribers: Set<Subscriber>;
  listenerPool: Pool | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  retryDelayMs: number;
};

declare global {
  // eslint-disable-next-line no-var
  var tontineRealtimeHub: RealtimeHub | undefined;
}

const hub: RealtimeHub = globalThis.tontineRealtimeHub ?? {
  client: null,
  connecting: null,
  subscribers: new Set<Subscriber>(),
  listenerPool: null,
  retryTimer: null,
  retryDelayMs: 5000
};
if (!globalThis.tontineRealtimeHub) globalThis.tontineRealtimeHub = hub;

function getListenerPool(): Pool {
  if (hub.listenerPool) return hub.listenerPool;
  const configuredUrl = process.env.DATABASE_URL;
  if (!configuredUrl) throw new Error("DATABASE_URL is required");
  const directUrl = new URL(configuredUrl);
  // Neon transaction-pooler connections do not provide a durable LISTEN session.
  // Derive the direct hostname while preserving credentials, database and options.
  directUrl.hostname = directUrl.hostname.replace(/-pooler(?=\.)/, "");
  hub.listenerPool = new Pool({
    connectionString: directUrl.toString(), max: 1, idleTimeoutMillis: 0,
    connectionTimeoutMillis: 10000, ssl: { rejectUnauthorized: true }
  });
  return hub.listenerPool;
}

function removeSubscriber(subscriber: Subscriber | null): void {
  if (subscriber) hub.subscribers.delete(subscriber);
  if (hub.subscribers.size === 0 && hub.retryTimer) {
    clearTimeout(hub.retryTimer);
    hub.retryTimer = null;
  }
}

function scheduleListenerRetry(): void {
  if (hub.retryTimer || hub.subscribers.size === 0 || process.env.VERCEL === "1") return;
  const delay = hub.retryDelayMs;
  hub.retryDelayMs = Math.min(60000, Math.round(hub.retryDelayMs * 1.8));
  hub.retryTimer = setTimeout(() => {
    hub.retryTimer = null;
    void ensureListener().then(() => { hub.retryDelayMs = 5000; }).catch(error => {
      console.error("[realtime/reconnect]", error);
      scheduleListenerRetry();
    });
  }, delay);
}

async function ensureListener(): Promise<void> {
  if (hub.client) return;
  if (hub.connecting) return hub.connecting;
  const connecting = (async () => {
    const client = await getListenerPool().connect();
    try {
      await client.query("LISTEN tontine_changes");
      hub.client = client;
      hub.retryDelayMs = 5000;
      if (hub.retryTimer) { clearTimeout(hub.retryTimer); hub.retryTimer = null; }
      client.on("notification", message => {
        if (message.channel !== "tontine_changes") return;
        const payload = message.payload ?? "{}";
        for (const subscriber of hub.subscribers) {
          try { subscriber(payload); } catch (error) { console.error("[realtime/subscriber]", error); }
        }
      });
      let disconnected = false;
      const onDisconnect = (error?: Error) => {
        if (disconnected) return;
        disconnected = true;
        if (error) console.error("[realtime/listener]", error);
        if (hub.client === client) hub.client = null;
        try { client.release(true); } catch { /* already released */ }
        for (const subscriber of hub.subscribers) {
          try { subscriber(JSON.stringify({ type: "unavailable" })); } catch { /* subscriber disconnected */ }
        }
        scheduleListenerRetry();
      };
      client.on("error", onDisconnect);
      client.on("end", () => onDisconnect(new Error("PostgreSQL LISTEN connection ended")));
    } catch (error) {
      client.release(true);
      throw error;
    }
  })().finally(() => { hub.connecting = null; });
  hub.connecting = connecting;
  return connecting;
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session requise" }, { status: 401 });
  if (user.role !== "ADMIN") {
    const membership = await pool.query(
      `SELECT 1 FROM tontine.memberships m JOIN tontine.users u ON u.id=m.user_id
        WHERE m.user_id=$1 AND m.suspended_at IS NULL AND m.archived_at IS NULL
          AND u.status='ACTIVE' AND u.role='MEMBER' LIMIT 1`, [user.id]
    );
    if (!membership.rowCount) return NextResponse.json({ error: "Membre inactif" }, { status: 403 });
  }

  // Vercel Hobby exécute les routes dans des fonctions serverless éphémères :
  // aucune session PostgreSQL LISTEN persistante n'y est ouverte. Le client
  // bascule sur son rafraîchissement mesuré (45 s, onglet visible uniquement).
  if (process.env.VERCEL === "1") {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  const encoder = new TextEncoder();
  let closed = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let subscriber: Subscriber | null = null;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controllerRef = controller;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); }
        catch { closed = true; }
      };
      try {
        await ensureListener();
        if (closed) return;
        subscriber = payload => send("update", (() => { try { return JSON.parse(payload); } catch { return { changed: true }; } })());
        hub.subscribers.add(subscriber);
        send("ready", { connectedAt: new Date().toISOString() });
        heartbeat = setInterval(() => send("keepalive", { at: new Date().toISOString() }), 20000);
      } catch (error) {
        console.error("[realtime/events]", error);
        send("unavailable", { fallback: "periodic-refresh" });
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    cancel() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      removeSubscriber(subscriber);
    }
  });

  request.signal.addEventListener("abort", () => {
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    removeSubscriber(subscriber);
    try { controllerRef?.close(); } catch { /* already closed */ }
  }, { once: true });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}
