(() => {
  const levels = ['EZ', 'HD', 'IN', 'AT'];
  function catalog(raw) {
    const songs = new Map();
    for (const line of raw.split(/\r?\n/).slice(1)) {
      const parts = line.split('\t');
      if (parts.length < 9) continue;
      const id = parts[0].trim().replace(/\.0$/, '');
      const constants = levels.map((_, index) => Number(parts[8 + index]) || 0);
      if (id && constants.some(value => value > 0) && !songs.has(id)) songs.set(id, {id, title: parts[1] || id, composer: parts[2] || '', constants});
    }
    return [...songs.values()];
  }
  function charts(songs, selected, query, filter = {}) {
    const search = query.trim().toLowerCase();
    return songs.filter(song => !search || `${song.id} ${song.title} ${song.composer || ''}`.toLowerCase().includes(search))
      .flatMap(song => song.constants.map((constant, index) => ({...song, level: levels[index], constant})))
      .filter(chart => chart.constant > 0 && selected.has(chart.level) && inConstantRange(chart.constant, filter))
      .sort((a, b) => b.constant - a.constant || a.title.localeCompare(b.title));
  }
  function timeline(events, days, now = Date.now()) {
    const cutoff = new Date(now);cutoff.setHours(0, 0, 0, 0);cutoff.setDate(cutoff.getDate() - Math.max(0, days - 1));
    return events.filter(event => meaningfulEvent(event) && (!days || Number(event.timestamp) >= cutoff.getTime()))
      .slice().sort((a, b) => b.timestamp - a.timestamp);
  }
  function rksTrend(events, days, now = Date.now()) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    today.setDate(today.getDate() - Math.max(0, days - 1));
    const cutoff = days ? today.getTime() : -Infinity;
    const unique = new Map();
    for (const event of events || []) {
      const time = Number(event.timestamp) || Date.parse(event.saveTimestamp || '');
      const value = event.newRks == null ? NaN : Number(event.newRks);
      if (!Number.isFinite(time) || !Number.isFinite(value) || value < 0 || time < cutoff || time > now || unique.has(time)) continue;
      unique.set(time, {time, value, event});
    }
    const points = [...unique.values()].sort((a, b) => a.time - b.time);
    return {points, start: days ? cutoff : points[0]?.time ?? now, end: now};
  }
  function meaningfulEvent(event) {
    return event.oldRks == null || (event.changes || []).length > 0 || Math.abs(Number(event.newRks) - Number(event.oldRks)) > 1e-8 ||
      (event.oldChallengeModeRank != null && event.oldChallengeModeRank !== event.challengeModeRank);
  }
  function appendHistory(events, event) {
    if (!meaningfulEvent(event)) return events;
    const same = events.some(previous => previous.saveTimestamp === event.saveTimestamp &&
      Math.abs(Number(previous.newRks) - Number(event.newRks)) < 1e-8 &&
      previous.challengeModeRank === event.challengeModeRank && JSON.stringify(previous.changes) === JSON.stringify(event.changes));
    return same ? events : [event, ...events];
  }
  function historyEvent(previous, next, snapshot) {
    const old = previous ? phigrosRks.calculate(previous.records || []) : null;
    const before = new Map((previous?.records || []).map(item => [phigrosRks.identity(item), item]));
    const oldPhi = new Set((old?.phi || []).map(item => item.identity));
    const oldBest = new Set((old?.best27 || []).map(item => item.identity));
    const phi = new Set(snapshot.phi.map(item => item.identity)), best = new Set(snapshot.best27.map(item => item.identity));
    const changes = (next.records || []).filter(item => {
      const value = before.get(phigrosRks.identity(item));
      return !value || item.score > value.score || item.accuracy > value.accuracy + 1e-5 || (item.fc && !value.fc);
    }).map(item => {
      const id = phigrosRks.identity(item), value = before.get(id), tags = [value ? '成绩提升' : '新成绩'];
      if (phi.has(id) && !oldPhi.has(id)) tags.push('进入 P3');
      if (best.has(id) && !oldBest.has(id)) tags.push('进入 B27');
      return {id: item.id, title: item.title, level: item.level, oldScore: value?.score ?? null, newScore: item.score,
        oldAccuracy: value?.accuracy ?? null, newAccuracy: item.accuracy, tag: tags.join(' · ')};
    });
    return {timestamp: Date.parse(next.profile.saveUpdatedAt) || Date.now(), saveTimestamp: next.profile.saveUpdatedAt,
      oldRks: old?.overall ?? null, newRks: snapshot.overall, oldChallengeModeRank: previous?.profile?.challengeModeRank ?? null,
      challengeModeRank: next.profile.challengeModeRank, changes};
  }
  const grade = record => record.score >= 1000000 ? 'Phi' : record.fc ? 'FC' : record.score >= 960000 ? 'V' : record.score >= 920000 ? 'S' : record.score >= 880000 ? 'A' : record.score >= 820000 ? 'B' : record.score >= 700000 ? 'C' : 'F';
  const isAp = record => Number(record.score) >= 1000000;
  const isFc = record => isAp(record) || !!record.fc;
  const grades = Object.freeze(['Phi','FC','V','S','A','B','C','F']);
  const gradePresets = Object.freeze([
    {id:'fc', label:'仅看 FC（含 AP）', grades:['Phi','FC']},
    {id:'not-fc', label:'排除 FC（含 AP）', grades:['V','S','A','B','C','F']},
    {id:'ap', label:'仅看 AP', grades:['Phi']},
    {id:'not-ap', label:'排除 AP', grades:['FC','V','S','A','B','C','F']},
  ].map(preset => Object.freeze({...preset, grades:Object.freeze(preset.grades)})));
  const matchesGradePreset = (filter, preset) => filter.grades.size === preset.grades.length && preset.grades.every(value => filter.grades.has(value));
  function applyGradePreset(filter, id) {
    const preset = gradePresets.find(value => value.id === id);
    if (!preset) throw new Error('未知成绩评级预设');
    filter.grades = new Set(preset.grades);
    filter.clear = false;
  }
  function constantRangeError({min = '', max = ''} = {}) {
    if ([min, max].some(value => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0))) return '定数需要是大于或等于 0 的数字。';
    return min !== '' && max !== '' && Number(min) > Number(max) ? '最低定数不能大于最高定数。' : '';
  }
  function inConstantRange(constant, filter = {}) {
    const {min = '', max = ''} = filter;
    if ((min !== '' || max !== '') && (constant == null || !Number.isFinite(Number(constant)))) return false;
    return !constantRangeError(filter) && (min === '' || constant >= Number(min)) && (max === '' || constant <= Number(max));
  }
  function scores(records, filter, snapshot = null) {
    const query = (filter.query || '').trim().toLowerCase(), grades = filter.grades || new Set();
    return records.filter(record => filter.levels.has(record.level) && (!query || `${record.id} ${record.title}`.toLowerCase().includes(query)) &&
      inConstantRange(record.constant, filter) && (!grades.size || grades.has(grade(record))) &&
      (!filter.onlyPush || phigrosRks.canIncreaseRks(record, snapshot)) &&
      (!filter.clear || Number(record.score) >= 700000));
  }
  function songHistory(events, id, level) {
    return timeline(events, 0).map(event => ({...event, changes:(event.changes || []).filter(change => change.id === id && (!level || change.level === level))})).filter(event => event.changes.length);
  }
  window.phigrosPresentation = {catalog, charts, timeline, rksTrend, historyEvent, appendHistory, meaningfulEvent, grade, isAp, isFc, grades, gradePresets, matchesGradePreset, applyGradePreset, constantRangeError, inConstantRange, scores, songHistory};
})();
