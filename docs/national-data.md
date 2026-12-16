# 全国招生数据使用指南

[下载主包](https://github.com/xueyuxin8888/gaokao-volunteer/releases/download/data-20261216/gaokao-national-20261216.jsonl.gz) · [下载分省补充包](https://github.com/xueyuxin8888/gaokao-volunteer/releases/download/data-20261216/gaokao-plans-2026-supplement.jsonl.gz) · [校验文件](https://github.com/xueyuxin8888/gaokao-volunteer/releases/download/data-20261216/SHA256SUMS.txt) · [返回项目首页](../README.md)

**想运行系统只需下载主包。** 主包约 271 MiB，适合研究往年录取、对照当年计划和在本机体验推荐。补充包约 67 MiB，适合直接分析分省字段。两包部分重合，切勿把行数相加当作独立计划总数。

## 数据覆盖

数据于 2026 年 12 月 16 日从项目招生库和分省资料整理。主包来自同一次 MySQL 只读一致性快照，按字段筛选了 15 张表，共 7,492,488 行，含派生索引与关联记录。统计为文件中的实际行数。院校和专业按目录记录计，名称可能重复。各年份、批次、地区覆盖程度不同，未逐条与招生部门核对。正式填报请查当年招生计划和院校章程。

| 主包数据表 | 行数 | 范围或用途 |
| --- | ---: | --- |
| `provinces` | 31 | 省级地区与选科模式 |
| `colleges` | 2,875 | 学校目录 |
| `majors` | 8,606 | 专业目录 |
| `college_majors` | 126,086 | 院校与专业关联 |
| `college_major_satisfaction` | 49,469 | 院校专业满意度汇总，无评论原文 |
| `province_batch_mappings` | 691 | 招生批次对应关系 |
| `score_rank` | 114,370 | 2022–2025 年一分一段，30 个地区，缺西藏 |
| `college_admission_scores` | 529,537 | 2022–2025 年院校录取，31 个地区 |
| `major_groups` | 136,831 | 2026 年专业组，19 个地区 |
| `group_majors` | 536,152 | 专业组成员 |
| `major_admission_scores` | 3,296,332 | 2022–2025 年历史记录及 2026 年计划 |
| `recommendation_rank_index` | 2,411,292 | 专业推荐索引，30 个地区 |
| `recommendation_major_group_index` | 273,232 | 专业组推荐索引，22 个地区 |
| `recommendation_rank_index_coverage` | 3,492 | 专业索引覆盖统计 |
| `recommendation_major_group_index_coverage` | 3,492 | 专业组索引覆盖统计 |

### 2026 年专业计划

主包的专业录取与计划表包含 2,523,124 条历史记录和 773,208 条 2026 年计划。2026 年的 `referenceYear`、`referenceScore`、`referenceRank` 描述往年参考值，不能用作 2026 年实际录取线。表中缺失的记录或字段不表示零分或零招生。覆盖范围如下。

| 地区 | 计划记录 | 地区 | 计划记录 |
| --- | ---: | --- | ---: |
| 江苏 | 22,147 | 河南 | 63,585 |
| 四川 | 51,878 | 河北 | 55,002 |
| 湖南 | 40,923 | 江西 | 42,143 |
| 广东 | 37,076 | 湖北 | 32,971 |
| 甘肃 | 33,672 | 福建 | 27,448 |
| 贵州 | 39,177 | 山西 | 34,547 |
| 内蒙古 | 23,688 | 黑龙江 | 24,767 |
| 重庆 | 27,142 | 浙江 | 26,512 |
| 山东 | 25,655 | 辽宁 | 22,650 |
| 吉林 | 20,472 | 宁夏 | 14,568 |
| 上海 | 5,951 | 天津 | 13,443 |
| 陕西 | 28,466 | 青海 | 14,323 |
| 北京 | 5,419 | 广西 | 39,583 |

## 使用主包初始化本地系统

1. 按[本地复现](../README.md#本地复现)安装依赖，准备专用空库。建议预留至少 20 GB 可用磁盘空间，实际占用取决于 MySQL 版本、索引和日志设置。已导入江苏样本时请另开一个隔离的本地 MySQL 实例，保留原库。
2. 下载主包，保持 gzip 压缩格式，放在仓库外。在后端终端先设置 `DEMO_DATABASE_URL`，再设置 `DEMO_NATIONAL_FILE`。替换下面的文件路径，在后端目录运行初始化一次。**不要先导入江苏样本。**

**Windows PowerShell**

```powershell
$env:DEMO_DATABASE_URL = 'mysql://gaokao_local:<编码后的密码>@127.0.0.1:3306/gaokao_demo_js'
$env:DEMO_NATIONAL_FILE = "D:\Downloads\gaokao-national-20261216.jsonl.gz"
npm run demo:init
Remove-Item Env:DEMO_NATIONAL_FILE
Remove-Item Env:DEMO_DATABASE_URL
```

**macOS 或 Linux**

```bash
DEMO_NATIONAL_FILE="$HOME/Downloads/gaokao-national-20261216.jsonl.gz" \
DEMO_DATABASE_URL='mysql://gaokao_local:<编码后的密码>@127.0.0.1:3306/gaokao_demo_js' \
npm run demo:init
```

3. 初始化会先核对 SHA-256，再按[表与字段清单](../backend/demo/national.json)检查列顺序和记录数，分批插入。最后一张表加载完后需要等待事务提交。中断可能留下空表，请另备专用空库重试。
4. 按 README 启动前后端，使用本机生成的测试账号登录。全国包与江苏样本的候选范围不同，复现视频请使用江苏样本。不同地区的选科、批次和年份资料有缺口，某些组合可能没有推荐结果。

在本地演示库执行以下只读查询，结果应依次为 592,318、655,657、749,879、525,270 和 773,208。

```sql
SELECT year, COUNT(*) AS records
FROM gaokao_demo_js.major_admission_scores
GROUP BY year ORDER BY year;
```

本次发布在独立 MySQL 8.4 空库完成了 15 张表的逐表计数核对。使用本机测试账号调用位次查询和推荐接口，江苏物理类 600 分对应 34,888 位，广东物理类 600 分对应 26,988 位，均返回推荐候选。这两次测试只覆盖上述条件。

## 离线分析补充包

补充包由 26 个地区的 52 份结构化招生文件整理。每行一个 JSON 对象，`region` 标记来源地区，`kind` 为 `items` 的 773,208 行是专业计划，`colleges` 的 45,100 行是各地院校条目，同一学校可多次出现。部分记录包含 2023–2025 年参考分、位次、录取人数和选科要求。空值和不适合公开的字段已省略。以下示例从下载目录读取一条计划。

```python
import gzip
import json

with gzip.open("gaokao-plans-2026-supplement.jsonl.gz", "rt", encoding="utf-8") as rows:
    for line in rows:
        item = json.loads(line)
        if item["kind"] == "items":
            print({k: item.get(k) for k in ("province", "collegeName", "majorName", "planCount")})
            break
```

主包同样采用 UTF-8 JSON Lines，每张表用 `table` 和 `cols` 声明表名和字段顺序，接着是按字段顺序排列的数组行，最后用 `end` 和 `n` 记录表名与行数。文件末尾有 `complete` 标记。

## 发布边界

只保留院校、专业、招生、分数位次、汇总指标及推荐所需字段。未附考生档案、账号、订单、兑换码、AI 对话与报告、联系方式、原始备注、操作日志、服务器配置或凭据。说明文字和部分报考限制提示可能缺失，使用前请核对原始章程。公开数据无法恢复生产账号、业务状态或服务器环境。
