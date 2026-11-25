const json = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "private, no-store" }
});

async function draw(request, env, owner) {
  const url = new URL(request.url);
  if (request.method !== "POST") return json({}, 405);
  if (request.headers.get("Origin") !== url.origin) return json({}, 403);
  const data = await request.json().catch(() => null);
  if (data?.owner !== owner) return json({}, 409);
  const {grade, slot} = data;
  if (!Number.isInteger(grade) || grade < 1 || grade > 8 || !Number.isSafeInteger(slot) || slot < 1) return json({}, 400);
  const asset = path => env.ASSETS.fetch(new Request(new URL(path, url)));
  const [bank, catalog] = await Promise.all([
    asset("/bank.js").then(r => r.text()), asset("/stickers/catalog.json").then(r => r.json())
  ]);
  const questions = JSON.parse(bank.trim().replace(/^window\.BANK=/, "").replace(/;$/, ""));
  const rulesText=await asset("/growth-data.js").then(r=>r.text());
  const rules=JSON.parse(rulesText.slice(rulesText.indexOf("=")+1).trim().replace(/;$/,""));
  const {results}=await env.DB.prepare("SELECT name,value FROM progress WHERE owner=? AND (name LIKE 'attempt:%' OR name LIKE 'exchange:%') ORDER BY stamp,name").bind(owner).all();
  const logs=results.filter(r=>r.name.startsWith("attempt:")).map(r=>JSON.parse(r.value)).filter(a=>a.grade===grade);
  const solved=new Set(logs.filter(a=>a.ok).map(a=>a.id));
  const originals=questions.filter(q=>q.grade===grade && solved.has(q.id));
  const basic=[...solved].filter(id=>id.startsWith("basic-")).length;
  const facts={basic,originals:originals.length,points:originals.length*10+basic,days:new Set(logs.map(a=>a.day)).size,
    practiceStars:originals.reduce((sum,q)=>sum+q.difficulty,0)};
  const exchanged=results.filter(r=>r.name.startsWith(`exchange:${grade}:`)).reduce((n,r)=>Math.max(n,Number(r.name.split(":")[2])),0);
  const earned=facts.practiceStars+Math.min(exchanged,Math.floor(facts.points/5))+Object.values(rules).flat().filter(([,m,n])=>facts[m]>=n).length*5;
  const prefix = `draw:${grade}:`;
  const key = prefix + slot;
  const card = catalog[Math.floor(Math.random() * catalog.length)].id;
  // The numbered slot makes retries idempotent and concurrent draws share one debit.
  const [,lookup] = await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO progress(owner,name,stamp,value)
      SELECT ?,?,?,? WHERE ? >= ? AND
      (SELECT COUNT(*) FROM progress WHERE owner=? AND name LIKE ?) = ?`)
      .bind(owner,key,new Date().toISOString(),JSON.stringify(card),earned,slot*10,owner,prefix+"%",slot-1),
    env.DB.prepare("SELECT value FROM progress WHERE owner=? AND name=?").bind(owner,key)
  ]);
  return lookup.results.length ? json({card:JSON.parse(lookup.results[0].value)}) : json({},422);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["/api/progress","/api/draw"].includes(url.pathname)) return env.ASSETS.fetch(request);
    const owner = request.headers.get("oai-authenticated-user-id");
    if (!owner) return json({}, 401);
    if (url.pathname === "/api/draw") return draw(request, env, owner);
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return json({}, 403);
      const body = await request.json().catch(() => null);
      if (body?.owner !== owner) return json({}, 409);
      if (!Array.isArray(body.rows) || body.rows.length > 50) return json({}, 400);
      const statements = [];
      for (const row of body.rows) {
        if (!row || typeof row.name !== "string" || row.name.length > 320 ||
            !/^(exchange:[1-8]:[1-9]\d*$|attempt:|target:[1-8]$|plan:|resume$|grade$|avatar$)/.test(row.name) ||
            typeof row.stamp !== "string" || row.stamp.length > 100 ||
            row.value == null || JSON.stringify(row.value).length > 50000) return json({}, 400);
        const conflict = row.name.startsWith("attempt:") ? "DO NOTHING" :
          "DO UPDATE SET stamp=excluded.stamp, value=excluded.value WHERE excluded.stamp > progress.stamp";
        statements.push(env.DB.prepare("INSERT INTO progress(owner,name,stamp,value) VALUES(?,?,?,?) ON CONFLICT(owner,name) " + conflict)
          .bind(owner,row.name,row.stamp,JSON.stringify(row.value)));
      }
      if (statements.length) await env.DB.batch(statements);
      return json({owner});
    }
    if (request.method !== "GET") return json({},405);
    const {results} = await env.DB.prepare("SELECT name,stamp,value FROM progress WHERE owner=? ORDER BY stamp,name").bind(owner).all();
    return json({owner, rows: results.map(row => ({...row,value:JSON.parse(row.value)}))});
  }
};
