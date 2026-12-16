"""Build a static, offline report from the pinned public release (Python 3.10+)."""
import argparse
import gzip
import hashlib
import json
import sqlite3
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MANIFEST = json.loads((ROOT / 'backend/demo/national.json').read_text('utf-8'))
YEARS = (2022, 2023, 2024, 2025)
TARGET = 'major_admission_scores'


def read_rows(path):
    digest = hashlib.sha256()
    with path.open('rb') as raw:
        for block in iter(lambda: raw.read(1 << 20), b''):
            digest.update(block)
    if digest.hexdigest() != MANIFEST['sha256']:
        raise ValueError('主包校验失败')
    spec = next(t for t in MANIFEST['tables'] if t['name'] == TARGET)
    with gzip.open(path, 'rb') as stream:
        for line in stream:
            if not line.startswith(b'{"table"'):
                continue
            meta = json.loads(line)
            if meta['table'] != TARGET:
                continue
            if meta['cols'] != spec['columns'].split():
                raise ValueError('列顺序变化')
            keys = 'province year collegeName majorName planCount referenceRank'.split()
            indexes = [meta['cols'].index(k) for k in keys]
            count = 0
            for line in stream:
                row = json.loads(line)
                if isinstance(row, dict):
                    if row != {'end': TARGET, 'n': count} or count != spec['rows']:
                        raise ValueError('源表行数异常')
                    return
                count += 1
                yield tuple(row[i] for i in indexes)
    raise ValueError('缺少目标表或结束标识')


def summarize(rows):
    history = Counter()
    db = sqlite3.connect(':memory:')
    db.execute('CREATE TABLE plan (province TEXT, school TEXT, major TEXT, seats INTEGER, rank_ref INTEGER)')
    def plans():
        for province, year, school, major, seats, rank in rows:
            if year in YEARS:
                history[province, year] += 1
            elif year == 2026:
                yield province, school, major, seats, rank
            else:
                raise ValueError(f'未知年份 {year}')
    db.executemany('INSERT INTO plan VALUES (?,?,?,?,?)', plans())
    db.executescript((HERE / 'metrics.sql').read_text('utf-8'))
    result = {}
    for p, n, count, miss, schools, majors, unknown in db.execute('SELECT * FROM regions ORDER BY records DESC, province'):
        result[p] = dict(n=n, seats=count, missing=miss, schools=schools, majors=majors,
                         unknown=unknown, years=[history[p,y] for y in YEARS], universities=[], subjects=[])
    for view, key in [('school_totals','universities'), ('major_totals','subjects')]:
        for p, name, n, seats, missing in db.execute(
                f'SELECT * FROM {view} ORDER BY province, records DESC, name'):
            result[p][key].append([name, n, seats, missing])
    db.close()
    for r in result.values():
        for key in ('universities', 'subjects'):
            if [sum(x[i] for x in r[key]) for i in (1,2,3)] != [r['n'],r['seats'],r['missing']]:
                raise ValueError('分组汇总不平')
    return result


def publish(data, out, split=False):
    out.mkdir(parents=True, exist_ok=True)
    payload = data
    if split:
        payload = {}
        (out / 'regions').mkdir(exist_ok=True)
        for i, (province, values) in enumerate(data.items()):
            if province == '江苏':
                payload[province] = values
                continue
            filename = f'regions/area-{i:02d}.json'
            payload[province] = filename
            (out / filename).write_text(json.dumps(values, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    raw = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    template = (HERE / 'dashboard.html').read_text('utf-8')
    (out / 'index.html').write_text(template.replace('/*DATA*/{}',raw), encoding='utf-8', newline='\n')
    lines = ['# 2026 年招生计划数据质量报告', '',
             '2026-12-16 公开快照。参考位次缺失或不大于零的记录占比达到 20% 时标记复核。新专业也可能缺少历史值。', '',
             '| 地区 | 计划记录 | 已知计划人数 | 人数缺失或非正 | 缺参考位次 | 缺失率 | 处理 |',
             '|---|---:|---:|---:|---:|---:|---|']
    alerts = 0
    for p,r in data.items():
        ratio = r['missing']/r['n']
        flag = ratio >= .2
        alerts += flag
        lines.append(f"| {p} | {r['n']:,} | {r['seats']:,} | {r['unknown']:,} | {r['missing']:,} | {ratio:.2%} | {'复核' if flag else '未触发'} |")
    lines += ['', f'共 {len(data)} 个地区，{alerts} 个达到复核阈值。建议先核对新增专业、代码变更与数据覆盖，再决定是否补录。']
    (out / 'quality.md').write_text('\n'.join(lines)+'\n', encoding='utf-8', newline='\n')
    print(lines[-1])
    return alerts


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('archive',type=Path)
    cli.add_argument('--out',type=Path,default=ROOT/'report')
    cli.add_argument('--split',action='store_true',help='按地区拆分数据，用于静态网站')
    cli.add_argument('--fail-on-alert',action='store_true')
    args = cli.parse_args()
    data = summarize(read_rows(args.archive))
    if len(data)!=26 or sum(x['n'] for x in data.values())!=773208:
        raise ValueError('覆盖范围异常')
    alerts = publish(data,args.out,args.split)
    if args.fail_on_alert and alerts:
        raise SystemExit(2)
