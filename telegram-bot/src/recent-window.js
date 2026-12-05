const retentionMs=30*60*1000;
const maxRows=10;
const maxChars=1200;
export function createRecentWindow(sql){
  sql.exec('CREATE TABLE IF NOT EXISTS turns (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL CHECK(role IN (\'user\',\'assistant\')), content TEXT NOT NULL, created_ms INTEGER NOT NULL)');
  const trim=(now)=>{
    sql.exec('DELETE FROM turns WHERE created_ms <= ?', now-retentionMs);
    sql.exec('DELETE FROM turns WHERE id NOT IN (SELECT id FROM turns ORDER BY id DESC LIMIT ?)',maxRows);
  };
  return {
    list(now=Date.now()){
      trim(now);
      return sql.exec('SELECT role,content,created_ms AS timestamp FROM turns ORDER BY id ASC').toArray();
    },
    append(user,assistant,now=Date.now()){
      if([user,assistant].some(v=>typeof v!=='string'||!v.trim()||v.length>maxChars))throw new Error('invalid_bounded_turn');
      sql.exec("INSERT INTO turns (role,content,created_ms) VALUES ('user',?,?),('assistant',?,?)",user,now,assistant,now);
      trim(now);
    },
    purge(now=Date.now()){
      trim(now);
      return sql.exec('SELECT min(created_ms) AS oldest FROM turns').toArray()[0]?.oldest??null;
    }
  };
}
export const recentWindowRetentionMs=retentionMs;
