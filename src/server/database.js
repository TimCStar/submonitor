import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_MONITOR_CONFIG = Object.freeze({
  siteId: null,
  icon: "auto",
  provider: "sub2api",
  baseUrl: "",
  authType: "apiKey",
  authSecretCipher: "",
  sourceAccountId: null,
  targetAccountIds: [],
  clientKeyIds: [],
  monitorWindows: ["7d"],
  pollIntervalSeconds: 300,
  pendingConfirmIntervalSeconds: 60,
  requestTimeoutSeconds: 45,
  confirmationsRequired: 1,
  resetGraceSeconds: 60,
  resetMaxUsedPercent: 20,
  usageAlertPercent: 80,
  subscriptionGroupMode: "none",
  subscriptionGroupIds: [],
  subscriptionResetWindows: ["weekly"],
  publicSubscriberPreviewEnabled: true,
  quotaSharingEnabled: false,
  quotaSharingGroupId: null,
  quotaSharingReserveEnabled: false,
  quotaSharingReservePercent: 10,
  quotaSharingAutoRecalculateEnabled: false,
  quotaSharingIntervalSeconds: 300,
  quotaSharingDisplayEnabled: false,
  quotaSharingMode: "equal",
  quotaSharingWeights: {},
  notificationChannelIds: [],
  notifyEnabled: false,
  notifyTelegramEnabled: false,
  telegramBotTokenCipher: "",
  telegramChatId: "",
  notifyBarkEnabled: false,
  barkServer: "",
  barkKeyCipher: "",
  notifyEmailEnabled: false,
  emailSmtpHost: "",
  emailSmtpPort: 465,
  emailSmtpUser: "",
  emailSmtpPassCipher: "",
  emailFrom: "",
  emailTo: "",
  dryRun: true,
  enabled: false,
});

function parseJson(value, fallback) {
  if (!value) return structuredClone(fallback);
  try {
    return JSON.parse(value);
  } catch {
    return structuredClone(fallback);
  }
}

export class AppDatabase {
  constructor(filename) {
    mkdirSync(path.dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.migrate();
  }

  hasColumn(table, column) {
    return this.db.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column);
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS monitors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        config TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS quota_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monitor_id TEXT NOT NULL DEFAULT 'legacy',
        selector TEXT NOT NULL,
        role TEXT NOT NULL,
        canonical_name TEXT,
        used_percent REAL NOT NULL,
        reset_at INTEGER NOT NULL,
        window_seconds INTEGER NOT NULL,
        allowed INTEGER NOT NULL,
        limit_reached INTEGER NOT NULL,
        fetched_at INTEGER NOT NULL,
        observed_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS reset_events (
        id TEXT PRIMARY KEY,
        monitor_id TEXT NOT NULL DEFAULT 'legacy',
        source_account_id TEXT NOT NULL,
        window TEXT NOT NULL,
        old_reset_at INTEGER NOT NULL,
        new_reset_at INTEGER NOT NULL,
        old_used_percent REAL NOT NULL,
        new_used_percent REAL NOT NULL,
        status TEXT NOT NULL,
        payload TEXT NOT NULL,
        confirmed_at TEXT NOT NULL,
        completed_at TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        level TEXT NOT NULL,
        action TEXT NOT NULL,
        message TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    if (!this.hasColumn("quota_snapshots", "monitor_id")) {
      this.db.exec("ALTER TABLE quota_snapshots ADD COLUMN monitor_id TEXT NOT NULL DEFAULT 'legacy'");
    }
    if (!this.hasColumn("reset_events", "monitor_id")) {
      this.db.exec("ALTER TABLE reset_events ADD COLUMN monitor_id TEXT NOT NULL DEFAULT 'legacy'");
    }
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_snapshots_monitor_selector
        ON quota_snapshots(monitor_id, selector, id DESC);
      CREATE INDEX IF NOT EXISTS idx_events_monitor_updated
        ON reset_events(monitor_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_created
        ON audit_logs(created_at DESC);
      CREATE TABLE IF NOT EXISTS connection_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL,
        base_url TEXT NOT NULL,
        auth_type TEXT NOT NULL,
        auth_secret_cipher TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sites (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL,
        base_url TEXT NOT NULL,
        auth_type TEXT NOT NULL,
        auth_secret_cipher TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT OR IGNORE INTO sites(
        id, name, provider, base_url, auth_type, auth_secret_cipher, note, created_at, updated_at
      )
      SELECT id, name, provider, base_url, auth_type, auth_secret_cipher, '', created_at, updated_at
      FROM connection_templates;
      CREATE TABLE IF NOT EXISTS notification_channels (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0,
        events TEXT NOT NULL,
        config TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    this.migrateResetEventsSourceAccountId();
    this.importLegacyMonitor();
  }

  migrateResetEventsSourceAccountId() {
    const info = this.db.prepare("PRAGMA table_info(reset_events)").all();
    const column = info.find((item) => item.name === "source_account_id");
    if (!column || String(column.type || "").toUpperCase() === "TEXT") return;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS reset_events_v2 (
        id TEXT PRIMARY KEY,
        monitor_id TEXT NOT NULL DEFAULT 'legacy',
        source_account_id TEXT NOT NULL,
        window TEXT NOT NULL,
        old_reset_at INTEGER NOT NULL,
        new_reset_at INTEGER NOT NULL,
        old_used_percent REAL NOT NULL,
        new_used_percent REAL NOT NULL,
        status TEXT NOT NULL,
        payload TEXT NOT NULL,
        confirmed_at TEXT NOT NULL,
        completed_at TEXT,
        updated_at TEXT NOT NULL
      );
      INSERT INTO reset_events_v2(
        id, monitor_id, source_account_id, window, old_reset_at, new_reset_at,
        old_used_percent, new_used_percent, status, payload, confirmed_at, completed_at, updated_at
      )
      SELECT id, monitor_id, CAST(source_account_id AS TEXT), window, old_reset_at, new_reset_at,
             old_used_percent, new_used_percent, status, payload, confirmed_at, completed_at, updated_at
      FROM reset_events;
      DROP TABLE reset_events;
      ALTER TABLE reset_events_v2 RENAME TO reset_events;
      CREATE INDEX IF NOT EXISTS idx_events_monitor_updated
        ON reset_events(monitor_id, updated_at DESC);
    `);
  }

  importLegacyMonitor() {
    const count = Number(this.db.prepare("SELECT COUNT(*) AS count FROM monitors").get().count);
    if (count > 0) return;
    const legacy = this.getSetting("config");
    if (!legacy || (!legacy.baseUrl && !legacy.sourceAccountId && !legacy.authSecretCipher)) return;
    const now = new Date().toISOString();
    const name = legacy.sourceAccountId ? `Codex #${legacy.sourceAccountId}` : "Imported monitor";
    this.db.prepare(`
      INSERT INTO monitors(id, name, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
    `).run("legacy", name, JSON.stringify({ ...DEFAULT_MONITOR_CONFIG, ...legacy }), now, now);
    const oldState = this.getSetting("monitor_state");
    if (oldState) this.setSetting("monitor_state:legacy", oldState);
  }

  getSetting(key) {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    return row ? parseJson(row.value, null) : null;
  }

  setSetting(key, value) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, JSON.stringify(value), now);
  }

  listMonitors() {
    return this.db.prepare(`
      SELECT id, name, config, created_at AS createdAt, updated_at AS updatedAt
      FROM monitors ORDER BY created_at ASC
    `).all().map((row) => ({
      id: row.id,
      name: row.name,
      ...structuredClone(DEFAULT_MONITOR_CONFIG),
      ...parseJson(row.config, {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  getMonitor(id) {
    const row = this.db.prepare(`
      SELECT id, name, config, created_at AS createdAt, updated_at AS updatedAt
      FROM monitors WHERE id = ?
    `).get(id);
    return row ? {
      id: row.id,
      name: row.name,
      ...structuredClone(DEFAULT_MONITOR_CONFIG),
      ...parseJson(row.config, {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    } : null;
  }

  createMonitor(monitor) {
    const now = new Date().toISOString();
    const { id, name, createdAt, updatedAt, ...config } = monitor;
    this.db.prepare(`
      INSERT INTO monitors(id, name, config, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
    `).run(id, name, JSON.stringify(config), now, now);
    return this.getMonitor(id);
  }

  saveMonitor(id, monitor) {
    const { name, createdAt, updatedAt, ...config } = monitor;
    const result = this.db.prepare(`
      UPDATE monitors SET name = ?, config = ?, updated_at = ? WHERE id = ?
    `).run(name, JSON.stringify(config), new Date().toISOString(), id);
    if (!result.changes) throw new Error("Monitor not found");
    return this.getMonitor(id);
  }

  deleteMonitor(id) {
    this.cancelPendingEvents(id, "Monitor deleted");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM quota_snapshots WHERE monitor_id = ?").run(id);
      this.db.prepare("DELETE FROM reset_events WHERE monitor_id = ?").run(id);
      this.db.prepare("DELETE FROM settings WHERE key = ?").run(`monitor_state:${id}`);
      this.db.prepare("DELETE FROM settings WHERE key = ?").run(`quota_sharing:${id}`);
      const result = this.db.prepare("DELETE FROM monitors WHERE id = ?").run(id);
      this.db.exec("COMMIT");
      return result.changes > 0;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getMonitorState(monitorId) {
    return this.getSetting(`monitor_state:${monitorId}`) || { sourceAccountId: null, windows: {} };
  }

  saveMonitorState(monitorId, state) {
    this.setSetting(`monitor_state:${monitorId}`, state);
  }

  clearMonitorState(monitorId, sourceAccountId = null) {
    this.saveMonitorState(monitorId, { sourceAccountId, windows: {} });
  }

  addSnapshot(monitorId, selector, snapshot) {
    this.db.prepare(`
      INSERT INTO quota_snapshots(
        monitor_id, selector, role, canonical_name, used_percent, reset_at, window_seconds,
        allowed, limit_reached, fetched_at, observed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      monitorId,
      selector,
      snapshot.role,
      snapshot.canonicalName || null,
      snapshot.usedPercent,
      snapshot.resetAt,
      snapshot.windowSeconds,
      snapshot.allowed ? 1 : 0,
      snapshot.limitReached ? 1 : 0,
      snapshot.fetchedAt,
      new Date().toISOString(),
    );
    this.db.prepare(`
      DELETE FROM quota_snapshots
      WHERE monitor_id = ? AND id NOT IN (
        SELECT id FROM quota_snapshots WHERE monitor_id = ? ORDER BY id DESC LIMIT 5000
      )
    `).run(monitorId, monitorId);
  }

  listSnapshots(monitorId, limit = 240) {
    return this.db.prepare(`
      SELECT id, monitor_id AS monitorId, selector, role, canonical_name AS canonicalName,
             used_percent AS usedPercent, reset_at AS resetAt,
             window_seconds AS windowSeconds, allowed, limit_reached AS limitReached,
             fetched_at AS fetchedAt, observed_at AS observedAt
      FROM quota_snapshots WHERE monitor_id = ? ORDER BY id DESC LIMIT ?
    `).all(monitorId, limit).map((row) => ({
      ...row,
      allowed: Boolean(row.allowed),
      limitReached: Boolean(row.limitReached),
    }));
  }

  createEvent(event) {
    const now = new Date().toISOString();
    const result = this.db.prepare(`
      INSERT OR IGNORE INTO reset_events(
        id, monitor_id, source_account_id, window, old_reset_at, new_reset_at,
        old_used_percent, new_used_percent, status, payload,
        confirmed_at, completed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      event.id,
      event.monitorId,
      event.sourceAccountId,
      event.window,
      event.baseline.resetAt || 0,
      event.resetSnapshot.resetAt || 0,
      event.baseline.usedPercent,
      event.resetSnapshot.usedPercent,
      event.status,
      JSON.stringify(event),
      event.confirmedAt,
      event.completedAt || null,
      now,
    );
    return result.changes > 0;
  }

  updateEvent(event) {
    this.db.prepare(`
      UPDATE reset_events
      SET status = ?, payload = ?, completed_at = ?, updated_at = ?
      WHERE id = ?
    `).run(event.status, JSON.stringify(event), event.completedAt || null, new Date().toISOString(), event.id);
  }

  getEvent(id) {
    const row = this.db.prepare("SELECT payload FROM reset_events WHERE id = ?").get(id);
    return row ? parseJson(row.payload, null) : null;
  }

  listEventPayloads(limit = 100, monitorId = null) {
    const rows = monitorId
      ? this.db.prepare(`SELECT payload FROM reset_events WHERE monitor_id = ? ORDER BY confirmed_at DESC LIMIT ?`).all(monitorId, limit)
      : this.db.prepare(`SELECT payload FROM reset_events ORDER BY confirmed_at DESC LIMIT ?`).all(limit);
    return rows.map((row) => parseJson(row.payload, null)).filter(Boolean);
  }

  listPendingEvents(monitorId) {
    return this.db.prepare(`
      SELECT payload FROM reset_events
      WHERE monitor_id = ? AND status = 'pending' ORDER BY confirmed_at ASC
    `).all(monitorId).map((row) => parseJson(row.payload, null)).filter(Boolean);
  }

  cancelPendingEvents(monitorId, reason) {
    const events = this.listPendingEvents(monitorId);
    for (const event of events) {
      event.status = "cancelled";
      event.cancellationReason = reason;
      event.completedAt = new Date().toISOString();
      const actions = [
        event.actions?.sourceRecovery,
        ...Object.values(event.actions?.targetAccounts || {}),
        ...Object.values(event.actions?.subscriptions || {}),
        ...Object.values(event.actions?.clientKeys || {}),
      ].filter(Boolean);
      for (const action of actions) {
        if (!["success", "preview", "skipped"].includes(action.status)) action.status = "skipped";
      }
      this.updateEvent(event);
    }
    return events.length;
  }

  addAudit(level, action, message, details = {}) {
    this.db.prepare(`
      INSERT INTO audit_logs(level, action, message, details, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(level, action, message, JSON.stringify(details), new Date().toISOString());
    this.db.prepare(`
      DELETE FROM audit_logs
      WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY id DESC LIMIT 5000)
    `).run();
  }

  listAudit(limit = 200) {
    return this.db.prepare(`
      SELECT id, level, action, message, details, created_at AS createdAt
      FROM audit_logs ORDER BY id DESC LIMIT ?
    `).all(limit).map((row) => ({ ...row, details: parseJson(row.details, {}) }));
  }

  listSites() {
    return this.db.prepare(`
      SELECT id, name, provider, base_url AS baseUrl, auth_type AS authType,
             auth_secret_cipher AS authSecretCipher, note,
             created_at AS createdAt, updated_at AS updatedAt
      FROM sites ORDER BY name COLLATE NOCASE ASC
    `).all();
  }

  getSite(id) {
    return this.db.prepare(`
      SELECT id, name, provider, base_url AS baseUrl, auth_type AS authType,
             auth_secret_cipher AS authSecretCipher, note,
             created_at AS createdAt, updated_at AS updatedAt
      FROM sites WHERE id = ?
    `).get(id) || null;
  }

  saveSite(site) {
    const now = new Date().toISOString();
    const existing = this.getSite(site.id);
    if (existing) {
      this.db.prepare(`
        UPDATE sites
        SET name = ?, provider = ?, base_url = ?, auth_type = ?, auth_secret_cipher = ?, note = ?, updated_at = ?
        WHERE id = ?
      `).run(
        site.name,
        site.provider,
        site.baseUrl,
        site.authType,
        site.authSecretCipher,
        site.note || "",
        now,
        site.id,
      );
    } else {
      this.db.prepare(`
        INSERT INTO sites(
          id, name, provider, base_url, auth_type, auth_secret_cipher, note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        site.id,
        site.name,
        site.provider,
        site.baseUrl,
        site.authType,
        site.authSecretCipher,
        site.note || "",
        now,
        now,
      );
    }
    return this.getSite(site.id);
  }

  deleteSite(id) {
    const result = this.db.prepare("DELETE FROM sites WHERE id = ?").run(id);
    return result.changes > 0;
  }

  listConnectionTemplates() {
    return this.listSites();
  }

  getConnectionTemplate(id) {
    return this.getSite(id);
  }

  saveConnectionTemplate(template) {
    return this.saveSite({ ...template, note: template.note || "" });
  }

  deleteConnectionTemplate(id) {
    return this.deleteSite(id);
  }

  parseNotificationChannelRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      enabled: Boolean(row.enabled),
      isDefault: Boolean(row.isDefault),
      events: parseJson(row.events, ["reset", "usage_alert", "exhausted", "action_failure"]),
      config: parseJson(row.config, {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  listNotificationChannels() {
    return this.db.prepare(`
      SELECT id, name, type, enabled, is_default AS isDefault, events, config,
             created_at AS createdAt, updated_at AS updatedAt
      FROM notification_channels ORDER BY created_at ASC
    `).all().map((row) => this.parseNotificationChannelRow(row));
  }

  getNotificationChannel(id) {
    const row = this.db.prepare(`
      SELECT id, name, type, enabled, is_default AS isDefault, events, config,
             created_at AS createdAt, updated_at AS updatedAt
      FROM notification_channels WHERE id = ?
    `).get(id);
    return this.parseNotificationChannelRow(row);
  }

  saveNotificationChannel(channel) {
    const now = new Date().toISOString();
    const existing = this.getNotificationChannel(channel.id);
    if (existing) {
      this.db.prepare(`
        UPDATE notification_channels
        SET name = ?, type = ?, enabled = ?, is_default = ?, events = ?, config = ?, updated_at = ?
        WHERE id = ?
      `).run(
        channel.name,
        channel.type,
        channel.enabled ? 1 : 0,
        channel.isDefault ? 1 : 0,
        JSON.stringify(channel.events || []),
        JSON.stringify(channel.config || {}),
        now,
        channel.id,
      );
    } else {
      this.db.prepare(`
        INSERT INTO notification_channels(
          id, name, type, enabled, is_default, events, config, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        channel.id,
        channel.name,
        channel.type,
        channel.enabled ? 1 : 0,
        channel.isDefault ? 1 : 0,
        JSON.stringify(channel.events || []),
        JSON.stringify(channel.config || {}),
        now,
        now,
      );
    }
    return this.getNotificationChannel(channel.id);
  }

  deleteNotificationChannel(id) {
    const result = this.db.prepare("DELETE FROM notification_channels WHERE id = ?").run(id);
    return result.changes > 0;
  }

  close() {
    this.db.close();
  }
}

export { DEFAULT_MONITOR_CONFIG };
