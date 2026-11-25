"use strict";

// The ID, rather than a clock or a mutable random source, fixes each day's set.
var basicQuestion = (() => {
  const topics = ["基础运算", "应用题", "比较大小"];
  const recent = new Map();
  const task = (text, answer, hint) => ({text, answer: String(answer), hint});
  const calculate = (expression, result, hint) => task("计算：" + expression + " = □。", result, hint);
  function compare(left, right, leftValue, rightValue, hint) {
    const sign = leftValue < rightValue ? "<" : leftValue > rightValue ? ">" : "=";
    return task(left + "　□　" + right + "。在方框中填入 >、< 或 =。", sign, hint);
  }
  function fraction(n, d) {
    let a = n, b = d;
    while (b) [a, b] = [b, a % b];
    return d === a ? String(n / a) : (n / a) + "/" + (d / a);
  }
  // Content advances from concrete addition to proportional reasoning and algebra.
  function make(grade, topic, variant, r) {
    const a = r(2, 9), b = r(2, 9), c = r(2, 9);
    const delta = r(-1, 1);
    const tenths = n => (n / 10).toFixed(1);
    switch (grade) {
      case 1: {
        if (topic === 0) return variant
          ? calculate((a + b) + " − " + b, a, "从前面的数里拿走后面的数，也可以反过来用加法想。")
          : calculate(a + " + " + b, a + b, "试着把一个加数拆开，先凑成十再接着加。");
        if (topic === 1) return variant
          ? task("盒里有" + (a + b) + "支蜡笔，拿出" + b + "支后，盒里还剩多少支？", a, "画出原来的蜡笔，再划掉拿走的部分。")
          : task("树上原来有" + a + "只小鸟，又飞来" + b + "只。现在树上有多少只小鸟？", a + b, "把原来和飞来的两组小鸟合起来。");
        return variant
          ? compare(String(a + b), a + " + " + (b + delta), a + b, a + b + delta, "先算右边的和，再和左边的数比。")
          : compare(String(a), String(b), a, b, "在数线上找一找，位置更靠右的数更大。");
      }
      case 2: {
        if (topic === 0) return variant
          ? calculate((a * b) + " ÷ " + a, b, "想想几乘除数可以得到被除数。")
          : calculate(a + " × " + b, a * b, "用乘法口诀，也可以把它看成几个相同的数相加。");
        if (topic === 1) return variant
          ? task("把" + (a * b) + "颗珠子平均分到" + a + "个袋子里，每袋有多少颗？", b, "平均分意味着每个袋子一样多，用总数除以袋数。")
          : task("每排摆" + a + "盆花，一共摆了" + b + "排，共有多少盆花？", a * b, "每一排都同样多，想想一共有几个相同的加数。");
        return variant
          ? compare(a + " × " + b, String(a * b + delta), a * b, a * b + delta, "先用口诀算出积，再比较。")
          : compare(a + "个十和" + b + "个一组成的数", String(10 * c + b), 10 * a + b, 10 * c + b, "先比较十位，再比较个位。");
      }
      case 3: {
        const n = r(12, 49);
        if (topic === 0) return variant
          ? calculate(n + " × " + a, n * a, "把两位数拆成几十和几，分别乘后相加。")
          : calculate((n * a) + " ÷ " + a, n, "从高位开始除，每一位的余数和下一位合起来继续除。");
        if (topic === 1) return variant
          ? task("一车可装" + n + "箱苹果，已经装满" + a + "车，还有" + b + "箱待装。一共有多少箱苹果？", n * a + b, "先算装满的几车，再加上待装的箱数。")
          : task("小林读一本书，每天读" + n + "页。连续读了" + a + "天，还差" + b + "页读完。这本书有多少页？", n * a + b, "总页数包括已读的页数和还未读的页数。");
        return variant
          ? compare(a + "米", String(a * 100 + delta * 10) + "厘米", a * 100, a * 100 + delta * 10, "统一成厘米，1 米是 100 厘米。")
          : compare(a + "千克", String(a * 1000 + delta * 100) + "克", a * 1000, a * 1000 + delta * 100, "统一成克，1 千克是 1000 克。");
      }
      case 4: {
        const n = r(12, 39);
        if (topic === 0) return variant
          ? calculate("(" + n + " + " + a + ") × " + b, (n + a) * b, "先计算括号，再进行乘法。")
          : calculate(n + " × " + a + " + " + n + " × " + b, n * (a + b), "两个积有相同的因数，试着用乘法分配律。");
        if (topic === 1) return variant
          ? task("长方形花圃长" + n + "米、宽" + a + "米。绕花圃一周需要走多少米？", 2 * (n + a), "走一周会走过两条长边和两条短边。")
          : task("货车每小时行" + (n + 30) + "千米，按同样速度行" + a + "小时，共行多少千米？", (n + 30) * a, "将每小时的路程与行驶时间联系起来。");
        return variant
          ? compare(n + " × " + a, String(n * a + delta * b), n * a, n * a + delta * b, "先算左边的积，再比较两个数。")
          : compare(a + "万" + b + "千", String(10000 * a + 1000 * b + delta * 100), 10000 * a + 1000 * b, 10000 * a + 1000 * b + delta * 100, "把万和千都换成个，再从高位往低位比。");
      }
      case 5: {
        const n = r(12, 89), m = r(11, 49);
        if (topic === 0) return variant
          ? calculate(tenths(n) + " × " + a, tenths(n * a), "先按整数乘法算，再确定积的小数点位置。")
          : calculate(tenths(n) + " + " + tenths(m), tenths(n + m), "把相同数位上下对齐，再按整数加法计算。");
        if (topic === 1) return variant
          ? task("笔记本每本" + tenths(n) + "元，买" + b + "本，一共要付多少元？", tenths(n * b), "把单价乘以本数，也可以先把元换算成角。")
          : task("一根" + tenths(n * a) + "米长的绳子平均剪成" + a + "段，每段长多少米？", tenths(n), "用总长度除以段数，保留原来的长度单位。");
        return compare(tenths(n), ((n * 10 + delta * b) / 100).toFixed(2), n * 10, n * 10 + delta * b, "把两个小数的小数位数补齐，从最高位逐位比较。");
      }
      case 6: {
        const d = r(5, 16), p = r(1, d - 2), k = r(1, d - p);
        const rate = [10, 20, 25, 40, 50, 60, 75][r(0, 6)];
        if (topic === 0) return variant
          ? calculate(p + "/" + d + " + " + k + "/" + d, fraction(p + k, d), "分母相同的分数先相加分子，结果可约分。")
          : calculate((100 * a) + " × " + rate + "%", a * rate, "先把百分数改写成分数或小数。");
        if (topic === 1) return variant
          ? task("果园里有" + (100 * a) + "棵果树，其中" + rate + "%是桃树。桃树有多少棵？", a * rate, "先确定整体，再求整体的百分之几。")
          : task("红球与蓝球的个数比是" + a + "∶" + b + "，共有" + ((a + b) * c) + "个球。红球有多少个？", a * c, "先把比的两项相加得到总份数，再求每份是多少。");
        const t = r(1, d - 1);
        return variant
          ? compare(p + "/" + d, (2 * p + delta) + "/" + (2 * d), 2 * p, 2 * p + delta, "先通分，当两个分母相同时只需比分子。")
          : compare(t + "/" + d, p + "/" + d, t, p, "同分母表示每份一样大，比较取了多少份。");
      }
      case 7: {
        const n = r(12, 49), x = r(-7, 9);
        if (topic === 0) return variant
          ? calculate("−" + n + " + " + a, a - n, "两个加数异号，先比较绝对值，再确定和的符号。")
          : task("解方程：" + a + "x + " + b + " = " + (a * x + b) + "。x 等于多少？", x, "两边同时减去常数项，再同时除以未知数的系数。");
        if (topic === 1) return variant
          ? task("清晨气温是零下" + a + "摄氏度，随后升高了" + n + "摄氏度。现在是几摄氏度？", n - a, "用负数表示起始温度，再加上升高的温度。")
          : task("买" + a + "支同价钢笔和一本" + b + "元的本子，共花了" + (a * c + b) + "元。一支钢笔多少元？", c, "先减去本子的价钱，剩下的是全部钢笔的钱。");
        return variant
          ? compare("−" + a, "−" + b, -a, -b, "负数在数轴上离零越远就越小。")
          : compare("|−" + n + "|", String(n + delta), n, n + delta, "绝对值表示这个数到零点的距离。");
      }
      case 8: {
        const n = r(10, 25), x = r(-5, 6);
        if (topic === 0) return variant
          ? task("在一次函数 y = " + a + "x + " + b + " 中，当 x = " + x + " 时，y 等于多少？", a * x + b, "把给定的 x 代入函数式，先乘后加。")
          : task("计算平方差：" + (n + a) + "² − " + (n - a) + "² = □。", 4 * n * a, "将平方差化为两数的和乘以两数的差。");
        if (topic === 1) return variant
          ? task("水箱原有" + n + "升水，每分钟注入" + a + "升，中途没有水流出。注水" + b + "分钟后，水箱里有多少升水？", n + a * b, "把水量写成关于时间的一次函数，初始水量是常数项。")
          : task("直角三角形的两条直角边分别为" + (3 * a) + "厘米和" + (4 * a) + "厘米，斜边长多少厘米？", 5 * a, "用勾股定理求斜边的平方，再开平方。");
        return variant
          ? compare("√" + (n * n + delta), String(n), n * n + delta, n * n, "两边都是非负数，平方后的大小关系与原来相同。")
          : compare("(" + a + " + " + b + ")²", a + "² + " + b + "²", (a + b) ** 2, a ** 2 + b ** 2, "展开完全平方公式，查看两边相差哪一项。");
      }
    }
  }
  function randomFor(seed) {
    let h = 2166136261;
    for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return (low, high) => {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return low + Math.floor((h / 4294967296) * (high - low + 1));
    };
  }
  return function basicQuestion(id) {
    if (typeof id !== "string") return null;
    const m = /^basic-(\d{4}-\d{2}-\d{2})-([1-8])-([1-9]|1\d|20)$/.exec(id);
    if (!m || m[0] !== id) return null;
    const day = m[1], grade = Number(m[2]), slot = Number(m[3]);
    const date = new Date(day + "T00:00:00Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== day) return null;
    const key = day + "-" + grade;
    if (!recent.has(key)) {
      const r = randomFor(key), used = new Set(), questions = [];
      const shift = r(0, 2), version = r(0, 1);
      for (let num = 1; num <= 20; num++) {
        const topic = (num - 1 + shift) % 3;
        const variant = (Math.floor((num - 1) / 3) + version) % 2;
        let item;
        do { item = make(grade, topic, variant, r); } while (used.has(item.text));
        used.add(item.text);
        questions.push({id:"basic-" + key + "-" + num, grade, basic:true, difficulty:0,
          topic:topics[topic], ...item, num, day});
      }
      if (recent.size >= 32) recent.delete(recent.keys().next().value);
      recent.set(key, questions);
    }
    return recent.get(key)[slot - 1];
  };
})();
