# 涨学分 · 高考志愿推荐与报告系统

输入省份、科类、成绩、位次和选科，查看冲稳保候选，比较专业组，再生成、复核并保存志愿表。项目使用 Vue 3、NestJS、Prisma 和 MySQL。**用本地演示账号即可查看推荐，无需短信、付款或模型密钥。**

[下载中文实录 MP4（4 分 41 秒）](https://github.com/xueyuxin8888/gaokao-volunteer/releases/download/v1.0.0/gaokao-volunteer-demo.mp4) · [中文字幕](https://github.com/xueyuxin8888/gaokao-volunteer/releases/download/v1.0.0/gaokao-volunteer-demo.zh.srt) · [发行说明](https://github.com/xueyuxin8888/gaokao-volunteer/releases/tag/v1.0.0)

| 考生档案 | 冲稳保推荐 | 报告与核对事项 |
|---|---|---|
| ![首页与档案](docs/home.png) | ![智能推荐](docs/recommend.png) | ![报告](docs/report.png) |

> 这是志愿填报的辅助工具。系统不会向考试院提交志愿。历史参考位次和算法估算值不代表当年录取结果。请对照当年省级考试机构发布的招生计划、学校章程和体检要求逐项核实。

## 先看一个真实数据样例

[江苏数据样本](backend/demo/jiangsu.json)来自项目已有招生库，按江苏普通类物理本科常规批次、历史位次区间及专业组资料完整度筛选。保留了 **106 所院校、301 个专业、148 个专业组、1,210 条招生计划和 91 个分数档**。样本不覆盖所有江苏院校或其他省份。招生字段未经逐校外部复核。

- 计划年度为 2026 年。位次和成绩参考 2025 年，随附一分一段样本覆盖 550 至 640 分。请勿把参考分数称作 2026 年录取线。
- 录屏中的测试考生为江苏物理类，选科物理、化学、生物，总分 600，位次 34,888。账号及成绩组合用于演示，无真实学生资料。
- 该次运行得到 1,071 条候选，其中冲 93、稳 82、保 896。报告页带入 500 项，合并筛选后分析 85 个候选。主规划及风险复核后保留 26 条志愿，距 40 条还缺 14 条。不要为了凑满数量跳过硬性限制。
- 录制中发生过中断。测试库保留了志愿表检查点，初次长报告在第 12 项处截断。视频中的简版逐校分析由真实模型依据同一份 26 条志愿重新生成，通过保存接口关联并在历史页打开。视频剪去了等待时间，使用中文合成旁白。不同模型、版本与偏好会改变结果。

## 本地复现

推荐 Node.js 22、npm 和 MySQL 8.4。下列流程用两个终端。整个过程仅使用本机专用空库，勿连接生产库。

### 1. 拉取源码并创建空库

```bash
git clone https://github.com/xueyuxin8888/gaokao-volunteer.git
cd gaokao-volunteer
cd backend
npm ci --ignore-scripts
npx prisma generate
```

在本机 MySQL 管理终端执行下面的 SQL。将占位内容替换成自己生成的随机密码。示例使用 127.0.0.1 和 3306 端口。

```sql
CREATE DATABASE gaokao_demo_js CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'gaokao_local'@'127.0.0.1' IDENTIFIED BY '<本机随机密码>';
GRANT ALL PRIVILEGES ON gaokao_demo_js.* TO 'gaokao_local'@'127.0.0.1';
```

初始化脚本只接受本机、指定库名和空库。它使用 [schema.sql](backend/demo/schema.sql) 创建 44 张表，加载样本和霍兰德题目，创建预置演示权益的普通用户。Prisma 迁移目录是历史增量记录，**不要在该空库额外运行 migrate、db push 或生产导入脚本**。

### 2. 初始化并启动后端

在 backend 目录下，首次运行前不要复制配置模板。按所用终端选择下面一种写法。连接串中的密码如有特殊字符，请先进行 URL 编码。不要向他人发送带密码的命令或终端截图。

**Windows PowerShell**

```powershell
$env:DEMO_DATABASE_URL='mysql://gaokao_local:<编码后的密码>@127.0.0.1:3306/gaokao_demo_js'
npm run demo:init
Remove-Item Env:DEMO_DATABASE_URL
```

**macOS 或 Linux**

```bash
DEMO_DATABASE_URL='mysql://gaokao_local:<编码后的密码>@127.0.0.1:3306/gaokao_demo_js' npm run demo:init
```

初始化会在本机生成受 Git 忽略的 `backend/.env`，其中包含随机签名密钥及演示密码。已有文件会被保留。初始化后执行以下命令。

```bash
npm run build
npm run start:prod
```

开发时可用 `npm run start:dev`。首次以外的启动不需要重新导入样本。若初始化失败，先检查本地连接、权限与表状态，确认新空库后再重试。脚本不会自动清空已有表。

### 3. 启动前端

在第二个终端从仓库根目录执行以下命令。

```bash
cd frontend
npm ci --ignore-scripts
npm run dev
```

访问 [本地页面](http://127.0.0.1:5173)，使用 **19900000000** 和本机配置文件中的 `DEMO_PASSWORD` 登录。仅在本地使用这个样本账号，勿向该号码发送短信。

浏览器请求通过 Vite 的 `/api` 代理到回环地址的 3000 端口。若 Windows 提示端口访问被拒绝，可在后端启动前设置 `$env:PORT='39815'`，在前端启动前设置 `$env:LOCAL_API_PORT='39815'`，保持两端一致。

### 4. 从档案走到报告

1. 点击「完善档案」，选江苏、物理类、本科、本科批，填写 600 分、34,888 位和物理、化学、生物。录屏使用女生档案，其余偏好保持默认。
2. 保存资料并进入底部「推荐」。查看冲稳保条目、选科符合情况、同组专业与历史参考位次。也可以先做霍兰德测评。
3. 点击「生成AI专家报告」并选择「使用完整候选池生成志愿表」。也可只对比勾选的专业。
4. 选择「一键生成志愿表」，确认院校优先和其他条件。生成期间保持页面打开。结论需逐项核对，特别注意同组其他专业、学费、调剂和不完整项目。
5. 保存后，从首页「我的志愿表」查看、更新、重新风控或导出。浏览器需要允许导出窗口。截图和视频均为演示库界面。

### 启用真实模型

默认使用 mock 模式。模拟响应只供检查交互，不提供真实逐校分析。复现视频中的在线分析需在本机生成的后端配置中设置以下变量，重启后端。这些字段的用途也见 [空白模板](backend/.env.example)。

| 变量 | 设置 |
|---|---|
| `AI_PROVIDER` | 改为 `deepseek` |
| `AI_API_URL` | 模型服务商提供的完整聊天接口地址 |
| `AI_MODEL` | 账号可访问的模型标识 |
| `AI_API_KEY` | 仅在本机后端填写自己的凭据 |
| `EXPERT_PLANNER_BATCH_SIZE`、`EXPERT_PLANNER_CONCURRENCY` | 视频使用 22 和 2。请结合模型配额控制并发 |

在线报告可能分多批调用模型，产生费用并向服务商发送报考条件与候选。建议先用测试数据。不要将密钥放入前端、提交记录或截图。模型返回长度上限时，流式志愿报告会回退到本地表格摘要，避免把截断文本当作完整分析。

## 源码导读

| 功能 | 入口 | 建议先看 |
|---|---|---|
| 登录与档案 | [用户服务](backend/src/modules/user/user.service.ts) · [档案页](frontend/src/pages/ProfileFormPage.vue) | 会话、选科与成绩校验 |
| 招生批次与推荐 | [推荐服务](backend/src/modules/recommend/recommend.service.ts) · [推荐页](frontend/src/pages/RecommendPage.vue) | 位次、专业组召回、偏好筛选、风险分档 |
| 志愿规划 | [规划服务](backend/src/modules/ai/services/expert-volunteer-planner.service.ts) · [质量校验](backend/src/modules/ai/services/quality-gate.service.ts) | 合并候选、分批分析、复核和补位 |
| 报告与历史 | [AI 服务](backend/src/modules/ai/ai.service.ts) · [报告页](frontend/src/pages/AiReportPage.vue) | 流式输出、保存检查点、历史方案及导出 |
| 模型接入 | [提供商工厂](backend/src/modules/ai/providers/ai-provider.factory.ts) | 模拟、DeepSeek、Anthropic 适配及任务分流 |
| 数据层 | [Prisma 模型](backend/prisma/schema.prisma) · [演示初始化](backend/demo/init.cjs) | ORM 与原生 SQL 并存，部分表仅见建表脚本 |

管理、代理、兑换和人工订单模块保留在源码中。演示账号预置权益，不需要接入支付和短信。没有随代码发布生产账号、用户表数据、客服二维码、环境文件、日志或备份。PDF 服务端渲染若需 Puppeteer 浏览器，使用 `--ignore-scripts` 安装后需单独准备适用的 Chrome。前端打印导出可在浏览器中直接使用。

## 验证与性能

```bash
# backend
npm test -- --runInBand
npm run build

# frontend
npm run build
```

- 测试覆盖推荐分档、证据规则、志愿排序、志愿表、批次缓存与模型输出截断。发布时通过 6 组、24 项测试。
- `GET /api/recommend/admission-tracks` 在同一进程中按省份缓存公共批次汇总 5 分钟，最多 40 个条目；相同并发查询共用一次请求，失败和空结果可重试。更新招生数据后应考虑缓存时效。用户档案、成绩和授权不进入此缓存。
- 一次线上回环抽样中，全量批次查询优化前约 7.91 秒，优化后冷查询约 7.26 秒，随后 4 次缓存命中为 3.7–6.7 毫秒。响应摘要相同。这个结果只描述特定接口和这次采样，不能推断 AI 耗时或并发容量。
- 报告页只消费一次从推荐页传入的候选池，避免首次挂载与激活重复初始化。若出现 401，先重新登录。若出现 502，检查监听端口、代理目标和后端数据库连接。

## 视频章节

[00:00 考生档案](https://github.com/xueyuxin8888/gaokao-volunteer/releases/tag/v1.0.0) · 00:58 智能推荐 · 01:37 规划与复核 · 02:10 报告与历史方案 · 02:54 源码导读 · 03:23 环境复现 · 04:10 接入真实模型

公开版本用于学习、复现与交流。仓库不包含完整全国招生库。请独立核验招生资料及其使用条件。