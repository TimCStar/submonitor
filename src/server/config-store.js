import crypto from "node:crypto";
import { DEFAULT_MONITOR_CONFIG } from "./database.js";

const MONITOR_WINDOWS = new Set(["5h", "7d", "primary", "secondary"]);
const RESET_WINDOWS = new Set(["daily", "weekly", "monthly"]);
const MONITOR_ICONS = new Set(["auto", "codex", "claude", "antigravity"]);
const CHANNEL_TYPES = new Set(["telegram", "bark", "email", "webhook"]);
const NOTIFY_EVENTS = new Set(["reset", "usage_alert", "exhausted", "action_failure"]);
const DEFAULT_NOTIFY_EVENTS = ["reset", "usage_alert", "exhausted", "action_failure"];
const WEBHOOK_FORMATS = new Set(["json", "feishu", "dingtalk", "wecom", "discord"]);

function positiveInteger(value, name, minimum = 1, maximum = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return number;
}

function numberInRange(value, name, minimum, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < minimum || number > maximum) {
    throw new Error(`${name} must be between ${minimum} and ${maximum}`);
  }
  return number;
}

function ids(value, name) {
  if (!Array.isArray(value)) throw new Error(`${name} must be an array`);
  return [...new Set(value.map((item) => positiveInteger(item, name)))];
}

function providerName(value) {
  const provider = String(value || "sub2api").trim().toLowerCase();
  if (provider !== "sub2api" && provider !== "cpr") {
    throw new Error("provider must be sub2api or cpr");
  }
  return provider;
}

function monitorIcon(value) {
  const icon = String(value || "auto").trim().toLowerCase();
  if (!MONITOR_ICONS.has(icon)) {
    throw new Error("icon must be auto, codex, claude, or antigravity");
  }
  return icon;
}

function accountId(value, name, provider) {
  if (value === null || value === undefined || value === "") return null;
  if (provider === "cpr") {
    const id = String(value).trim();
    if (!id || id.length > 128) throw new Error(`${name} must be a non-empty string up to 128 characters`);
    return id;
  }
  return positiveInteger(value, name);
}

function accountIds(value, name, provider) {
  if (!Array.isArray(value)) throw new Error(`${name} must be an array`);
  if (provider === "cpr") {
    return [...new Set(value.map((item) => {
      const id = String(item ?? "").trim();
      if (!id || id.length > 128) throw new Error(`${name} entries must be non-empty strings`);
      return id;
    }))];
  }
  return ids(value, name);
}

function choices(value, name, allowed) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${name} must not be empty`);
  const result = [...new Set(value.map(String))];
  const invalid = result.filter((item) => !allowed.has(item));
  if (invalid.length) throw new Error(`${name} contains unsupported values: ${invalid.join(", ")}`);
  return result;
}

const QUOTA_SHARING_MODES = new Set(["equal", "proportional"]);

function quotaSharingMode(value) {
  const mode = String(value ?? "equal");
  if (!QUOTA_SHARING_MODES.has(mode)) throw new Error("quotaSharingMode must be equal or proportional");
  return mode;
}

// 按比例分配权重：{ 用户ID: 权重 } 或 "12:2, 15:0.5"；未列出的用户权重为 1。
function quotaSharingWeights(value) {
  let entries;
  if (value === null || value === undefined || value === "") entries = [];
  else if (typeof value === "string") {
    entries = value.split(/[,，;；\n]+/).map((item) => item.trim()).filter(Boolean).map((item) => {
      const parts = item.split(/[:：=]/);
      if (parts.length !== 2) throw new Error("quotaSharingWeights 格式应为 用户ID:权重，用逗号分隔");
      return parts;
    });
  } else if (typeof value === "object" && !Array.isArray(value)) entries = Object.entries(value);
  else throw new Error("quotaSharingWeights must be an object");
  const result = {};
  for (const [userId, weight] of entries) {
    const id = positiveInteger(String(userId).trim(), "quotaSharingWeights user id");
    result[String(id)] = numberInRange(String(weight).trim(), "quotaSharingWeights weight", 0.01, 100);
  }
  if (Object.keys(result).length > 1000) throw new Error("quotaSharingWeights supports at most 1000 users");
  return result;
}

function normalizeHttpUrl(value, { stripTrailingSlash = true, field = "baseUrl" } = {}) {
  const raw = String(value || "").trim();
  const normalized = stripTrailingSlash ? raw.replace(/\/+$/, "") : raw;
  if (!normalized) return "";
  const parsed = new URL(normalized);
  if (!["http:", "https:"].includes(parsed.protocol)) throw new Error(`${field} must use HTTP or HTTPS`);
  if (parsed.username || parsed.password) throw new Error(`${field} must not contain embedded credentials`);
  return normalized;
}

function normalizeBaseUrl(value) {
  return normalizeHttpUrl(value, { stripTrailingSlash: true, field: "baseUrl" });
}

function normalizeName(value) {
  const name = String(value || "").trim();
  if (!name || name.length > 80) throw new Error("name must contain between 1 and 80 characters");
  return name;
}

function normalizeNote(value) {
  const note = String(value || "").trim();
  if (note.length > 200) throw new Error("note must be at most 200 characters");
  return note;
}

function normalizeChannelType(value) {
  const type = String(value || "").trim().toLowerCase();
  if (!CHANNEL_TYPES.has(type)) throw new Error("不支持的通知渠道类型");
  return type;
}

function normalizeChannelEvents(value) {
  if (value === undefined || value === null) return [...DEFAULT_NOTIFY_EVENTS];
  if (!Array.isArray(value)) throw new Error("events must be an array");
  const result = [...new Set(value.map(String))];
  const invalid = result.filter((item) => !NOTIFY_EVENTS.has(item));
  if (invalid.length) throw new Error(`不支持的通知事件: ${invalid.join(", ")}`);
  if (!result.length) throw new Error("请至少选择一个通知事件");
  return result;
}

export class ConfigStore {
  constructor(database, secretBox) {
    this.database = database;
    this.secretBox = secretBox;
  }

  canDecrypt(cipher) {
    if (!cipher) return false;
    try {
      this.secretBox.decrypt(cipher);
      return true;
    } catch {
      return false;
    }
  }

  isInvalidCipher(cipher) {
    return Boolean(cipher) && !this.canDecrypt(cipher);
  }

  resolveSiteOverlay(config) {
    if (!config) return config;
    const siteId = config.siteId ? String(config.siteId) : null;
    if (!siteId) {
      return {
        ...config,
        siteId: null,
        siteName: null,
        siteMissing: false,
      };
    }
    const site = this.database.getSite(siteId);
    if (!site) {
      return {
        ...config,
        siteId,
        siteName: null,
        siteMissing: true,
      };
    }
    return {
      ...config,
      siteId,
      provider: site.provider,
      baseUrl: site.baseUrl,
      authType: site.authType,
      authSecretCipher: site.authSecretCipher,
      siteName: site.name,
      siteMissing: false,
    };
  }

  decryptChannel(channel) {
    const cfg = channel.config || {};
    if (channel.type === "telegram") {
      return {
        ...channel,
        config: {
          chatId: cfg.chatId || "",
          botToken: cfg.botTokenCipher ? this.secretBox.decrypt(cfg.botTokenCipher) : "",
        },
      };
    }
    if (channel.type === "bark") {
      return {
        ...channel,
        config: {
          server: cfg.server || "",
          group: cfg.group || "SubMonitor",
          key: cfg.keyCipher ? this.secretBox.decrypt(cfg.keyCipher) : "",
        },
      };
    }
    if (channel.type === "email") {
      return {
        ...channel,
        config: {
          smtpHost: cfg.smtpHost || "",
          smtpPort: cfg.smtpPort || 465,
          smtpUser: cfg.smtpUser || "",
          smtpPass: cfg.smtpPassCipher ? this.secretBox.decrypt(cfg.smtpPassCipher) : "",
          from: cfg.from || "",
          to: cfg.to || "",
        },
      };
    }
    if (channel.type === "webhook") {
      return {
        ...channel,
        config: {
          url: cfg.url || "",
          format: cfg.format || "json",
          secret: cfg.secretCipher ? this.secretBox.decrypt(cfg.secretCipher) : "",
        },
      };
    }
    throw new Error(`未知通知渠道类型: ${channel.type}`);
  }

  normalizeChannelConfig(type, inputConfig = {}, currentConfig = {}) {
    const src = inputConfig && typeof inputConfig === "object" ? inputConfig : {};
    if (type === "telegram") {
      const chatId = String(Object.hasOwn(src, "chatId") ? (src.chatId ?? "") : (currentConfig.chatId ?? "")).trim();
      if (!chatId) throw new Error("Telegram Chat ID 不能为空");
      let botTokenCipher = currentConfig.botTokenCipher || "";
      if (Object.hasOwn(src, "botToken") && src.botToken) {
        botTokenCipher = this.secretBox.encrypt(String(src.botToken).trim());
      }
      if (!botTokenCipher) throw new Error("Telegram Bot Token 不能为空");
      this.secretBox.decrypt(botTokenCipher);
      return { chatId, botTokenCipher };
    }
    if (type === "bark") {
      const rawServer = Object.hasOwn(src, "server") ? src.server : currentConfig.server;
      const server = rawServer ? normalizeHttpUrl(rawServer, { stripTrailingSlash: true, field: "Bark server" }) : "";
      const group = String(Object.hasOwn(src, "group") ? (src.group ?? "") : (currentConfig.group ?? "SubMonitor")).trim() || "SubMonitor";
      if (group.length > 64) throw new Error("Bark 分组名称不能超过 64 个字符");
      let keyCipher = currentConfig.keyCipher || "";
      if (Object.hasOwn(src, "key") && src.key) {
        keyCipher = this.secretBox.encrypt(String(src.key).trim());
      }
      if (!keyCipher) throw new Error("Bark 设备 Key 不能为空");
      this.secretBox.decrypt(keyCipher);
      return { server, group, keyCipher };
    }
    if (type === "email") {
      const smtpHost = String(Object.hasOwn(src, "smtpHost") ? (src.smtpHost ?? "") : (currentConfig.smtpHost ?? "")).trim();
      if (!smtpHost) throw new Error("SMTP 服务器不能为空");
      const smtpPort = positiveInteger(
        Object.hasOwn(src, "smtpPort") ? (src.smtpPort ?? 465) : (currentConfig.smtpPort ?? 465),
        "smtpPort",
        1,
        65535,
      );
      const smtpUser = String(Object.hasOwn(src, "smtpUser") ? (src.smtpUser ?? "") : (currentConfig.smtpUser ?? "")).trim();
      const from = String(Object.hasOwn(src, "from") ? (src.from ?? "") : (currentConfig.from ?? "")).trim();
      const to = String(Object.hasOwn(src, "to") ? (src.to ?? "") : (currentConfig.to ?? "")).trim();
      if (!to) throw new Error("收件人地址不能为空");
      let smtpPassCipher = currentConfig.smtpPassCipher || "";
      if (Object.hasOwn(src, "smtpPass") && src.smtpPass) {
        smtpPassCipher = this.secretBox.encrypt(String(src.smtpPass));
      }
      if (src.clearSmtpPass === true) smtpPassCipher = "";
      if (smtpPassCipher) this.secretBox.decrypt(smtpPassCipher);
      return { smtpHost, smtpPort, smtpUser, smtpPassCipher, from, to };
    }
    if (type === "webhook") {
      const rawUrl = Object.hasOwn(src, "url") ? src.url : currentConfig.url;
      const url = normalizeHttpUrl(rawUrl, { stripTrailingSlash: false, field: "Webhook URL" });
      if (!url) throw new Error("Webhook 地址不能为空");
      const format = String(Object.hasOwn(src, "format") ? (src.format || "json") : (currentConfig.format || "json")).trim().toLowerCase();
      if (!WEBHOOK_FORMATS.has(format)) throw new Error("不支持的 Webhook 格式");
      let secretCipher = currentConfig.secretCipher || "";
      if (Object.hasOwn(src, "secret") && src.secret) {
        secretCipher = this.secretBox.encrypt(String(src.secret).trim());
      }
      if (src.clearSecret === true) secretCipher = "";
      if (secretCipher) this.secretBox.decrypt(secretCipher);
      return { url, format, secretCipher };
    }
    throw new Error(`未知通知渠道类型: ${type}`);
  }

  toPublic(config, existingChannelIds = null) {
    if (!config) return null;
    const resolved = this.resolveSiteOverlay(config);
    const {
      authSecretCipher,
      telegramBotTokenCipher,
      barkKeyCipher,
      emailSmtpPassCipher,
      ...safe
    } = resolved;
    const channelIdsSet = existingChannelIds
      || new Set(this.database.listNotificationChannels().map((channel) => channel.id));
    const notificationChannelIds = (Array.isArray(safe.notificationChannelIds) ? safe.notificationChannelIds : [])
      .filter((id) => channelIdsSet.has(id));
    const hasLegacyInlineNotify = Boolean(
      safe.notifyTelegramEnabled
      || safe.notifyBarkEnabled
      || safe.notifyEmailEnabled
      || (telegramBotTokenCipher && safe.telegramChatId)
      || barkKeyCipher
      || (safe.emailSmtpHost && safe.emailTo),
    );
    return {
      ...safe,
      notificationChannelIds,
      hasLegacyInlineNotify,
      authSecretConfigured: Boolean(authSecretCipher),
      authSecretInvalid: this.isInvalidCipher(authSecretCipher),
      telegramBotTokenConfigured: Boolean(telegramBotTokenCipher),
      telegramBotTokenInvalid: this.isInvalidCipher(telegramBotTokenCipher),
      barkKeyConfigured: Boolean(barkKeyCipher),
      barkKeyInvalid: this.isInvalidCipher(barkKeyCipher),
      emailSmtpPassConfigured: Boolean(emailSmtpPassCipher),
      emailSmtpPassInvalid: this.isInvalidCipher(emailSmtpPassCipher),
    };
  }

  listPublic({ enabledOnly = false } = {}) {
    const channelIdsSet = new Set(this.database.listNotificationChannels().map((channel) => channel.id));
    return this.database
      .listMonitors()
      .filter((config) => !enabledOnly || config.enabled === true)
      .map((config) => this.toPublic(config, channelIdsSet));
  }

  getPublic(id) {
    const config = this.database.getMonitor(id);
    if (!config) throw new Error("Monitor not found");
    return this.toPublic(config);
  }

  getPrivate(id) {
    const raw = this.database.getMonitor(id);
    if (!raw) throw new Error("Monitor not found");
    const config = this.resolveSiteOverlay(raw);
    if (config.siteMissing) {
      throw new Error("绑定的站点不存在，请重新选择站点");
    }
    const notificationChannels = [];
    for (const channelId of config.notificationChannelIds || []) {
      const channel = this.database.getNotificationChannel(channelId);
      if (!channel || !channel.enabled) continue;
      try {
        notificationChannels.push(this.decryptChannel(channel));
      } catch {
        // Ignore undecryptable channel here; channel list flags it as invalid in admin UI.
      }
    }
    return {
      ...config,
      authSecret: config.authSecretCipher ? this.secretBox.decrypt(config.authSecretCipher) : "",
      notificationChannels,
      telegramBotToken: config.telegramBotTokenCipher ? this.secretBox.decrypt(config.telegramBotTokenCipher) : "",
      barkKey: config.barkKeyCipher ? this.secretBox.decrypt(config.barkKeyCipher) : "",
      emailSmtpPass: config.emailSmtpPassCipher ? this.secretBox.decrypt(config.emailSmtpPassCipher) : "",
    };
  }

  normalize(input, current) {
    const rawSiteId = Object.hasOwn(input, "siteId") ? input.siteId : current.siteId;
    const siteId = rawSiteId ? String(rawSiteId).trim() : null;
    let boundSite = null;
    if (siteId) {
      boundSite = this.database.getSite(siteId);
      if (!boundSite) throw new Error("所选站点不存在");
    }

    const provider = boundSite
      ? boundSite.provider
      : providerName(input.provider ?? current.provider ?? "sub2api");
    const sourceAccountId = accountId(input.sourceAccountId, "sourceAccountId", provider);
    const targetAccountIds = accountIds(input.targetAccountIds || [], "targetAccountIds", provider);
    if (sourceAccountId && targetAccountIds.includes(sourceAccountId)) {
      throw new Error("targetAccountIds must not contain sourceAccountId");
    }
    let groupMode = ["none", "auto", "explicit"].includes(input.subscriptionGroupMode)
      ? input.subscriptionGroupMode
      : "none";
    const sharingGroupId = Object.hasOwn(input, "quotaSharingGroupId") ? input.quotaSharingGroupId : current.quotaSharingGroupId;
    const clientKeyIds = provider === "cpr"
      ? accountIds(input.clientKeyIds || [], "clientKeyIds", "cpr")
      : [];
    if (provider === "cpr") {
      if (groupMode !== "none") {
        throw new Error("CPR 不支持订阅分组联动，请改用 Client Key 预算重置");
      }
      if (input.quotaSharingEnabled || input.quotaSharingDisplayEnabled) {
        throw new Error("CPR 不支持额度均分与公开额度估算");
      }
      groupMode = "none";
    }

    const rawChannelIds = Object.hasOwn(input, "notificationChannelIds")
      ? input.notificationChannelIds
      : (current.notificationChannelIds || []);
    if (!Array.isArray(rawChannelIds)) throw new Error("notificationChannelIds must be an array");
    const notificationChannelIds = [...new Set(rawChannelIds.map((item) => String(item || "").trim()).filter(Boolean))];
    for (const channelId of notificationChannelIds) {
      if (!this.database.getNotificationChannel(channelId)) {
        throw new Error(`通知渠道不存在: ${channelId}`);
      }
    }

    const next = {
      ...current,
      siteId,
      icon: monitorIcon(input.icon ?? current.icon ?? "auto"),
      provider,
      name: normalizeName(input.name ?? current.name),
      baseUrl: boundSite ? boundSite.baseUrl : normalizeBaseUrl(input.baseUrl),
      authType: boundSite ? boundSite.authType : (input.authType === "jwt" ? "jwt" : "apiKey"),
      sourceAccountId,
      targetAccountIds,
      clientKeyIds,
      monitorWindows: choices(input.monitorWindows || ["7d"], "monitorWindows", MONITOR_WINDOWS),
      pollIntervalSeconds: positiveInteger(input.pollIntervalSeconds, "pollIntervalSeconds", 15, 86400),
      pendingConfirmIntervalSeconds: positiveInteger(
        input.pendingConfirmIntervalSeconds ?? current.pendingConfirmIntervalSeconds ?? 60,
        "pendingConfirmIntervalSeconds",
        15,
        3600,
      ),
      requestTimeoutSeconds: positiveInteger(input.requestTimeoutSeconds, "requestTimeoutSeconds", 5, 300),
      confirmationsRequired: positiveInteger(input.confirmationsRequired, "confirmationsRequired", 1, 10),
      resetGraceSeconds: positiveInteger(input.resetGraceSeconds, "resetGraceSeconds", 1, 3600),
      resetMaxUsedPercent: numberInRange(input.resetMaxUsedPercent, "resetMaxUsedPercent", 0, 100),
      usageAlertPercent: numberInRange(input.usageAlertPercent ?? 80, "usageAlertPercent", 0, 100),
      subscriptionGroupMode: groupMode,
      subscriptionGroupIds: groupMode === "explicit" ? ids(input.subscriptionGroupIds || [], "subscriptionGroupIds") : [],
      subscriptionResetWindows: choices(
        input.subscriptionResetWindows || ["weekly"],
        "subscriptionResetWindows",
        RESET_WINDOWS,
      ),
      publicSubscriberPreviewEnabled: Boolean(input.publicSubscriberPreviewEnabled ?? current.publicSubscriberPreviewEnabled ?? true),
      quotaSharingEnabled: Boolean(input.quotaSharingEnabled ?? current.quotaSharingEnabled ?? false),
      quotaSharingGroupId: provider === "cpr" ? null : (sharingGroupId ? positiveInteger(sharingGroupId, "quotaSharingGroupId") : null),
      quotaSharingReserveEnabled: Boolean(input.quotaSharingReserveEnabled ?? current.quotaSharingReserveEnabled ?? false),
      quotaSharingReservePercent: numberInRange(input.quotaSharingReservePercent ?? current.quotaSharingReservePercent ?? 10, "quotaSharingReservePercent", 0, 90),
      quotaSharingAutoRecalculateEnabled: Boolean(input.quotaSharingAutoRecalculateEnabled ?? current.quotaSharingAutoRecalculateEnabled ?? false),
      quotaSharingIntervalSeconds: positiveInteger(input.quotaSharingIntervalSeconds ?? current.quotaSharingIntervalSeconds ?? 300, "quotaSharingIntervalSeconds", 60, 86400),
      quotaSharingDisplayEnabled: Boolean(input.quotaSharingDisplayEnabled ?? current.quotaSharingDisplayEnabled ?? false),
      quotaSharingMode: quotaSharingMode(input.quotaSharingMode ?? current.quotaSharingMode ?? "equal"),
      quotaSharingWeights: quotaSharingWeights(input.quotaSharingWeights ?? current.quotaSharingWeights ?? {}),
      notificationChannelIds,
      notifyEnabled: Boolean(input.notifyEnabled),
      notifyTelegramEnabled: Boolean(input.notifyTelegramEnabled),
      telegramChatId: String(input.telegramChatId ?? "").trim(),
      notifyBarkEnabled: Boolean(input.notifyBarkEnabled),
      barkServer: input.barkServer ? normalizeBaseUrl(input.barkServer) : "",
      notifyEmailEnabled: Boolean(input.notifyEmailEnabled),
      emailSmtpHost: String(input.emailSmtpHost ?? "").trim(),
      emailSmtpPort: positiveInteger(input.emailSmtpPort ?? 465, "emailSmtpPort", 1, 65535),
      emailSmtpUser: String(input.emailSmtpUser ?? "").trim(),
      emailFrom: String(input.emailFrom ?? "").trim(),
      emailTo: String(input.emailTo ?? "").trim(),
      dryRun: Boolean(input.dryRun),
      enabled: Boolean(input.enabled),
    };
    if (provider === "cpr") {
      next.subscriptionGroupMode = "none";
      next.subscriptionGroupIds = [];
      next.publicSubscriberPreviewEnabled = false;
      next.quotaSharingEnabled = false;
      next.quotaSharingDisplayEnabled = false;
      next.quotaSharingGroupId = null;
      next.quotaSharingAutoRecalculateEnabled = false;
      next.clientKeyIds = clientKeyIds;
    } else {
      next.clientKeyIds = [];
    }

    if (boundSite) {
      next.authSecretCipher = "";
      if (boundSite.authSecretCipher) this.secretBox.decrypt(boundSite.authSecretCipher);
    } else {
      if (Object.hasOwn(input, "authSecret") && input.authSecret) {
        next.authSecretCipher = this.secretBox.encrypt(String(input.authSecret));
      }
      if (input.clearAuthSecret === true) next.authSecretCipher = "";
      if (input.useSavedSecret === true && input.templateId) {
        const template = this.database.getSite(input.templateId);
        if (!template?.authSecretCipher) throw new Error("Connection template credential is missing");
        next.authSecretCipher = template.authSecretCipher;
      } else if (input.useSavedSecret === true && current.authSecretCipher) {
        // keep current cipher
      }
      if (next.authSecretCipher) this.secretBox.decrypt(next.authSecretCipher);
    }

    if (Object.hasOwn(input, "telegramBotToken") && input.telegramBotToken) {
      next.telegramBotTokenCipher = this.secretBox.encrypt(String(input.telegramBotToken));
    }
    if (input.clearTelegramBotToken === true) next.telegramBotTokenCipher = "";
    if (Object.hasOwn(input, "barkKey") && input.barkKey) {
      next.barkKeyCipher = this.secretBox.encrypt(String(input.barkKey));
    }
    if (input.clearBarkKey === true) next.barkKeyCipher = "";
    if (Object.hasOwn(input, "emailSmtpPass") && input.emailSmtpPass) {
      next.emailSmtpPassCipher = this.secretBox.encrypt(String(input.emailSmtpPass));
    }
    if (input.clearEmailSmtpPass === true) next.emailSmtpPassCipher = "";
    if (next.telegramBotTokenCipher) this.secretBox.decrypt(next.telegramBotTokenCipher);
    if (next.barkKeyCipher) this.secretBox.decrypt(next.barkKeyCipher);
    if (next.emailSmtpPassCipher) this.secretBox.decrypt(next.emailSmtpPassCipher);
    if (next.notifyTelegramEnabled && (!next.telegramChatId || !next.telegramBotTokenCipher)) {
      throw new Error("A Telegram bot token and chat id are required when Telegram notifications are enabled");
    }
    if (next.notifyBarkEnabled && !next.barkKeyCipher) {
      throw new Error("A Bark device key is required when Bark notifications are enabled");
    }
    if (next.notifyEmailEnabled && (!next.emailSmtpHost || !next.emailTo)) {
      throw new Error("An SMTP host and recipient address are required when email notifications are enabled");
    }

    const resolvedBaseUrl = boundSite ? boundSite.baseUrl : next.baseUrl;
    const resolvedSecretCipher = boundSite ? boundSite.authSecretCipher : next.authSecretCipher;
    if (next.enabled && (!resolvedBaseUrl || !next.sourceAccountId || !resolvedSecretCipher)) {
      throw new Error("baseUrl, sourceAccountId and an administrator credential are required before enabling monitoring");
    }
    if (next.quotaSharingEnabled && !next.quotaSharingGroupId) {
      throw new Error("启用额度均分前，请指定专用订阅分组 ID");
    }
    if (next.quotaSharingEnabled && this.database.listMonitors().some((monitor) => {
      const other = this.resolveSiteOverlay(monitor);
      return other.id !== next.id && other.quotaSharingEnabled
        && other.baseUrl === resolvedBaseUrl && other.quotaSharingGroupId === next.quotaSharingGroupId;
    })) {
      throw new Error("该分组已有额度均分任务，请勿重复分配同一额度池");
    }
    return next;
  }

  create(input = {}) {
    const id = crypto.randomUUID();
    const defaults = {
      id,
      name: input.name || `Codex monitor ${this.database.listMonitors().length + 1}`,
      ...structuredClone(DEFAULT_MONITOR_CONFIG),
    };
    const next = this.normalize({ ...defaults, ...input }, defaults);
    this.database.createMonitor(next);
    this.database.clearMonitorState(id, next.sourceAccountId);
    return this.getPublic(id);
  }

  update(id, input) {
    const current = this.database.getMonitor(id);
    if (!current) throw new Error("Monitor not found");
    const next = this.normalize(input, current);
    const currentResolved = this.resolveSiteOverlay(current);
    const nextResolved = this.resolveSiteOverlay(next);
    const baselineChanged =
      currentResolved.baseUrl !== nextResolved.baseUrl ||
      currentResolved.provider !== nextResolved.provider ||
      current.sourceAccountId !== next.sourceAccountId ||
      JSON.stringify(current.monitorWindows) !== JSON.stringify(next.monitorWindows);
    this.database.saveMonitor(id, next);
    const sharingFields = ["baseUrl", "sourceAccountId", "authSecretCipher", "quotaSharingEnabled", "quotaSharingGroupId",
      "quotaSharingReserveEnabled", "quotaSharingReservePercent", "quotaSharingAutoRecalculateEnabled",
      "quotaSharingIntervalSeconds", "quotaSharingDisplayEnabled", "quotaSharingMode", "quotaSharingWeights", "dryRun"];
    if (sharingFields.some((key) => JSON.stringify(currentResolved[key]) !== JSON.stringify(nextResolved[key]))) {
      this.database.setSetting(`quota_sharing:${id}`, null);
    }
    let cancelledEvents = 0;
    if (baselineChanged) {
      this.database.clearMonitorState(id, next.sourceAccountId);
      cancelledEvents = this.database.cancelPendingEvents(id, "Monitor identity changed");
    }
    return { monitor: this.getPublic(id), baselineChanged, cancelledEvents };
  }

  setEnabled(id, enabled) {
    const current = this.database.getMonitor(id);
    if (!current) throw new Error("Monitor not found");
    const nextEnabled = Boolean(enabled);
    const resolved = this.resolveSiteOverlay(current);
    if (nextEnabled) {
      if (resolved.siteMissing) throw new Error("绑定的站点不存在，无法启用监控");
      if (!resolved.baseUrl || !current.sourceAccountId || !resolved.authSecretCipher) {
        throw new Error("请先完善站点连接与源账号 ID 后再启用监控");
      }
      this.secretBox.decrypt(resolved.authSecretCipher);
    }
    this.database.saveMonitor(id, { ...current, enabled: nextEnabled });
    return this.getPublic(id);
  }

  delete(id) {
    if (!this.database.getMonitor(id)) throw new Error("Monitor not found");
    return this.database.deleteMonitor(id);
  }

  /* ---------- Sites ---------- */

  siteFingerprint(siteOrConfig) {
    if (!siteOrConfig?.baseUrl || !siteOrConfig?.authSecretCipher) return null;
    try {
      const secret = this.secretBox.decrypt(siteOrConfig.authSecretCipher);
      if (!secret) return null;
      return JSON.stringify([
        siteOrConfig.provider || "sub2api",
        siteOrConfig.baseUrl,
        siteOrConfig.authType === "jwt" ? "jwt" : "apiKey",
        secret,
      ]);
    } catch {
      return null;
    }
  }

  toSitePublic(site, boundMonitorIds = null, duplicateGroup = null) {
    if (!site) return null;
    const idsList = boundMonitorIds ?? this.database.listMonitors()
      .filter((monitor) => monitor.siteId === site.id)
      .map((monitor) => monitor.id);
    return {
      id: site.id,
      name: site.name,
      provider: site.provider,
      baseUrl: site.baseUrl,
      authType: site.authType,
      note: site.note || "",
      authSecretConfigured: Boolean(site.authSecretCipher),
      authSecretInvalid: this.isInvalidCipher(site.authSecretCipher),
      boundMonitorIds: idsList,
      boundMonitorCount: idsList.length,
      duplicateGroup,
      createdAt: site.createdAt,
      updatedAt: site.updatedAt,
    };
  }

  listSitesPublic() {
    const boundMap = new Map();
    for (const monitor of this.database.listMonitors()) {
      if (!monitor.siteId) continue;
      if (!boundMap.has(monitor.siteId)) boundMap.set(monitor.siteId, []);
      boundMap.get(monitor.siteId).push(monitor.id);
    }
    const sites = this.database.listSites();
    const fpCounts = new Map();
    const fps = new Map();
    for (const site of sites) {
      const fp = this.siteFingerprint(site);
      fps.set(site.id, fp);
      if (fp) fpCounts.set(fp, (fpCounts.get(fp) || 0) + 1);
    }
    const groupNumbers = new Map();
    let nextGroup = 1;
    for (const [fp, count] of fpCounts) {
      if (count >= 2) {
        groupNumbers.set(fp, nextGroup);
        nextGroup += 1;
      }
    }
    return sites.map((site) => {
      const fp = fps.get(site.id);
      const dupGroup = fp ? (groupNumbers.get(fp) || null) : null;
      return this.toSitePublic(site, boundMap.get(site.id) || [], dupGroup);
    });
  }

  getSitePrivate(id) {
    const site = this.database.getSite(id);
    if (!site) throw new Error("站点不存在");
    return {
      ...site,
      authSecret: site.authSecretCipher ? this.secretBox.decrypt(site.authSecretCipher) : "",
    };
  }

  createSite(input = {}) {
    const id = crypto.randomUUID();
    const provider = providerName(input.provider);
    const name = normalizeName(input.name);
    const baseUrl = normalizeBaseUrl(input.baseUrl);
    if (!baseUrl) throw new Error("baseUrl is required");
    const authType = input.authType === "jwt" ? "jwt" : "apiKey";
    const secret = String(input.authSecret || "").trim();
    if (!secret) throw new Error("authSecret is required when creating a site");
    const note = normalizeNote(input.note);
    const fingerprint = JSON.stringify([provider, baseUrl, authType, secret]);
    const duplicate = this.database.listSites().find((site) => this.siteFingerprint(site) === fingerprint);
    if (duplicate) {
      throw new Error(`已存在配置完全相同的站点「${duplicate.name}」，请直接复用该站点`);
    }
    const authSecretCipher = this.secretBox.encrypt(secret);
    this.secretBox.decrypt(authSecretCipher);
    return this.toSitePublic(this.database.saveSite({
      id, name, provider, baseUrl, authType, authSecretCipher, note,
    }), []);
  }

  updateSite(id, input = {}) {
    const current = this.database.getSite(id);
    if (!current) throw new Error("Site not found");
    const provider = providerName(input.provider ?? current.provider);
    const name = normalizeName(input.name ?? current.name);
    const baseUrl = normalizeBaseUrl(Object.hasOwn(input, "baseUrl") ? input.baseUrl : current.baseUrl);
    if (!baseUrl) throw new Error("baseUrl is required");
    const authType = (input.authType ?? current.authType) === "jwt" ? "jwt" : "apiKey";
    const note = Object.hasOwn(input, "note") ? normalizeNote(input.note) : (current.note || "");
    const boundMonitors = this.database.listMonitors().filter((monitor) => monitor.siteId === id);
    if (provider !== current.provider && boundMonitors.length > 0) {
      throw new Error(`已有 ${boundMonitors.length} 个监控绑定此站点，无法切换后端类型`);
    }
    let authSecretCipher = current.authSecretCipher;
    if (Object.hasOwn(input, "authSecret") && input.authSecret) {
      authSecretCipher = this.secretBox.encrypt(String(input.authSecret));
    }
    if (input.clearAuthSecret === true) throw new Error("Site credentials cannot be cleared");
    this.secretBox.decrypt(authSecretCipher);
    const saved = this.database.saveSite({
      id, name, provider, baseUrl, authType, authSecretCipher, note,
    });
    const baselineChanged = current.baseUrl !== saved.baseUrl || current.provider !== saved.provider;
    const secretChanged = current.authSecretCipher !== saved.authSecretCipher;
    if (baselineChanged || secretChanged) {
      for (const monitor of boundMonitors) {
        this.database.setSetting(`quota_sharing:${monitor.id}`, null);
      }
    }
    if (baselineChanged) {
      for (const monitor of boundMonitors) {
        this.database.clearMonitorState(monitor.id, monitor.sourceAccountId);
        this.database.cancelPendingEvents(monitor.id, "Site connection changed");
      }
    }
    return {
      site: this.toSitePublic(saved, boundMonitors.map((monitor) => monitor.id)),
      affectedMonitorIds: boundMonitors.map((monitor) => monitor.id),
      baselineChanged,
    };
  }

  deleteSite(id) {
    if (!this.database.getSite(id)) throw new Error("Site not found");
    const bound = this.database.listMonitors().filter((monitor) => monitor.siteId === id);
    if (bound.length > 0) {
      throw new Error(`仍有 ${bound.length} 个监控任务绑定此站点，请先解除绑定后再删除`);
    }
    return this.database.deleteSite(id);
  }

  extractSiteFromMonitor(monitorId, { name } = {}) {
    const current = this.database.getMonitor(monitorId);
    if (!current) throw new Error("Monitor not found");
    if (current.siteId) throw new Error("该监控任务已绑定站点");
    if (!current.baseUrl || !current.authSecretCipher) {
      throw new Error("该监控任务尚未配置完整的连接信息，无法提取为站点");
    }
    this.secretBox.decrypt(current.authSecretCipher);
    const fp = this.siteFingerprint(current);
    const existingSite = fp
      ? this.database.listSites().find((site) => this.siteFingerprint(site) === fp)
      : null;
    let site = existingSite;
    const reused = Boolean(existingSite);
    if (!site) {
      const fallbackName = current.name || current.baseUrl.replace(/^https?:\/\//, "");
      const siteName = normalizeName(name || fallbackName);
      site = this.database.saveSite({
        id: crypto.randomUUID(),
        name: siteName,
        provider: current.provider || "sub2api",
        baseUrl: current.baseUrl,
        authType: current.authType === "jwt" ? "jwt" : "apiKey",
        authSecretCipher: current.authSecretCipher,
        note: "",
      });
    }
    this.database.saveMonitor(monitorId, {
      ...current,
      siteId: site.id,
      authSecretCipher: "",
    });
    return {
      site: this.toSitePublic(site),
      monitor: this.getPublic(monitorId),
      reused,
    };
  }

  extractAllLegacySites() {
    const legacyMonitors = this.database.listMonitors()
      .filter((monitor) => !monitor.siteId && monitor.baseUrl && monitor.authSecretCipher);
    const sitesByFp = new Map();
    for (const site of this.database.listSites()) {
      const fp = this.siteFingerprint(site);
      if (fp && !sitesByFp.has(fp)) sitesByFp.set(fp, site);
    }

    const grouped = new Map();
    for (const monitor of legacyMonitors) {
      const fp = this.siteFingerprint(monitor);
      if (!fp) continue;
      if (!grouped.has(fp)) grouped.set(fp, []);
      grouped.get(fp).push(monitor);
    }

    let createdCount = 0;
    const reusedIds = new Set();
    let boundMonitorCount = 0;
    for (const [fp, monitors] of grouped) {
      let site = sitesByFp.get(fp);
      if (site) {
        reusedIds.add(site.id);
      } else {
        const first = monitors[0];
        let defaultName = first.name;
        if (monitors.length > 1) {
          try {
            const host = new URL(first.baseUrl).host;
            defaultName = `${(first.provider || "sub2api").toUpperCase()} · ${host}`;
          } catch {
            defaultName = first.name;
          }
        }
        site = this.database.saveSite({
          id: crypto.randomUUID(),
          name: normalizeName(String(defaultName || "Site").slice(0, 80)),
          provider: first.provider || "sub2api",
          baseUrl: first.baseUrl,
          authType: first.authType === "jwt" ? "jwt" : "apiKey",
          authSecretCipher: first.authSecretCipher,
          note: "",
        });
        sitesByFp.set(fp, site);
        createdCount += 1;
      }

      for (const monitor of monitors) {
        this.database.saveMonitor(monitor.id, {
          ...monitor,
          siteId: site.id,
          authSecretCipher: "",
        });
        boundMonitorCount += 1;
      }
    }

    return {
      createdCount,
      reusedCount: reusedIds.size,
      boundMonitorCount,
      sites: this.listSitesPublic(),
    };
  }

  mergeDuplicateSites() {
    const monitors = this.database.listMonitors();
    const boundCounts = new Map();
    for (const monitor of monitors) {
      if (monitor.siteId) boundCounts.set(monitor.siteId, (boundCounts.get(monitor.siteId) || 0) + 1);
    }

    const grouped = new Map();
    for (const site of this.database.listSites()) {
      const fp = this.siteFingerprint(site);
      if (!fp) continue;
      if (!grouped.has(fp)) grouped.set(fp, []);
      grouped.get(fp).push(site);
    }

    let mergedGroups = 0;
    let removedCount = 0;
    let reboundMonitorCount = 0;
    for (const list of grouped.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => {
        const countDiff = (boundCounts.get(b.id) || 0) - (boundCounts.get(a.id) || 0);
        if (countDiff !== 0) return countDiff;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
      const primary = list[0];
      let note = primary.note || "";
      const duplicateIds = new Set();
      for (const dup of list.slice(1)) {
        if (!note && dup.note) note = dup.note;
        duplicateIds.add(dup.id);
      }
      if (note !== (primary.note || "")) {
        this.database.saveSite({ ...primary, note });
      }
      for (const monitor of monitors) {
        if (monitor.siteId && duplicateIds.has(monitor.siteId)) {
          this.database.saveMonitor(monitor.id, { ...monitor, siteId: primary.id, authSecretCipher: "" });
          reboundMonitorCount += 1;
        }
      }
      for (const dupId of duplicateIds) {
        this.database.deleteSite(dupId);
        removedCount += 1;
      }
      mergedGroups += 1;
    }

    return { mergedGroups, removedCount, reboundMonitorCount };
  }

  /* ---------- Connection Templates (Legacy Alias over Sites) ---------- */

  listTemplatesPublic() {
    return this.listSitesPublic().map((site) => this.toTemplatePublic(site));
  }

  createTemplate(input = {}) {
    return this.toTemplatePublic(this.createSite(input));
  }

  updateTemplate(id, input = {}) {
    return this.toTemplatePublic(this.updateSite(id, input).site);
  }

  deleteTemplate(id) {
    return this.deleteSite(id);
  }

  applyTemplate(id) {
    const template = this.database.getSite(id);
    if (!template) throw new Error("Connection template not found");
    return {
      provider: template.provider,
      baseUrl: template.baseUrl,
      authType: template.authType,
      authSecretCipher: template.authSecretCipher,
      useSavedSecret: true,
    };
  }

  toTemplatePublic(template) {
    if (!template) return null;
    return {
      id: template.id,
      name: template.name,
      provider: template.provider,
      baseUrl: template.baseUrl,
      authType: template.authType,
      authSecretConfigured: Object.hasOwn(template, "authSecretConfigured")
        ? Boolean(template.authSecretConfigured)
        : Boolean(template.authSecretCipher),
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
    };
  }

  /* ---------- Notification Channels ---------- */

  channelFingerprint(type, cfg = {}) {
    if (type === "telegram") {
      return JSON.stringify(["telegram", String(cfg.chatId || "").trim(), String(cfg.botToken || "")]);
    }
    if (type === "bark") {
      return JSON.stringify([
        "bark",
        String(cfg.server || "").trim(),
        String(cfg.group || "SubMonitor").trim() || "SubMonitor",
        String(cfg.key || ""),
      ]);
    }
    if (type === "email") {
      return JSON.stringify([
        "email",
        String(cfg.smtpHost || "").trim(),
        Number(cfg.smtpPort || 465),
        String(cfg.smtpUser || "").trim(),
        String(cfg.smtpPass || ""),
        String(cfg.from || "").trim(),
        String(cfg.to || "").trim(),
      ]);
    }
    if (type === "webhook") {
      return JSON.stringify([
        "webhook",
        String(cfg.url || "").trim(),
        String(cfg.format || "json").toLowerCase(),
        String(cfg.secret || ""),
      ]);
    }
    return null;
  }

  safeChannelFingerprint(channel) {
    try {
      const decrypted = this.decryptChannel(channel);
      return this.channelFingerprint(channel.type, decrypted.config);
    } catch {
      return null;
    }
  }

  toNotificationChannelPublic(channel, boundMonitorIds = null, duplicateGroup = null) {
    if (!channel) return null;
    const idsList = boundMonitorIds ?? this.database.listMonitors()
      .filter((monitor) => Array.isArray(monitor.notificationChannelIds) && monitor.notificationChannelIds.includes(channel.id))
      .map((monitor) => monitor.id);
    const cfg = channel.config || {};
    let publicConfig = {};
    if (channel.type === "telegram") {
      publicConfig = {
        chatId: cfg.chatId || "",
        botTokenConfigured: Boolean(cfg.botTokenCipher),
        botTokenInvalid: this.isInvalidCipher(cfg.botTokenCipher),
      };
    } else if (channel.type === "bark") {
      publicConfig = {
        server: cfg.server || "",
        group: cfg.group || "SubMonitor",
        keyConfigured: Boolean(cfg.keyCipher),
        keyInvalid: this.isInvalidCipher(cfg.keyCipher),
      };
    } else if (channel.type === "email") {
      publicConfig = {
        smtpHost: cfg.smtpHost || "",
        smtpPort: cfg.smtpPort || 465,
        smtpUser: cfg.smtpUser || "",
        from: cfg.from || "",
        to: cfg.to || "",
        smtpPassConfigured: Boolean(cfg.smtpPassCipher),
        smtpPassInvalid: this.isInvalidCipher(cfg.smtpPassCipher),
      };
    } else if (channel.type === "webhook") {
      publicConfig = {
        url: cfg.url || "",
        format: cfg.format || "json",
        secretConfigured: Boolean(cfg.secretCipher),
        secretInvalid: this.isInvalidCipher(cfg.secretCipher),
      };
    }
    return {
      id: channel.id,
      name: channel.name,
      type: channel.type,
      enabled: Boolean(channel.enabled),
      isDefault: Boolean(channel.isDefault),
      events: Array.isArray(channel.events) ? channel.events : [...DEFAULT_NOTIFY_EVENTS],
      config: publicConfig,
      boundMonitorIds: idsList,
      boundMonitorCount: idsList.length,
      duplicateGroup,
      createdAt: channel.createdAt,
      updatedAt: channel.updatedAt,
    };
  }

  listNotificationChannelsPublic() {
    const boundMap = new Map();
    for (const monitor of this.database.listMonitors()) {
      for (const channelId of monitor.notificationChannelIds || []) {
        if (!boundMap.has(channelId)) boundMap.set(channelId, []);
        boundMap.get(channelId).push(monitor.id);
      }
    }
    const channels = this.database.listNotificationChannels();
    const fpCounts = new Map();
    const fps = new Map();
    for (const ch of channels) {
      const fp = this.safeChannelFingerprint(ch);
      fps.set(ch.id, fp);
      if (fp) fpCounts.set(fp, (fpCounts.get(fp) || 0) + 1);
    }
    const groupNumbers = new Map();
    let nextGroup = 1;
    for (const [fp, count] of fpCounts) {
      if (count >= 2) {
        groupNumbers.set(fp, nextGroup);
        nextGroup += 1;
      }
    }
    return channels.map((channel) => {
      const fp = fps.get(channel.id);
      const dupGroup = fp ? (groupNumbers.get(fp) || null) : null;
      return this.toNotificationChannelPublic(channel, boundMap.get(channel.id) || [], dupGroup);
    });
  }

  extractLegacyNotificationChannels() {
    const monitors = this.database.listMonitors();
    const channelsByFp = new Map();
    for (const ch of this.database.listNotificationChannels()) {
      const fp = this.safeChannelFingerprint(ch);
      if (fp && !channelsByFp.has(fp)) channelsByFp.set(fp, ch);
    }

    let createdCount = 0;
    const reusedIds = new Set();
    let updatedMonitorCount = 0;

    const ensureChannel = (fp, payload) => {
      const existing = channelsByFp.get(fp);
      if (existing) {
        reusedIds.add(existing.id);
        return existing;
      }
      const created = this.database.saveNotificationChannel({
        id: crypto.randomUUID(),
        name: normalizeName(String(payload.name).slice(0, 80)),
        type: payload.type,
        enabled: true,
        isDefault: false,
        events: [...DEFAULT_NOTIFY_EVENTS],
        config: payload.config,
      });
      channelsByFp.set(fp, created);
      createdCount += 1;
      return created;
    };

    for (const monitor of monitors) {
      const hasLegacyData = Boolean(
        monitor.notifyTelegramEnabled
        || monitor.notifyBarkEnabled
        || monitor.notifyEmailEnabled
        || (monitor.telegramBotTokenCipher && monitor.telegramChatId)
        || monitor.barkKeyCipher
        || (monitor.emailSmtpHost && monitor.emailTo),
      );
      if (!hasLegacyData) continue;

      const nextChannelIds = [...(monitor.notificationChannelIds || [])];

      if (monitor.telegramBotTokenCipher && monitor.telegramChatId) {
        try {
          const botToken = this.secretBox.decrypt(monitor.telegramBotTokenCipher);
          const fp = this.channelFingerprint("telegram", { chatId: monitor.telegramChatId, botToken });
          const ch = ensureChannel(fp, {
            type: "telegram",
            name: `Telegram · ${monitor.telegramChatId}`,
            config: { chatId: monitor.telegramChatId, botTokenCipher: monitor.telegramBotTokenCipher },
          });
          if (monitor.notifyTelegramEnabled && !nextChannelIds.includes(ch.id)) {
            nextChannelIds.push(ch.id);
          }
        } catch {
          // Ignore undecryptable inline token
        }
      }

      if (monitor.barkKeyCipher) {
        try {
          const key = this.secretBox.decrypt(monitor.barkKeyCipher);
          const fp = this.channelFingerprint("bark", { server: monitor.barkServer || "", group: "SubMonitor", key });
          const serverHost = monitor.barkServer ? monitor.barkServer.replace(/^https?:\/\//, "") : "";
          const ch = ensureChannel(fp, {
            type: "bark",
            name: serverHost ? `Bark · ${serverHost}` : `Bark · ${monitor.name}`,
            config: { server: monitor.barkServer || "", group: "SubMonitor", keyCipher: monitor.barkKeyCipher },
          });
          if (monitor.notifyBarkEnabled && !nextChannelIds.includes(ch.id)) {
            nextChannelIds.push(ch.id);
          }
        } catch {
          // Ignore undecryptable inline key
        }
      }

      if (monitor.emailSmtpHost && monitor.emailTo) {
        try {
          const smtpPass = monitor.emailSmtpPassCipher ? this.secretBox.decrypt(monitor.emailSmtpPassCipher) : "";
          const fp = this.channelFingerprint("email", {
            smtpHost: monitor.emailSmtpHost,
            smtpPort: monitor.emailSmtpPort || 465,
            smtpUser: monitor.emailSmtpUser || "",
            smtpPass,
            from: monitor.emailFrom || "",
            to: monitor.emailTo,
          });
          const ch = ensureChannel(fp, {
            type: "email",
            name: `邮件 · ${monitor.emailTo}`,
            config: {
              smtpHost: monitor.emailSmtpHost,
              smtpPort: monitor.emailSmtpPort || 465,
              smtpUser: monitor.emailSmtpUser || "",
              smtpPassCipher: monitor.emailSmtpPassCipher || "",
              from: monitor.emailFrom || "",
              to: monitor.emailTo,
            },
          });
          if (monitor.notifyEmailEnabled && !nextChannelIds.includes(ch.id)) {
            nextChannelIds.push(ch.id);
          }
        } catch {
          // Ignore undecryptable inline smtp password
        }
      }

      this.database.saveMonitor(monitor.id, {
        ...monitor,
        notificationChannelIds: [...new Set(nextChannelIds)],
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
      });
      updatedMonitorCount += 1;
    }

    return {
      createdCount,
      reusedCount: reusedIds.size,
      updatedMonitorCount,
      channels: this.listNotificationChannelsPublic(),
    };
  }

  mergeDuplicateNotificationChannels() {
    const monitors = this.database.listMonitors();
    const boundCounts = new Map();
    for (const monitor of monitors) {
      for (const chId of monitor.notificationChannelIds || []) {
        boundCounts.set(chId, (boundCounts.get(chId) || 0) + 1);
      }
    }

    const grouped = new Map();
    for (const ch of this.database.listNotificationChannels()) {
      const fp = this.safeChannelFingerprint(ch);
      if (!fp) continue;
      if (!grouped.has(fp)) grouped.set(fp, []);
      grouped.get(fp).push(ch);
    }

    let mergedGroups = 0;
    let removedCount = 0;
    const redirectMap = new Map();

    for (const list of grouped.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => {
        const countDiff = (boundCounts.get(b.id) || 0) - (boundCounts.get(a.id) || 0);
        if (countDiff !== 0) return countDiff;
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
      const primary = list[0];
      for (const dup of list.slice(1)) {
        redirectMap.set(dup.id, primary.id);
      }
      mergedGroups += 1;
    }

    if (redirectMap.size > 0) {
      for (const monitor of monitors) {
        const list = monitor.notificationChannelIds || [];
        if (list.some((id) => redirectMap.has(id))) {
          const next = [...new Set(list.map((id) => redirectMap.get(id) || id))];
          this.database.saveMonitor(monitor.id, { ...monitor, notificationChannelIds: next });
        }
      }
      for (const dupId of redirectMap.keys()) {
        this.database.deleteNotificationChannel(dupId);
        removedCount += 1;
      }
    }

    return { mergedGroups, removedCount };
  }

  getNotificationChannelPrivate(id) {
    const channel = this.database.getNotificationChannel(id);
    if (!channel) throw new Error("通知渠道不存在");
    return this.decryptChannel(channel);
  }

  createNotificationChannel(input = {}) {
    const id = crypto.randomUUID();
    const type = normalizeChannelType(input.type);
    const name = normalizeName(input.name);
    const enabled = input.enabled !== undefined ? Boolean(input.enabled) : true;
    const isDefault = Boolean(input.isDefault);
    const events = normalizeChannelEvents(input.events);
    const config = this.normalizeChannelConfig(type, input.config || {}, {});
    const saved = this.database.saveNotificationChannel({
      id, name, type, enabled, isDefault, events, config,
    });
    return this.toNotificationChannelPublic(saved, []);
  }

  updateNotificationChannel(id, input = {}) {
    const current = this.database.getNotificationChannel(id);
    if (!current) throw new Error("通知渠道不存在");
    const type = Object.hasOwn(input, "type") ? normalizeChannelType(input.type) : current.type;
    if (type !== current.type) throw new Error("不支持修改已有渠道的类型，请新建渠道");
    const name = normalizeName(Object.hasOwn(input, "name") ? input.name : current.name);
    const enabled = Object.hasOwn(input, "enabled") ? Boolean(input.enabled) : current.enabled;
    const isDefault = Object.hasOwn(input, "isDefault") ? Boolean(input.isDefault) : current.isDefault;
    const events = Object.hasOwn(input, "events") ? normalizeChannelEvents(input.events) : current.events;
    const config = Object.hasOwn(input, "config")
      ? this.normalizeChannelConfig(type, input.config || {}, current.config || {})
      : current.config;
    const saved = this.database.saveNotificationChannel({
      id, name, type, enabled, isDefault, events, config,
    });
    return this.toNotificationChannelPublic(saved);
  }

  deleteNotificationChannel(id) {
    if (!this.database.getNotificationChannel(id)) throw new Error("通知渠道不存在");
    for (const monitor of this.database.listMonitors()) {
      if (Array.isArray(monitor.notificationChannelIds) && monitor.notificationChannelIds.includes(id)) {
        this.database.saveMonitor(monitor.id, {
          ...monitor,
          notificationChannelIds: monitor.notificationChannelIds.filter((item) => item !== id),
        });
      }
    }
    return this.database.deleteNotificationChannel(id);
  }

  isRunnable(config) {
    return Boolean(config && !config.siteMissing && config.baseUrl && config.sourceAccountId && config.authSecret);
  }

  forMonitor(id) {
    return {
      getPublic: () => this.getPublic(id),
      getPrivate: () => this.getPrivate(id),
      isRunnable: (config) => this.isRunnable(config),
    };
  }
}
