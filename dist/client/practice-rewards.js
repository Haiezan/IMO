globalThis.TRY_LIMIT = 3;
globalThis.practiceFinished = function (a) {
  // Legacy questions and timed papers close on the first submission.
  return a.ok || a.inkPending || !a.tryNo || a.tryNo >= TRY_LIMIT || /^(paper|challenge)-/.test(a.key);
};

// Attempts arrive in submission order. A review keeps its eligibility through retries.
globalThis.replayPractice = function (records, onReward, onReview) {
  const intervals = [1, 3, 7];
  const reviews = new Map(), pending = new Set(), lastReward = new Map();
  function schedule(id, day, passed) {
    const date = new Date(day + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + intervals[passed]);
    if (Number.isFinite(date.getTime())) {
      reviews.set(id, {id, passed, due:date.toISOString().slice(0,10)});
    }
  }
  for (const a of records) {
    if (a.inkPending) continue;
    const {id, day, key, tryNo} = a;
    const review = reviews.get(id);
    const due = review && day >= review.due;
    const attempt = key + "/" + id;
    if (due && (tryNo === 1 || !tryNo) && /^(daily|review)-/.test(key)) pending.add(attempt);
    if (!a.ok) {
      schedule(id, day, 0);
      onReview?.(a, review, reviews.get(id));
      continue;
    }
    const first = !lastReward.has(id);
    const scheduled = pending.delete(attempt);
    if (first || (scheduled && lastReward.get(id) !== day)) {
      onReward?.(a, first);
      lastReward.set(id, day);
    }
    if (due && tryNo === 1) {
      const passed = review.passed + 1;
      if (passed === intervals.length) reviews.delete(id);
      else schedule(id, day, passed);
      onReview?.(a, review, reviews.get(id));
    }
  }
  return reviews;
};
