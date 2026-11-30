# SubMonitor

SubMonitor 是面向 Sub2API / CPR 的 Codex OAuth 额度周期监控和自动恢复控制台。它只读取 Codex 上游额度，不调用任何 OpenAI 上游额度重置接口。

检测到 Codex OAuth 账号自然进入新额度周期后，SubMonitor 可以自动：

1. 恢复源账号的异常、限流和临时不可调度状态。
2. 重置同一后端实例内指定目标账号的本地额度计数（Sub2API `reset-quota` / CPR `recover`）。
3. Sub2API：重置关联订阅分组中有效用户订阅的日、周或月额度；CPR：清零选定 Client Key 的日／周预算（`reset-budget`）。
4. 保存命名的加密连接模板，一键套用到监控任务。

## 功能

- 无需登录的公开监控页；配置与审计后台单独登录
- 支持多个独立 Codex OAuth 监控任务；每个任务可选 Sub2API 或 CPR 后端、独立凭据、源账号、目标账号，以及 Sub2API 订阅规则或 CPR Client Key 预算重置
- 后台展示订阅分组中的有效用户，邮箱和用户名在服务端脱敏后再传给浏览器
- Sub2API 风格的响应式 React 控制台和 Node.js 后台服务
- `5h`、`7d`、`primary`、`secondary` 额度窗口
- 以 `reset_at` 周期推进为主要判据
- 展示账号实时并发（当前/上限），随每次轮询更新
- 额度窗口使用率趋势图
- 使用率预警：超过配置阈值、额度耗尽两个事件分别通知一次（每个窗口周期各一次）
- `5% -> 0%`、`0% -> 0%` 均可识别
- 连续快照确认，避免瞬时数据误判
- SQLite 基线、事件、动作状态和审计日志
- 源账号、目标账号和订阅动作逐项记录及失败续跑
- SSE 实时状态更新
- AES-256-GCM 加密保存 Sub2API 管理凭据
- 管理员登录、HttpOnly Cookie、同源检查和登录限速
- 默认 dry-run，预览事件不会在关闭 dry-run 后补执行
- Docker Compose 部署和 GitHub Actions 验证

## 快速部署

需要 Docker 和 Docker Compose。

```bash
cp .env.example .env
```

编辑 `.env`，至少设置：

```dotenv
SUBMONITOR_ADMIN_PASSWORD=一个至少12位的管理密码
SUBMONITOR_MASTER_KEY=一个至少32位且长期保持不变的随机密钥
```

启动：

```bash
docker compose pull
docker compose up -d
```

正式部署默认直接拉取 GitHub Actions 构建的 GHCR 镜像，不在 1C1G 服务器上安装依赖或编译前端。更新版本时执行 `git pull && docker compose pull && docker compose up -d`。如果 GHCR 镜像尚未公开或服务器无法拉取，再使用 `docker compose up -d --build` 本地构建。

如果必须本地构建，国内服务器可以在 `.env` 中设置 `NPM_REGISTRY=https://registry.npmmirror.com`，构建缓存和重试参数已经写入 Dockerfile。

访问 `http://服务器地址:8787` 会直接进入公开监控页，不需要登录。配置和审计页面使用 `SUBMONITOR_ADMIN_PASSWORD` 登录后访问。

首次进入“配置”页面后，可以创建任意数量的监控任务。每个任务分别填写 Sub2API 地址、管理员 API Key 或 JWT、Codex 源账号、目标账号和订阅规则；不同任务的凭据、基线、快照、事件和调度器互相隔离。

后台安全设置位于“配置”页面顶部。管理员可以在“后台安全”中生成 TOTP 绑定密钥，将密钥或导入 URI 添加到 Google Authenticator、Microsoft Authenticator、1Password、Aegis 等身份验证器，再输入 6 位验证码启用 2FA。启用后后台登录需要管理员密码和动态验证码；停用 2FA 还需要再次输入管理员密码和当前验证码。2FA 密钥与 Sub2API 凭据一样使用 `SUBMONITOR_MASTER_KEY` 加密保存。

登录风控会记录管理员账户和来源地址的失败次数。15 分钟窗口内达到 5 次、8 次、12 次和 20 次失败时，分别封禁约 1 分钟、5 分钟、30 分钟和 24 小时；封禁状态写入 SQLite，服务重启后仍然有效。丢失身份验证器时，需要恢复原来的主密钥后通过数据库维护方式清除 `auth_2fa` 设置，再重新绑定。

公网部署应通过 HTTPS 反向代理访问，并设置：

```dotenv
SUBMONITOR_COOKIE_SECURE=true
```

## 本地开发

要求 Node.js 24 和 pnpm 11。

```bash
pnpm install
pnpm dev
```

开发模式地址：

- 前端：`http://127.0.0.1:5173`
- 后端：`http://127.0.0.1:8787`

启动后端前需要设置：

```dotenv
SUBMONITOR_ADMIN_PASSWORD=replace-with-a-long-admin-password
SUBMONITOR_MASTER_KEY=replace-with-at-least-32-random-characters
```

生产构建：

```bash
pnpm build
pnpm start
```

## 自然重置判定

首次快照只建立基线。正常路径要求：

```text
old.used_percent > 0
new.reset_at > old.reset_at + resetGraceSeconds
```

有使用量的窗口会报告固定绝对边界，周期结束时边界前进即可识别，即使旧边界尚未到期。空闲窗口的 `reset_at` 是滚动值（约 `now + limit_window_seconds`），每次读取都会前移，因此要求旧周期有使用量来排除滚动边界误报。

默认连续确认一次（首次检测到候选后立即确认并执行动作）。`allowed` 和 `limit_reached` 不参与正常路径判定。存在待确认候选时，下一次轮询会缩短到 `pendingConfirmIntervalSeconds`（默认 60 秒）以尽快完成确认，确认或取消后恢复配置的平时轮询间隔；这不会提高平时对 Codex 额度接口的请求频率。若把连续确认次数设为 2 或更高，则需连续多次确认后才执行。

当新周期暂时缺少 `reset_at` 时，才使用保守回退：旧边界已过期、当前使用率不高于配置阈值且低于旧使用率。

每个事件使用以下唯一键：

```text
monitorId:sourceAccountId:window:oldResetAt
```

建议只配置一个权威窗口。同时配置 `5h` 和 `7d` 时，两个窗口各自切换都会生成事件。

## 动作顺序

正常模式下：

```text
恢复源账号
  -> 并行重置目标账号本地额度（最多 8 路）
  -> 发现有效订阅
  -> 并行重置订阅额度（最多 8 路）
```

源账号恢复失败会阻断后续动作。目标账号与订阅的写操作在确认后并行执行，以缩短整条动作链耗时，但不会额外请求 Codex 上游额度。其他失败动作会保留在 `pending` 事件中，下次轮询只重试未成功项。

修改 Sub2API 地址、源账号或监控窗口会建立新基线，并取消旧连接下尚未完成的事件，避免旧动作在新账号或新实例上续跑。

使用的 Sub2API 管理接口：

```text
GET  /api/v1/admin/openai/accounts/:id/quota
POST /api/v1/admin/accounts/:id/recover-state
POST /api/v1/admin/accounts/:id/reset-quota
GET  /api/v1/admin/accounts/:id
GET  /api/v1/admin/groups/all
GET  /api/v1/admin/subscriptions
POST /api/v1/admin/subscriptions/:id/reset-quota
```

`reset-quota` 操作的是 Sub2API 本地计数，不会重置目标服务商的真实上游额度。

## 重置提醒

每个监控任务可以在「重置提醒」区域独立配置 Telegram、Bark 和邮件三个通知渠道。识别到自然重置并完成确认后立即推送（先通知、后执行动作），预览模式同样会通知。每类通知可通过对应渠道旁的「发送测试」按钮验证配置。

通知场景：

- 重置确认：使用率从旧周期切换到新周期（先通知、后执行动作）
- 使用率预警：使用率超过「额度监控」中的预警阈值（默认 80%）时提醒一次；额度耗尽（达到 100% 或上游 `limit_reached`）时再提醒一次。进入对应状态时各通知一次，使用率回落后再次触发
- 动作失败：`recover-state`、`reset-quota` 等写操作失败时提醒（失败动作会持续重试，同一事件每 2 小时最多提醒一次）

- Telegram：填写 Bot Token 和 Chat ID，通过 `https://api.telegram.org/bot<token>/sendMessage` 发送。
- Bark：填写设备 Key，服务器留空时使用 `https://api.day.app`，可配置自建 Bark 服务器地址。
- 邮件：通过 SMTP 发送，需要 SMTP 服务器、端口（465 为 SSL，其他端口自动 STARTTLS）、用户名、密码、发件人和收件人；邮件发送使用 `nodemailer`。

通知凭据（Bot Token、Bark Key、SMTP 密码）与 Sub2API 管理凭据一样使用 `SUBMONITOR_MASTER_KEY` 加密保存，浏览器和公开接口只收到"已保存/未保存"状态。单个渠道发送失败不影响其他渠道和轮询流程，失败记录在审计日志（`notify.sent`）。

## 可选周额度均分

后台「周额度均分」提供四个默认关闭的独立开关：专用分组额度均分、额度预留、定时重算并同步、首页显示预估总额度。首页显示可以单独启用，不会修改订阅限额。定时同步关闭时可以手动重算；监控关闭时不执行定时任务；预览模式下始终只计算、不写入。

第一版只支持一个 OpenAI OAuth 账号对应一个专用订阅分组：分组只绑定此源账号，源账号也只能绑定此分组。同一 Sub2API 分组只允许一个均分任务管理。均分分组 ID 独立于「订阅级联」中的重置分组设置。

使用 `GET /api/v1/admin/accounts/:id/usage` 的周窗口费用和使用率估算总额度：`账号总额度 = cost × 100 / utilization`。订阅限额使用用户计费口径，所以可分配预算按 `user_cost × 100 / utilization × (1 - 预留比例)` 计算。使用率低于 5%、费用缺失、无有效订阅或预算不足时，保持现有周限额；不会把 0 写入为不限额，也不会用上一个周期的费用推高新周期限额。此功能依据估算分配预算，不是上游实际额度或原子消费封顶。

每次重算统计未过期且有使用资格的有效订阅，按用户去重校验。所有用户获得同一个周总上限，已用额度不清零；人数变动或有人超出新份额时，先扣除账号窗口已消耗预算（包含已退出用户的消耗），使剩余可用份额总和不超过估算剩余预算。同步只调用 `PUT /api/v1/admin/groups/:id` 更新 `weekly_limit_usd`，保留日/月限额和其他分组设置。

### 分配方式

默认 **平均分配**（`quotaSharingMode: "equal"`），已有监控无需迁移，行为不变。可选 **按比例分配**（`"proportional"`）：在「用户权重」中填写 `用户ID:权重`（逗号分隔，权重 0.01～100，未列出的用户权重为 1），每人周上限 = 权重 × k，k 同样按"已用额度不清零、剩余份额总和不超过剩余预算"求出；权重全为 1 时结果与平均分配一致。

Sub2API 目前只提供分组级 `weekly_limit_usd`（对分组内每个订阅生效），SubMonitor 的客户端没有订阅级限额写接口，写一个统一值无法表达不同比例。因此按比例分配 **只计算预览**：后台展示每位用户的建议上限，公开页只显示上下限区间（不含用户 ID 和权重），状态为「预览」并提示「按比例分配需要订阅级限额接口，当前仅计算预览」；无论自动、手动还是关闭预览模式，都不会写入分组限额。

### 重算与轮询

重算间隔可设为 60～86400 秒（默认 300 秒）。启用定时重算后，额度均分按自己的间隔单独重算，不会让 Codex 额度轮询比「轮询间隔」更频繁；Codex 轮询时也会顺带按重算间隔检查一次。自动同步在建议周上限与当前值不同时立即写入（含不足 2% 的上调），数字不变则不重复写入。可在后台查看建议额度、已同步额度、最后更新时间及错误原因；公开首页仅在显示开关开启时展示汇总信息。关闭均分后停止后续同步，并保留最后写入的周上限；如需恢复固定额度，可在 Sub2API 中手动设置。

估算说明：`utilization` 若为取整值，使用率刚过 5% 时估算误差较大（例如 5% 实为 5.4%，总额度偏差约 8%），随使用率上升收敛；预留比例可吸收这部分误差。估算误差导致的上下波动会按建议值立即同步；建议值与当前上限相同时不重复写入。周期重置后使用率低于 5% 时保持上一次写入的统一上限，不读取上一周期的费用；由于统一上限满足 `人数 × 上限 ≤ 上周期可分配预算`，在订阅人数不增加时新周期不会因此超出预算。订阅用户的周用量窗口与账号周窗口需要对齐（建议同时在「订阅级联」中联动重置此分组的周用量），否则估算的已用额度与用户实际窗口可能不一致。

管理员手动重算入口为 `POST /api/monitors/:id/quota-sharing`，受登录和同源检查保护，且与轮询共用运行锁。手动重算不会触发额度重置或源账号恢复动作。

## 数据和备份

默认数据库路径：

```text
data/submonitor.sqlite
```

Docker Compose 使用 `submonitor-data` 命名卷保存数据库。可以在停止服务后导出数据：

```bash
docker compose stop
docker compose cp submonitor:/app/data ./submonitor-backup
docker compose start
```

`SUBMONITOR_MASTER_KEY` 必须随备份保留且不能改变，否则数据库中的 Sub2API 管理凭据无法解密。

如果启动后提示凭据无法解密，说明当前主密钥与保存凭据时使用的值不同。优先恢复原主密钥；原密钥已经丢失时，在后台为受影响的监控任务重新输入 Sub2API API Key 或 JWT 并保存，新凭据会使用当前主密钥重新加密。

## 测试

```bash
pnpm test
pnpm run check
```

测试覆盖低使用量和零使用量自然重置、完整动作链去重、dry-run 事件归档、多任务隔离、公开接口脱敏和连接错误诊断。

## 安全边界

- 浏览器不会收到 Sub2API 管理凭据明文或密文。
- 公开接口不会返回 Sub2API 地址、目标账号 ID、订阅分组 ID 或动作错误详情。
- SubMonitor 不提供 OpenAI 上游额度手动重置功能。
- “立即检查”会读取实时额度；如果恰好完成自然重置确认，正常模式下会执行配置的 Sub2API 自动动作。
- SQLite 部署只应运行一个 SubMonitor 实例。
- HTTP 成功后、动作状态落库前进程被强制终止时，该动作仍有极小概率重复执行，因为 Sub2API 写接口没有幂等键。

详见 [SECURITY.md](SECURITY.md)。
