<p align="center">
  <img src="./packages/frontend/public/wowcool.png" width="88" height="88" alt="哇酷 WowCool">
</p>

<h1 align="center">哇酷 WowCool</h1>

<p align="center">
  分享热爱，遇见同好。<br>
  <a href="https://wowcool.moe/">进入哇酷</a> ·
  <a href="./docs/wowcool/PROJECT.md">项目地图</a> ·
  <a href="./packages/frontend/">前端</a> ·
  <a href="./packages/backend/">后端</a> ·
  <a href="./LICENSE">开源许可</a>
</p>

哇酷是一个以二次元文化为核心的中文兴趣社区，基于 [Misskey](https://github.com/misskey-dev/misskey) 深度定制。在这里，你可以和同好聊新番、电影和游戏，分享自己的创作，也可以从一部喜欢的作品出发，找到相关讨论、字幕和兴趣群。

<p align="center">
  <a href="./docs/wowcool/screenshots/work.png"><img src="./docs/wowcool/screenshots/work.png" width="72%" alt="桌面端深色模式下的酷评作品页，展示分集讨论和字幕版本"></a>
  <a href="./docs/wowcool/screenshots/compose.png"><img src="./docs/wowcool/screenshots/compose.png" width="22%" alt="手机端浅色模式下的发帖编辑器，帖子已关联作品和话题"></a>
</p>
<p align="center"><sub>桌面端的酷评作品页与移动端的发帖编辑器 · 截图使用演示账号和测试数据</sub></p>

## 从喜欢的作品开始

- **发现同好**　浏览广场和个性化推荐，订阅话题，关注创作者，加入兴趣群。
- **记录与评价**　在「酷评」管理想看、在看和看过的作品，记录游戏进度，写下评价，参与分集讨论。
- **分享创作**　发布插画、摄影、Cosplay 或图文长帖，把帖子关联到具体作品与话题。
- **交流字幕**　按作品和集数查找字幕。有发布权限的个人创作者和字幕组可以管理字幕文件或带字幕视频的外部链接。

## 本地开发

默认分支 `main` 包含哇酷的定制代码。准备 [Node.js 26.13.1](./.node-version)、[pnpm 12.24.0](./package.json)、PostgreSQL、Redis 和 FFmpeg。部分搜索功能需要 Meilisearch。也可以参考 [Misskey 开发环境说明](./docs/contributing/development.md)。

```sh
git clone https://github.com/Tonyowo/wowcool.git
cd wowcool
pnpm install --frozen-lockfile
cp -n .config/example.yml .config/default.yml
```

编辑 `.config/default.yml`，将 `url` 设为 `http://localhost:3000`，填写独立的开发数据库和 Redis 连接信息。确认连接到开发环境后，再执行迁移。

```sh
pnpm build
pnpm migrate
pnpm dev
```

启动后打开 [本地站点](http://localhost:3000)。部署自己的社区时，请在「控制面板 → 站点信息 → 关于 → 源码与法律声明」填写自己实际运行版本的公开源码地址。

## 对照 Misskey 上游

哇酷在 `main` 上维护。想查看 Misskey 的新改动，只需在本地添加上游远端。已配置 `upstream` 的工作区可以跳过第一行。

```sh
git remote add upstream https://github.com/misskey-dev/misskey.git
git fetch --no-tags upstream master:refs/remotes/upstream/master
git log --oneline main..upstream/master
git diff --stat main...upstream/master
```

这组命令只获取和比较上游代码，工作区保持不变。挑选改动时，建议从 `main` 建立临时分支，核对[哇酷定制行为](./AGENTS.md)并完成回归检查后再合入。

## 致谢与许可

感谢 [Misskey](https://github.com/misskey-dev/misskey) 的作者 syuilo、所有上游贡献者，以及参与哇酷开发、翻译和测试的朋友。

除另有声明外，本项目采用 [GNU AGPL v3](./LICENSE)。版权归属和第三方许可见 [COPYING](./COPYING)。[misskey-js](./packages/misskey-js/) 采用 [MIT 许可](./packages/misskey-js/LICENSE)，其他子包和资源遵循各自的许可声明。
