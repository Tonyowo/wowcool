# 哇酷备用机恢复手册

适用于 rc2 目录结构和 PostgreSQL 16。以下配置以 Linux 主机和可选的 macOS 接收机为例。每日副本含生产机密，只能在可信的加密磁盘和隔离网络内操作。禁止上传到 Git、网盘或公开对象桶。

以下路径均相对于运行用户，任务名称与执行时间按部署环境调整。仓库只提供脚本和测试。主机地址、调度文件、告警收件人、密钥、凭据、实际恢复记录和备份本体应在仓库外保存。不要将运维目录整体复制到代码库。

## 运行与停止

- 服务器保留现有每日任务、升级前备份与轮换。每日低峰期生成快照，使用读事务的 PostgreSQL 自定义格式、Redis 整实例 RDB、运行配置、版本号。服务器磁盘上的这些文件依赖 Unix 权限隔离。
- 接收机示例 LaunchAgent 为 `moe.wowcool.offsite`，登录、服务器每日任务结束后及定期检查。备份日以 UTC 20:00 为界，每日只取一个新恢复点。Mac 关机、未登录或 SSH 不可用会延迟拉取，服务器端另有归档和邮件告警。检查 `launchctl print gui/$(id -u)/moe.wowcool.offsite` 的退出码、下述脚本目录的 offsite.log 和 offsite.err、最近一个 ready.json 的目录时间。超过 30 小时没有新快照会报错。
- 任务从 `~/Library/Application Support/WowCool/recovery` 执行 offsite.py。同目录的 recovery_export.py 由已知主机 SSH 在服务器内存中运行，不依赖专门的导出服务。更新两文件前先停任务，测试后一起替换。不把本机的 SSH 地址、恢复密钥、LaunchAgent 提交到仓库。
- 运行前需服务器具备 Python 3、PyYAML、boto3、PostgreSQL 客户端、Git 和 SQLite，Mac 需 Python 3.9+、OpenSSL 3、已确认主机指纹和非交互 SSH。手动执行 `python3 -B offsite.py --host <部署用户@主机>`。脚本依赖现有部署目录和 RSS 采集器；变更目录或接入本地文件存储前应更新导出范围。
- 停止任务使用 `launchctl bootout gui/$(id -u)/moe.wowcool.offsite`，移出并保留该用户 LaunchAgents 下的同名 plist，避免登录时重启。恢复原位后用 `launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/moe.wowcool.offsite.plist"`。不需要重启网站。仅暂停异地轮换可在 daily-v1 放 PAUSE 文件。某一恢复点下的 .keep 会同时固定其依赖。
- 异地每次复制完整核心快照，并补入相同版本的 Git 源码、当前定时任务、源站防火墙规则、RSS 采集代码和 SQLite 在线快照。Redis、数据库、RSS、R2 的采样时刻不同。媒体每七个恢复点做一次全量，其他时间按对象键、ETag、大小和最后修改时间增量拉取。保留至少两代全量及最近七个恢复点所需的链。只轮换经过检查的时间戳目录。损坏的链先隔离，保留原件，不要手工删除基线。数据库快照引用的对象已删除时，任务拒绝发布缺件副本，应按当时的隐私要求审查并重取新快照，不能擅自复活已删除内容。
- 备份在 `~/WowCool-Backups/daily-v1`，接收端从同级的 keys 目录读取 recipient.crt 和 recovery.key。已有密钥可以在私有备份目录中通过本机目录别名复用，禁止在仓库中创建指向密钥的链接。私钥另存离线加密介质，并测试解密。当前副本无法防范 Mac 丢失且生产服务器同时失效。不要把私钥放到生产机。以下物理归档独立于每日快照，不能保证零丢失。

## 从零恢复

1. 先隔离旧节点并停止流量，在新机禁止公网出站、邮件、消息队列消费者、联邦、RSS 发布、计划任务及外部 Webhook。演练只使用独立测试账号和替换后的测试密钥。切勿直接启动归档中的生产配置。预留解密、数据库索引、对象和临时文件所需容量。
2. 在加密磁盘上选择不存在的私有目录。以下操作通过整个依赖链的校验后才交付文件。时间戳使用 UTC。目录下含敏感数据，演练完毕清除。

```sh
umask 077
cd "$HOME/Library/Application Support/WowCool/recovery"
python3 -B offsite.py --verify "$STAMP" --restore "$EMPTY_DEST"
cd "$EMPTY_DEST"
shasum -a 256 -c SHA256SUMS
pg_restore -l db.dump
redis-check-rdb redis.rdb
sqlite3 -readonly rss/inbox.sqlite3 'pragma integrity_check;'
tar -tzf runtime.tar.gz >/dev/null
tar -tzf source.tar.gz >/dev/null
```

3. 在独立网络内启动空 PostgreSQL。优先用原主版本或已演练的兼容版本。建新的无超级权限服务角色与独立数据库，并以目标库所有者执行 `pg_restore --exit-on-error --no-owner --no-privileges -d "$NEW_DB" db.dump`。核对 COPY 数据行数、约束、索引、迁移版本、附件保护触发器、用户和帖子总量。不要在生产实例运行恢复命令。
4. 将 RDB 放入全新 Redis 数据目录，首次启动关闭 AOF，避免旧 AOF 优先载入。单独核对 DB 0 与 DB 1、过期键及应用实际前缀。不要向其他实例导入整份 RDB。仅对未开放的隔离副本，在所有写入进程停止时移除应用前缀下的 `maintenance:reaction-counts:2026-10-v1` 完成标志，启动同版本已有校准程序，核对本地帖子明细和缓冲区。不要在生产运行该步骤。正式接管前恢复持久化配置，审查快照后已注销会话、权限撤销、删除记录和旧队列，避免重复发信和重新公开内容。
5. objects.json 按内部编号列出原键、ETag、字节数、修改时间、SHA-256、响应元数据及来源批次。objects 下按编号存文件。按原键写入新私有桶前复核删除与隐私清单，禁止将原键直接拼成本地路径。以库中记录核对原件、缩略图和公开规格图。核对 CDN 校验 Worker、禁用公共开发域名、重新清理旧缓存，抽检公开文件 206、受限文件匿名拒绝和授权访问。不要直接覆盖现网对象。另见 [附件访问说明](../../docs/wowcool/ATTACHMENT-PRIVACY.md)。
6. 检查 old-code 与 source.tar.gz，按锁文件重建依赖、前端和后端。恢复配置前检查域名、数据库、权限、Redis 前缀和防火墙，保留公测及有限联邦配置。先使用仅 Web 模式和本地套接字验收首页、登录态、读写、私聊、媒体、管理权限和重启持久化，再逐项放行队列。DNS、Cloudflare 账号、证书、第三方服务凭据、操作系统及安装缓存需独立准备。上线需要单独的切换授权。切换时只允许一个写入节点，旧机保留隔离回滚，切回前先核对增量数据。

## 日常巡检与告警

服务器端 recovery_watch.py 由部署用户的 crontab 每五分钟运行，和原每小时容量检查并行。状态文件在 ~/wowcool-prep/rc2/recovery/health.json，保留 288 个样本及 96 次告警变化。检查本机 API、服务、可用内存、磁盘与 inode、连接数、重启增量、Redis 持久化、每日快照、旧容量任务心跳。它不清理数据，也不重启任何服务。手动检查可加 --dry。检查日志用 journalctl -t wowcool-recovery。

备份机在同一个 recovery 目录下运行 recovery_watch.py --host 部署用户@主机，LaunchAgent 为 moe.wowcool.health。公网 ping 与 SSH 分开执行。主机探测连续两次失败、心跳超过 15 分钟或异地快照超过 34 小时会触发告警。状态见 outside.json，最近事件见 last-event.json。重复告警最多每六小时一次，变化和恢复单独记录。可选的 terminal-notifier 需要 macOS 通知权限。即使横幅投递失败，日志与事件文件仍保留。Mac 未登录、断网或休眠时不能作为全天候监控。真正的独立故障域还需一台常在线、使用独立凭据及存储的接收机。不要将密钥或数据库副本放进附件桶。

回滚时对比服务器巡检部署前后的定时任务清单，仅删除 recovery_watch.py 对应行，避免覆盖后续任务。Mac 停止 moe.wowcool.health 的方法同 offsite。使用本机备份还原 offsite.py 前先停相应任务，保留 daily-v1 和恢复私钥。

## 服务器本地连续归档

使用 PostgreSQL 16 的 [pg_receivewal](https://www.postgresql.org/docs/16/app-pgreceivewal.html) 接收整个集群的物理日志。单时间线、默认表空间、16 MiB 段。仅回环连接，专用复制用户 wowcool_archive，最多三个连接。复制账号能读取整个集群，不向应用账号授权。服务器工作目录为 `~/wowcool-prep/rc2/recovery`，目录权限 0700，凭据和状态 0600。只部署收件公钥，恢复私钥独立保存。没有新增云存储，也不将备份写入附件桶。

- 每分钟尝试启动带锁的 wal_source.py follow。wal.enabled 控制接收，wal.json 记录状态。接收端立即刷盘，主库不等待。保持 archive_mode、同步复制配置不变，不占用永久槽。segments 下当前段和最近一个完整段为未加密工作文件。每两秒检查一次，低于 7500 MiB 可用空间或达到 40 段时停止。长时间中断会有缺段风险。
- vault.enabled 启用 recovery_vault.py。每五分钟压缩加密完整段并核对摘要，保留一个重连锚点。vault/status.json 记录基线、段名、校验和、镜像回执和错误。每日检查摘要。vault 预算 2300 MiB，缓冲另计约 640 MiB，均为程序阈值。每三天尝试一次新基线，预检剩余空间超过 8524 MiB、五分钟负载低于 1.5，限速 8 MiB/s。开始备份后失败至少间隔六小时再试。新基线写入后核验摘要和连续性，保留最近两代及所需 WAL。禁止手动清理 pg_wal。vault/PAUSE 暂停基线更新和轮换，监视剩余空间。
- 保留原有每日任务。Mac 的 moe.wowcool.mirror 登录后及每 30 分钟尝试用已固定主机指纹的 SSH 拉取密文，核验新文件，取最新尾段并在本机加密。检查 ~/WowCool-Backups/wal-v1/mirror/manifest.json 和 launchctl 退出码。暂停本机清理可在 mirror 下放 PAUSE。不要并行启用旧版 moe.wowcool.wal 或远端 ack 清理。服务器不等待 Mac 回执，整盘丢失时只能使用最后成功外存的副本。
- recovery_alert.py 每五分钟检查主机、归档、容量及镜像状态，镜像超过 36 小时未更新时提醒。收件人仅从私有 alert.to 读取。站务邮件仅含时间、状态、类别，最短间隔 15 分钟，持续故障六小时重复，投递失败退避重试。为数据库故障保留仅属主可读的 SMTP 配置缓存，位于 /dev/shm/wowcool-alert-用户编号/smtp.json，故障时最多使用 24 小时，重启消失。查看 alert.json 和 journalctl -t wowcool-watchdog。整机停机时站内脚本无法发信，需另配独立的公网可用性检查。

## 隔离还原物理副本

1. 先执行上文的隔离步骤。使用相同架构、PostgreSQL 16、相容的扩展和排序库，已验证的组合为 Ubuntu 24.04 amd64、glibc 2.39。准备独立的数据库配置与只允许本地套接字的认证文件。不要把生产实例的外部配置直接用于演练。
2. 复制一致的状态和文件到加密盘内的空目录。服务器取 vault/status.json，Mac 取 manifest.json 的 source 和 tail。核对所选 base、各段密文 SHA-256 和 tail 文件名中的摘要。使用 OpenSSL 3，以下变量指向隔离目录里的文件，不要将解密输出直接通过管道送入解压工具。

```sh
umask 077
openssl cms -decrypt -binary -inform DER -recip "$CERT" -inkey "$KEY" -in "$BASE" -out "$TMP/base.tar.gz" &&
  tar -xzf "$TMP/base.tar.gz" -C "$EMPTY_PGDATA" &&
  pg_verifybackup "$EMPTY_PGDATA"
```

3. 用同样方式解密每个 WAL 文件，解压 gzip，核对 raw 摘要和 16 MiB 大小。尾段批次是 gzip tar，核对 checks.json。只在独立归档目录按原段号连续放置。核对系统标识、时间线和 backup_manifest 的 WAL-Ranges。缺段不能跳过。出现断档时隔离旧链，重新建立基线。最新 partial 只能复制到隔离目录用于抢救，确认有效回放终点，不覆盖完整段。
4. 在隔离实例配置 restore_command 从该目录取段，指定目标和 recovery.signal，检查启动日志、pg_last_wal_replay_lsn()、索引和关键表记录。未到目标时禁止切流。恢复后还需按上文另行核对 Redis、附件、配置、代码和权限时序。定期做完整恢复，自动摘要检查不能证明实际可启动。
5. 回滚时保留副本及密钥。先按 offsite 的方法停止 moe.wowcool.mirror。对比当前 crontab 和本次安装前后的私有任务清单，只撤销本轮 follow、vault 和 alert 三项，保留其他任务。移出 vault.enabled 和 wal.enabled，等接收器及备份任务退出。从安装前的私有备份恢复旧脚本，清除专用 SMTP 临时缓存，核对原巡检及每日任务。确认复制连接退出后由管理员停用专用复制账号。无需重启数据库或社区。
