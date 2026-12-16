// Only import the pinned, public JSONL release. Never execute SQL from an archive.
const fs = require('node:fs');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { createInterface } = require('node:readline');
const manifest = require('./national.json');

async function verify(file) {
  const hash = crypto.createHash('sha256');
  for await (const part of fs.createReadStream(file)) hash.update(part);
  if (hash.digest('hex') !== manifest.sha256) throw Error('全国数据包 SHA-256 不匹配，停止导入');
}

async function load(db, file) {
  let index = 0, table, columns, count, done = false;
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const [result] = await db.query('INSERT INTO ?? (??) VALUES ?', [table.name, columns, batch]);
    if (result.affectedRows !== batch.length || result.warningStatus) throw Error('导入行数或字段校验失败');
    batch = [];
  };
  await pipeline(fs.createReadStream(file), zlib.createGunzip(), async input => {
    const lines = createInterface({input, crlfDelay: Infinity});
    for await (const line of lines) {
      const row = JSON.parse(line);
      if (done) throw Error('数据包结束后仍有内容');
      if (Array.isArray(row)) {
        if (!table || row.length !== columns.length || ++count > table.rows) throw Error('数据行不匹配');
        batch.push(row);
        if (batch.length === 1000) await flush();
      } else if (row.table) {
        const spec = manifest.tables[index];
        if (table || row.table !== spec?.name || row.cols.join(' ') !== spec.columns) throw Error('表或字段不匹配');
        table = spec;
        columns = spec.columns.split(' ');
        count = 0;
      } else if (row.end && table && row.end === table.name && row.n === count && count === table.rows) {
        await flush();
        console.log(table.name, count);
        index++;
        table = null;
      } else if (row.complete === true && !table && index === manifest.tables.length) {
        done = true;
      } else throw Error('数据包格式或记录数错误');
    }
  });
  if (!done) throw Error('数据包不完整');
}
module.exports = { verify, load };
