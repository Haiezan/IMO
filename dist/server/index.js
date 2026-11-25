const json = (value, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "private, no-store" }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/progress") return env.ASSETS.fetch(request);
    const owner = request.headers.get("oai-authenticated-user-id");
    if (!owner) return json({}, 401);
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return json({}, 403);
      const body = await request.json().catch(() => null);
      if (body?.owner !== owner) return json({}, 409);
      if (!Array.isArray(body.rows) || body.rows.length > 50) return json({}, 400);
      const statements = [];
      for (const row of body.rows) {
        if (!row || typeof row.name !== "string" || row.name.length > 320 ||
            !/^(exchange:[1-8]:[1-9]\d*$|attempt:|target:[1-8]$|plan:|resume$|grade$)/.test(row.name) ||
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
