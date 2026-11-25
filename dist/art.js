// A field-guide illustration of a mountain observatory, drawn at display resolution.
function paintSky() {
  const c = document.querySelector("#sky");
  if (!c) return;
  const r = c.getBoundingClientRect(),
    d = Math.min(devicePixelRatio, 2);
  c.width = r.width * d;
  c.height = r.height * d;
  const g = c.getContext("2d");
  g.scale(c.width / 560, c.height / 265);
  let seed = 73591;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function path(points, fill, stroke, width = 1) {
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (fill) {
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.lineWidth = width;
      g.strokeStyle = stroke;
      g.stroke();
    }
  }
  function ring(x, y, rx, ry, tilt, color, dash = []) {
    g.beginPath();
    g.setLineDash(dash);
    g.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2);
    g.strokeStyle = color;
    g.lineWidth = 0.8;
    g.stroke();
    g.setLineDash([]);
  }
  for (let i = 0; i < 180; i++) {
    let x = random() * 560,
      y = random() * 235,
      s = random() * 1.4 + 0.35;
    g.fillStyle = "rgba(232,241,214," + (random() * 0.55 + 0.2) + ")";
    g.fillRect(x, y, s, s);
  }
  ring(348, 130, 173, 101, -0.4, "#48736e", [3, 5]);
  ring(371, 118, 140, 81, -0.37, "#365d60");
  ring(365, 124, 103, 102, 0, "#416565", [2, 6]);
  function star(x, y, s) {
    path(
      [
        [x, y - s],
        [x + s * 0.22, y - s * 0.2],
        [x + s, y],
        [x + s * 0.2, y + s * 0.2],
        [x, y + s],
        [x - s * 0.2, y + s * 0.2],
        [x - s, y],
        [x - s * 0.2, y - s * 0.2],
      ],
      "#eac986",
    );
  }
  [
    [172, 58, 6],
    [435, 32, 6],
    [502, 117, 4],
    [263, 90, 4],
    [125, 111, 3],
  ].forEach((v) => star(...v));
  path(
    [
      [394, 57],
      [420, 79],
      [456, 62],
      [477, 79],
    ],
    null,
    "#77988d",
  );
  [
    [394, 57],
    [420, 79],
    [456, 62],
    [477, 79],
  ].forEach(([x, y]) => {
    g.fillStyle = "#d7c797";
    g.beginPath();
    g.arc(x, y, 2.3, 0, 7);
    g.fill();
  });
  // Ringed planet, with engraved latitude bands.
  g.save();
  g.translate(302, 72);
  g.rotate(-0.32);
  g.fillStyle = "#e7c481";
  g.beginPath();
  g.arc(0, 0, 18, 0, 7);
  g.fill();
  g.save();
  g.clip();
  for (let i = -18; i < 20; i += 3)
    path(
      [
        [-24, i],
        [23, i + 4],
      ],
      null,
      "#b39865",
      0.8,
    );
  g.restore();
  ring(0, 0, 32, 6, -0.1, "#eacf99");
  g.restore();
  function ridge(pts, base, shade) {
    path([...pts, [560, 265], [0, 265]], base);
    for (let i = 0; i < pts.length - 1; i++) {
      let [x, y] = pts[i],
        [xx, yy] = pts[i + 1];
      for (let j = 1; j < xx - x; j += 4) {
        let top = y + ((yy - y) * j) / (xx - x);
        path(
          [
            [x + j, top + 2],
            [x + j - 12, top + 13 + random() * 19],
          ],
          null,
          shade,
          0.7,
        );
      }
    }
  }
  ridge(
    [
      [0, 255],
      [90, 223],
      [130, 233],
      [214, 175],
      [228, 184],
      [269, 138],
      [297, 165],
      [317, 151],
      [374, 200],
      [410, 181],
      [462, 137],
      [506, 171],
      [560, 130],
    ],
    "#365b60",
    "#65837c",
  );
  ridge(
    [
      [0, 265],
      [145, 238],
      [180, 227],
      [192, 230],
      [250, 195],
      [272, 203],
      [317, 171],
      [345, 184],
      [389, 159],
      [406, 166],
      [459, 128],
      [478, 145],
      [506, 126],
      [560, 161],
    ],
    "#24454d",
    "#4c706e",
  );
  ridge(
    [
      [0, 265],
      [125, 258],
      [193, 246],
      [261, 253],
      [316, 230],
      [350, 225],
      [401, 199],
      [443, 194],
      [469, 183],
      [504, 191],
      [560, 174],
    ],
    "#142f37",
    "#3c5556",
  );
  // Brass refractor and wooden tripod.
  path(
    [
      [389, 204],
      [405, 146],
      [409, 147],
      [393, 203],
    ],
    "#d1b384",
    "#102f37",
  );
  path(
    [
      [417, 145],
      [440, 201],
      [435, 200],
      [411, 151],
    ],
    "#c69860",
    "#18343b",
  );
  path(
    [
      [410, 145],
      [413, 196],
      [409, 198],
      [406, 148],
    ],
    "#8d7655",
  );
  path(
    [
      [404, 136],
      [415, 137],
      [416, 149],
      [403, 149],
    ],
    "#a59d7f",
    "#0d2a33",
  );
  g.save();
  g.translate(409, 131);
  g.rotate(-0.52);
  path(
    [
      [-39, -5],
      [17, -8],
      [41, -10],
      [41, 9],
      [15, 8],
      [-39, 5],
    ],
    "#d5b57c",
    "#112e35",
    1.5,
  );
  path(
    [
      [-38, 1],
      [39, -2],
      [39, 5],
      [-38, 4],
    ],
    "#9c825d",
  );
  path(
    [
      [-46, -4],
      [-38, -4],
      [-38, 4],
      [-46, 4],
    ],
    "#82968b",
    "#132f37",
  );
  for (const x of [-22, 8, 34]) {
    g.fillStyle = "#314a47";
    g.fillRect(x, -8, 3, 16);
  }
  g.fillStyle = "#e7cca0";
  g.fillRect(39, -12, 5, 23);
  g.restore();
}
window.addEventListener("resize", paintSky);
