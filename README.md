# Phigros Data Studio

本版本需要宿主 2.1.0（versionCode 24）及以上；新增 UI 与多实例主页配置基于该宿主契约。

`Phigros Data Studio` 是 Android Tool Suite 的普通 format v3 插件。使用声明式 WebView UI 和受限 JavaScript Worker，不包含 `plugin.apk`，网络、文件保存、后台任务与宿主存储全部经过 Capability Router。

## 功能

- SessionToken 获取
  - TapTap 国服/国际服扫码登录。
  - 同屏显示二维码、剩余时间和浏览器打开入口。
  - 登录成功后自动换取 Phigros SessionToken。
- SessionToken 本地管理
  - 支持多个令牌、备注、国服/国际服标记、切换和删除。
  - 使用 Android Keystore 的 AES-GCM 密钥加密；界面不回显明文。
- 云存档查分
  - 直接读取 Phigros LeanCloud 最新云存档。
  - 本地解压并解析 `gameRecord`、`gameProgress`、`user` 与存档 `summary`。
  - 每个令牌最近一次成功同步的完整存档和推分结果会保存在应用私有目录；重新打开或切换账号时先立即恢复历史与存档，只有主动同步才会联网更新。
  - 展示玩家信息、Data、课题模式、按难度统计的 Clear/FC/Phi。
- Bn / B30
  - 全部成绩直接展示全部有效成绩，支持曲名/ID 搜索与 EZ/HD/IN/AT 筛选。
  - 按存档版本选择计分规则：3.11.0 起使用 `P3 + B27`，更早的受支持版本使用 `P1 + B19`。
  - 全部成绩按曲名/排名/难度定数、当前分数/评级/ACC/RKS、推分目标分层；B30 使用独立榜单排布，突出排名与单曲 RKS，分数和 ACC 位于下一行。全部成绩保留低 ACC 的零 RKS 记录。
  - “推分 ACC”区分实际增长与显示增长目标，B30 只保留显示增长目标；全部成绩的当前数值与推分目标共用三列，标签紧邻数值。点按成绩直接查看谱面变化，评级表达完成状态，不重复展开说明。
  - 谱面变化与图片预览的标题和操作固定，内容独立滚动；变化记录用时间和留白区分。
  - 推分 ACC 通过完整重算当前榜单后二分求解，不只比较第 27 名边界。实际增长用于提高综合 RKS 的精确值，已在榜中的成绩以当前 ACC 为门槛，继续提高才能增加 RKS；未在榜中按完整榜单寻找严格增益，同 RKS 换位不算增长。显示增长用于提高游戏两位 RKS 显示值，完整重算与 AP 满分位规则保持一致。
- 图片生成
  - 生成双列 B30 长图，包含 P3/B27、曲绘、成绩、ACC、推分 ACC 与单曲 RKS。
  - 生成个人信息效果图，包含 RKS、课题模式、Data、难度统计和 Top Records。
  - 图片署名自动使用当前插件版本，不使用参考项目的作者署名。
  - 曲绘按曲目 ID 解析，优先加载小尺寸资源。缺少网络请求权限时明确提示插件设置中的授权位置，允许后重新生成；图源失败可重试。
  - 生成后在独立大图弹窗中预览；点击“保存图片”后通过系统文件保存器选择位置，取消保存不会影响成绩数据。
- 时间线
  - RKS／成绩时间线切换；按账号隔离，直接浏览全部历史，支持分页和按需展开。
  - RKS 时间线显示贡献变化的节点，包括上升、下降和非零贡献抵消的净零节点。
  - 固定先计算定数／曲库影响，再计算规则变化，最后计算成绩变化；分别解释满分位、Best 的换榜与留榜贡献。
  - 成绩时间线只显示新增成绩和实际改变的分数／ACC／已知 FC。换榜在同组按新旧 RKS 降序配对，只展示净贡献。时间按设备本地时区显示。
- 版本定数表
  - 内置 phi-plugin 历史快照，按整数 `gameVersion` 精确匹配。同名不同编号的版本独立保存。
  - 默认存档版本，从版本变更列表进入相邻版差异；相同名称且定数相同的版本在浏览选项中合并，存档编号保持精确匹配。可浏览按调整数量排序的版本变更列表，手动比较按基准 → 目标排列。可筛选上调、下调、新增与移除。
  - 更新时读取固定上游提交的数据；失败保留本地缓存。所引用的定数快照随历史保存，可离线重算。
- 校验与重算
  - 总览以存档 RKS 为主，本地计算绝对误差超过 `0.0001` 时警告；缺表／缺谱面时保存成绩并暂停计算。
  - 更新定数后重新核对历史，也可手动重新核对全部历史。重算不更改成绩、官方 RKS 或时间戳，不添加推分节点。
  - 重算覆盖当前结果，不保存来源或修订副本，仅实际问题持续提示。未解释差值不自动归罪于定数。

全部成绩与定数表每页显示 40 项，搜索和难度筛选作用于完整数据；推分 ACC 在显示相应成绩时计算并缓存。

## 使用

1. 点击顶部账号入口，在账号面板添加档案并选择国服或国际服。
2. 使用 TapTap 扫码，或手动输入 25 位 SessionToken 并保存。
3. 返回“总览”点击“同步云存档”。
4. 在“成绩”页切换“全部成绩”与“B30”，或打开“时间线”“定数表”。
5. 在“总览”或“B30”页生成图片，确认预览后点击“保存图片”，选择文件保存位置。

历史从首次同步开始积累，仅描述两次存档之间的变化。保存可回放的成绩差异、最终版本和实际读到的官方 RKS；缺失版本结合曲库、已知边界及 RKS 候选补全，多候选采用最旧版本，已有版本优先。未知官方 RKS 和 FC 保持未知。历史不静默裁剪，达到当前 64 MiB 归档读取上限时停止写入并提示备份。

## 计算规则

单曲 RKS：

```text
ACC < 70%  => 0
ACC >= 70% => 定数 × ((ACC - 55) / 45)²
```

整体 RKS：

```text
3.11.0 起：(最高 3 个满分谱面 RKS + 最高 27 个谱面 RKS) / 30
更早受支持版本：(最高 1 个满分谱面 RKS + 最高 19 个谱面 RKS) / 20
```

推分 ACC 的目标是达到下一个可显示的 0.01 RKS 舍入阈值。插件会将目标谱面 ACC 在“当前值到 100%”之间二分搜索，并在每一步重新计算整个 P3+B27；100% 仍无法达到阈值时显示“无法推分”。

## 旧历史转换

`tools/migrate-history.py` 是本地单账号转换工具。输入源备份、显式版本边界 JSON 和可选的历史备份锚点，输出仅包含 `profiles`、`analysis-data` 的新 `.atsbackup` 及 `.report.json`。原文件保持不变，不读取凭据 Dataset。

```powershell
python tools/migrate-history.py <源备份> --boundaries <版本边界.json> --anchor <历史备份> --output <新备份.atsbackup>
```

边界数组元素为 `{"at":"UTC ISO 时间","code":154}`，仅指定已确认节点；其他缺失版本通过曲库和 RKS 推断。工具校验旧值衔接、末态成绩、官方锚点、标准 ZIP 和 Dataset 完整性。重复转换使用新输出路径；旧历史 FC 保留未知，只有实际存档中的官方 RKS 才写入官方字段。

安装支持新分析结构的插件后，使用宿主数据恢复入口，或 Debug `restore-datasets` 明确选择 `phigros_advisor/profiles` 与 `phigros_advisor/analysis-data`。若转换后又进行了同步，应从新备份重新转换再恢复。

`tools/import-catalogs.py --ref <上游完整提交 SHA>` 用于维护内置定数，保留来源修订及资源许可；运行时更新优先使用 GitHub 公共接口，API 不可用时读取公开版本目录；两条路径均锁定同一上游提交，无需提交玩家数据。

## 隐私和安全

- SessionToken 只发送给 TapTap/Phigros 使用的官方账户与 LeanCloud 接口，不会提交到参考查分站。
- SessionToken 使用宿主 SecretStore 的 Android Keystore AES-GCM 加密，并同步保留可备份的敏感 Dataset。
- 成绩快照、推分时间线和曲库缓存保存在宿主按插件隔离、原子切换的 Dataset generation。
- 图片曲绘按需从公开曲绘仓库读取并缓存；生成图片不包含 SessionToken。
- 删除令牌不会自动删除该令牌对应的历史文件，以避免误删；卸载宿主应用会清除私有数据。

SessionToken 等同于账号凭据。不要截图、上传或发送给不受信任的人；如果令牌曾公开，应尽快在游戏/TapTap 侧使其失效并重新获取。

## 数据与设计参考

- [Catrong/phi-plugin](https://github.com/Catrong/phi-plugin)：TapTap/LeanCloud 流程、云存档格式、P3+B27 口径、信息图布局语言。
- [Catrong 的其他公开仓库](https://github.com/Catrong?tab=repositories)：曲绘资源、Koishi 端结构、静态模板与其他游戏插件的模块组织。
- [PhiHub](https://www.phib19.top/phigros/history)：历史总览与推分时间线信息层级。
- [Phigros Query](https://lilith.xtower.site)：RKS 明细字段与 Bn/图片工作流。
- [Kongyou 定数表](https://kyou.net.cn/songs)：按难度、定数段与标签/搜索组织曲库的交互方式。

本插件没有复制参考站点的品牌、账号系统或生成者署名。曲绘版权归原作者所有，仅用于个人成绩图生成与本地展示。

## 主要模块

```text
src/manifest.template.json  format v3、Capability、Dataset、主页组件和任务清单
src/web/app.js              多页 UI、迁移数据、同步、筛选、历史和 PNG 导出
src/web/login.js            TapTap 设备登录、MAC/HMAC 与 LeanCloud 换取令牌
src/web/save-parser.js      ZIP/AES 与 Phigros 二进制存档解析
src/web/rks.js              P3+B27、Bn 与推分 ACC
src/web/zip.js              有界 ZIP 校验、读取与 Dataset 输出
src/workers/phigros.js      固定档案摘要、推分计算与手动云存档任务
src/test-js/                迁移、RKS、ZIP、存档、登录与 Worker 合同测试
```

## 构建与测试

本仓库是无需 Android SDK 和插件 SDK 的纯打包工程。Node.js 运行 Web 合同测试并锁定二维码依赖，Gradle 生成确定性 format v3 包：

```powershell
gradle testDebugUnitTest
gradle clean collectArtifacts
```

插件包输出：

```text
artifacts/phigros-advisor.atsplugin
```

## 发布通道

- 日常 CI 只测试、构建并上传产物。Debug 通过本地构建和 ADB 导入进行调试，不发布远程版本或调试索引。
- 推送 `v<versionName>` 标签后，工作流测试、构建并发布正式 Release。
- 正式发布生成带通道信息的元数据和校验和，并通过 GitHub App 短时令牌发送事件通知插件索引更新。
- `data-compatibility.json` 声明当前构建可能写入的数据格式及可读取范围；修改令牌、缓存或历史文件格式时必须同步递增并评估兼容范围，宿主据此决定是否允许历史版本降级。

插件声明最低 Android 8.0（API 26），因为主页组件和后台同步依赖 JavaScriptSandbox；宿主本身仍支持 API 24。二维码使用锁定的 `qrcode-generator 2.0.4`，MIT 许可证随包分发。

## 已知限制

- TapTap、LeanCloud 或云存档格式发生变化时，需要同步更新客户端与解析器。
- 首次使用必须联网下载曲库；之后可以使用本地缓存。
- 曲绘下载失败时，图片会使用难度色占位卡，不影响成绩计算。
- 插件不提供排行榜、云端账号或第三方 API 绑定，所有账号和历史管理均为本地实现。
