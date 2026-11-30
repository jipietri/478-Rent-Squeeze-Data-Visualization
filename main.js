// The Rent Squeeze (D3 v7)
const css = n => getComputedStyle(document.querySelector('.viz-root')).getPropertyValue(n).trim();
const C = { up: css('--up'), down: css('--down'), focus: css('--focus'), muted: css('--muted'),
  grid: css('--grid'), axis: css('--axis'), ink: css('--text-primary'), ink2: css('--text-secondary') };
const fmtUSD = d3.format('$,.0f'), fmtK = d => '$' + Math.round(d / 1000) + 'k', fmtPct = d3.format('.0%'),
  fmtPct1 = d3.format('.1%'), fmtSgn = d3.format('+.0%'), fmtK1 = d => '$' + d3.format(',.1f')(d / 1000) + 'k';
const tip = d3.select('#tip');
function showTip(ev, html) {
  tip.html(html).style('opacity', 1);
  const w = tip.node().offsetWidth, h = tip.node().offsetHeight;
  const x = ev.clientX + 14 + w > innerWidth ? Math.max(4, ev.clientX - w - 14) : ev.clientX + 14;
  const y = ev.clientY + 14 + h > innerHeight ? ev.clientY - h - 10 : ev.clientY + 14;
  tip.style('left', x + 'px').style('top', y + 'px');
}
const hideTip = () => tip.style('opacity', 0);
// burden-share classes shared by the map (Ch.3) and the glyphs (Ch.4b)
const BURDEN_BINS = [.44, .48, .52, .56];
const BURDEN_RAMP = ['#cde2fb', '#86b6ef', '#3987e5', '#1c5cab', '#0d366b'];
const BURDEN_LABS = ['< 44%', '44–48%', '48–52%', '52–56%', '≥ 56%'];
const burdenColor = d3.scaleThreshold().domain(BURDEN_BINS).range(BURDEN_RAMP);
const JOBS = [
  { key: 'teacher', label: 'Elementary school teacher', short: 'Teacher' },
  { key: 'nurse', label: 'Registered nurse', short: 'Nurse' },
  { key: 'retail', label: 'Retail salesperson', short: 'Retail' },
  { key: 'software', label: 'Software developer', short: 'Software' },
  { key: 'all', label: 'Median worker, all jobs', short: 'All jobs' },
];
const needed = d => d.years.find(y => y.year === 2024).zori * 12 / 0.30;

// Linked selection: any chart can announce a metro; the others follow.
const state = { selected: '38060' }; // Phoenix by default
const bus = d3.dispatch('select');
function select(code, source) { if (!code || code === state.selected) return; state.selected = code; bus.call('select', source, code); }

Promise.all([
  d3.json('data/metros.json'), d3.json('data/burden_map.json'),
  d3.json('data/cbsa.json'), d3.json('data/states.json'),
  d3.json('data/wages.json'), d3.json('data/budget.json')
]).then(([metros, burden, cbsaTopo, stateTopo, wages, budgetData]) => {
  metros.forEach(d => { d.need = needed(d); d.wage = wages[d.cbsa] || {}; });
  const top50 = metros.filter(d => d.zillow_rank <= 50);
  top50.forEach(d => {
    const a = d.years.find(y => y.year === 2015), b = d.years.find(y => y.year === 2024);
    d.a = a; d.b = b;
    d.rentG = b.zori / a.zori - 1; d.incG = b.income / a.income - 1;
  });
  const byCode = new Map(metros.map(d => [d.cbsa, d]));
  hook(byCode.get('38060'));
  slope(top50);
  const scatterApi = scatter(top50);
  const mapApi = map(burden, cbsaTopo, stateTopo, code => select(code, 'map'));
  morph(top50, burden, cbsaTopo, stateTopo);
  jobs(metros, top50, byCode);
  budget(budgetData, byCode);
  closer(metros, byCode);
  dataTable(top50, burden);
  bus.on('select.scatter', code => scatterApi.select(code));
  bus.on('select.map', code => mapApi.render());
}).catch(err => {
  console.error(err);
  d3.select('.hero').append('p').attr('class', 'gap-msg').text('The data could not be loaded. Serve this folder over HTTP (for example python3 -m http.server) rather than opening the file directly.');
});

// ---------- Chapter 1: hook tiles ----------
function hook(phx) {
  const a = phx.years.find(y => y.year === 2015), b = phx.years.find(y => y.year === 2024);
  const tiles = [
    { lab: 'Typical asking rent, Phoenix', val: fmtUSD(b.zori) + '/mo', sub: `${fmtUSD(a.zori)} in 2015 · ${fmtSgn(b.zori / a.zori - 1)}` },
    { lab: 'Median renter household income', val: fmtK(b.income), sub: `${fmtK(a.income)} in 2015 · ${fmtSgn(b.income / a.income - 1)}` },
    { lab: 'Income needed for typical rent at 30%', val: fmtK(b.zori * 12 / 0.3), sub: 'rent × 12 ÷ 0.30' },
    { lab: 'Renters who are rent-burdened', val: fmtPct(b.burden), sub: `${fmtPct(a.burden)} in 2015` },
  ];
  d3.select('#hook-tiles').selectAll('.tile').data(tiles).join('div').attr('class', 'tile')
    .html(d => `<div class="lab">${d.lab}</div><div class="val">${d.val}</div><div class="sub">${d.sub}</div>`);
  d3.select('#hook-note').text('2024 values. Rent: Zillow ZORI annual average. Income and burden: ACS 1-year, Phoenix-Mesa-Chandler metro.');
}

// ---------- Chapter 2: slope chart ----------
function slope(data) {
  const W = 960, H = 560, m = { t: 36, r: 210, b: 24, l: 210 };
  const svg = d3.select('#slope').append('svg').attr('viewBox', [0, 0, W, H]);
  const ext = d3.extent(data.flatMap(d => [d.rentG, d.incG]));
  const y = d3.scaleLinear().domain([Math.floor(ext[0] * 10) / 10, Math.ceil(ext[1] * 10) / 10]).range([H - m.b, m.t]);
  const x0 = m.l, x1 = W - m.r;
  svg.append('g').attr('class', 'grid').selectAll('line').data(y.ticks(7)).join('line')
    .attr('x1', x0).attr('x2', x1).attr('y1', y).attr('y2', y);
  [[x0, 'end', -8, 'Rent growth (ZORI)'], [x1, 'start', 8, 'Renter income growth (ACS)']].forEach(([x, anc, dx, t]) => {
    svg.append('line').attr('x1', x).attr('x2', x).attr('y1', m.t - 6).attr('y2', H - m.b).attr('stroke', C.axis);
    svg.append('text').attr('x', x).attr('y', m.t - 18).attr('text-anchor', 'middle').attr('class', 'lbl strong').text(t);
  });
  svg.append('g').attr('class', 'axis').selectAll('text').data(y.ticks(7)).join('text')
    .attr('x', (x0 + x1) / 2).attr('y', d => y(d) - 3).attr('text-anchor', 'middle').text(d => '+' + fmtPct(d));
  const color = d => d.rentG > d.incG ? C.up : C.down;
  const named = new Set(['Phoenix', 'San Jose', 'San Francisco', 'Tampa', 'Providence', 'Boston', 'Las Vegas']);
  const g = svg.append('g');
  const lines = g.selectAll('g.m').data(data.sort((a, b) => named.has(a.short.split(',')[0]) - named.has(b.short.split(',')[0]))).join('g').attr('class', 'm');
  lines.append('line').attr('class', 'ln').attr('x1', x0).attr('x2', x1).attr('y1', d => y(d.rentG)).attr('y2', d => y(d.incG))
    .attr('stroke', color).attr('stroke-width', d => named.has(d.short.split(',')[0]) ? 2.5 : 1.25)
    .attr('stroke-opacity', d => named.has(d.short.split(',')[0]) ? 1 : .35);
  lines.selectAll('circle').data(d => [[x0, d.rentG, d], [x1, d.incG, d]]).join('circle')
    .attr('cx', d => d[0]).attr('cy', d => y(d[1])).attr('r', 3).attr('fill', d => color(d[2]))
    .attr('stroke', '#fcfcfb').attr('stroke-width', 1.5);
  // direct labels for named metros only (collision-avoided per side)
  const lab = (side) => {
    const key = side === 'L' ? 'rentG' : 'incG';
    const items = data.filter(d => named.has(d.short.split(',')[0])).map(d => ({ d, yy: y(d[key]) })).sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < items.length; i++) items[i].yy = Math.max(items[i].yy, items[i - 1].yy + 13);
    g.selectAll('text.' + side).data(items).join('text').attr('class', 'lbl ' + side)
      .attr('x', side === 'L' ? x0 - 10 : x1 + 10).attr('y', d => d.yy + 4).attr('text-anchor', side === 'L' ? 'end' : 'start')
      .text(d => `${d.d.short.split(',')[0]} ${fmtSgn(d.d[key])}`).attr('fill', C.ink);
  };
  lab('L'); lab('R');
  // hover layer: fat invisible hit lines
  lines.append('line').attr('x1', x0).attr('x2', x1).attr('y1', d => y(d.rentG)).attr('y2', d => y(d.incG))
    .attr('stroke', 'transparent').attr('stroke-width', 10).style('cursor', 'pointer')
    .on('mousemove', (ev, d) => {
      lines.select('.ln').attr('stroke-opacity', o => o === d ? 1 : .12).attr('stroke-width', o => o === d ? 3 : 1.25);
      showTip(ev, `<b>${d.name}</b><br><span class="r">Rent ${fmtUSD(d.a.zori)} → ${fmtUSD(d.b.zori)} (${fmtSgn(d.rentG)})<br>Renter income ${fmtK(d.a.income)} → ${fmtK(d.b.income)} (${fmtSgn(d.incG)})</span>`);
    })
    .on('mouseleave', () => {
      lines.select('.ln').attr('stroke-opacity', d => named.has(d.short.split(',')[0]) ? 1 : .35)
        .attr('stroke-width', d => named.has(d.short.split(',')[0]) ? 2.5 : 1.25);
      hideTip();
    });
  const nUp = data.filter(d => d.rentG > d.incG).length;
  d3.select('#slope-legend').html(
    `<span><i class="sw" style="background:${C.up}"></i>Rent outpaced income (${nUp} metros)</span>` +
    `<span><i class="sw" style="background:${C.down}"></i>Income kept pace or grew faster (${data.length - nUp})</span>` +
    `<span style="color:${C.muted}">2015 → 2024, nominal dollars · hover a line for values</span>`);
}

// ---------- Chapter 3: choropleth ----------
function map(burden, cbsaTopo, stateTopo, onSelect) {
  const W = 960, H = 580;
  const svg = d3.select('#map').append('svg').attr('viewBox', [0, 0, W, H]);
  const states = topojson.feature(stateTopo, Object.values(stateTopo.objects)[0]);
  const cbsas = topojson.feature(cbsaTopo, Object.values(cbsaTopo.objects)[0]);
  const proj = d3.geoIdentity().reflectY(true).fitSize([W, H - 10], states);
  const path = d3.geoPath(proj);
  const ramp = BURDEN_RAMP, color = burdenColor;
  svg.append('g').selectAll('path').data(states.features).join('path').attr('d', path)
    .attr('fill', '#f0efec').attr('stroke', '#fff').attr('stroke-width', 1);
  const metros = svg.append('g').selectAll('path').data(cbsas.features).join('path').attr('d', path)
    .attr('stroke', '#fcfcfb').attr('stroke-width', .6).style('cursor', 'pointer');
  const sel = svg.append('path').attr('fill', 'none').attr('stroke', C.focus).attr('stroke-width', 2.5).attr('pointer-events', 'none');
  let year = 2024;
  const val = f => (burden[f.properties.GEOID] || {})[year];
  function render() {
    d3.select('#year-label').text(year);
    d3.select('#gap-msg').attr('hidden', year === 2020 ? null : true);
    metros.transition().duration(300).attr('fill', f => { const v = val(f); return v == null ? '#e1e0d9' : color(v); });
    const f = cbsas.features.find(f => f.properties.GEOID === state.selected);
    sel.attr('d', f ? path(f) : null);
  }
  metros.on('mousemove', (ev, f) => {
    const b = burden[f.properties.GEOID] || {}, v = b[year];
    showTip(ev, `<b>${b.n || f.properties.NAME}</b><br><span class="r">${year}: ${v == null ? 'no estimate' : fmtPct1(v) + ' of renters burdened'}` +
      (b['2015'] != null && b['2024'] != null ? `<br>2015 → 2024: ${fmtPct(b['2015'])} → ${fmtPct(b['2024'])}` : '') + `<br>Click to follow this metro</span>`);
  }).on('mouseleave', hideTip)
    .on('click', (ev, f) => { onSelect(f.properties.GEOID); render(); });
  // keyboard access: arrow keys on the slider already work; let Enter on a focused metro select it

  d3.select('#year').on('input', e => { year = +e.target.value; render(); });
  render();
  const labs = BURDEN_LABS;
  d3.select('#map-legend').html('<span>Renters paying ≥ 30% of income:</span>' +
    ramp.map((c, i) => `<span><i class="sw" style="background:${c};height:12px;width:22px"></i>${labs[i]}</span>`).join('') +
    `<span><i class="sw" style="background:#e1e0d9;height:12px;width:22px"></i>No estimate</span>` +
    `<span><i class="sw" style="background:none;border:2.5px solid ${C.focus};height:12px;width:22px"></i>Selected</span>`);
  return { render };
}

// ---------- Chapter 4: connected scatterplot with scroll steps ----------
function scatter(data) {
  const W = 680, H = 560, m = { t: 20, r: 20, b: 46, l: 64 };
  const svg = d3.select('#scatter').append('svg').attr('viewBox', [0, 0, W, H]);
  const pts = d => d.years.filter(y => y.income && y.zori).map(y => ({ ...y, rentYr: y.zori * 12 }));
  data.forEach(d => d.pts = pts(d));
  const all = data.flatMap(d => d.pts);
  const x = d3.scaleLinear().domain([25000, d3.max(all, d => d.income) * 1.03]).nice().range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain([8000, d3.max(all, d => d.rentYr) * 1.03]).nice().range([H - m.b, m.t]);
  svg.append('g').attr('class', 'grid').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(6).tickSize(-(H - m.t - m.b)).tickFormat(''));
  svg.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickSize(-(W - m.l - m.r)).tickFormat(''));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(6).tickFormat(fmtK));
  svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickFormat(fmtK));
  svg.append('text').attr('class', 'lbl').attr('x', W - m.r).attr('y', H - 8).attr('text-anchor', 'end').text('Median renter household income (ACS) →');
  svg.append('text').attr('class', 'lbl').attr('transform', `translate(14,${m.t}) rotate(-90)`).attr('text-anchor', 'end').text('Typical asking rent per year (ZORI × 12) →');
  // 30% line: rent = 0.30 × income
  const [x0, x1] = x.domain();
  svg.append('line').attr('x1', x(x0)).attr('y1', y(.3 * x0)).attr('x2', x(x1)).attr('y2', y(.3 * x1))
    .attr('stroke', C.ink2).attr('stroke-dasharray', '6 4').attr('stroke-width', 1.5);
  svg.append('text').attr('class', 'lbl strong').attr('x', x(x1) - 4).attr('y', y(.3 * x1) + 16).attr('text-anchor', 'end').text('30% of income');
  svg.append('text').attr('class', 'lbl').attr('x', m.l + 8).attr('y', m.t + 12).text('Above the line: rent-burdened');
  svg.append('defs').selectAll('marker').data([['a-muted', '#c3c2b7'], ['a-focus', C.focus]]).join('marker')
    .attr('id', d => d[0]).attr('viewBox', '0 0 10 10').attr('refX', 6).attr('refY', 5).attr('markerWidth', 7).attr('markerHeight', 7).attr('orient', 'auto')
    .append('path').attr('d', 'M0,0L10,5L0,10z').attr('fill', d => d[1]);
  const line = d3.line().x(d => x(d.income)).y(d => y(d.rentYr));
  const g = svg.append('g');
  const paths = g.selectAll('g.p').data(data).join('g').attr('class', 'p');
  // solid where consecutive years exist; dotted bridge over the missing 2020 estimate
  paths.append('path').attr('class', 'solid').attr('fill', 'none')
    .attr('d', d => { const p = d.pts; return line(p.filter(q => q.year <= 2019)) + line(p.filter(q => q.year >= 2021)); });
  paths.append('path').attr('class', 'bridge').attr('fill', 'none').attr('stroke-dasharray', '2 3')
    .attr('d', d => line(d.pts.filter(q => q.year === 2019 || q.year === 2021)));
  paths.append('circle').attr('class', 'start').attr('r', 3).attr('cx', d => x(d.pts[0].income)).attr('cy', d => y(d.pts[0].rentYr));
  paths.append('path').attr('class', 'tail').attr('fill', 'none').attr('d', d => line(d.pts.slice(-2)));
  paths.append('text').attr('class', 'lbl strong nm').attr('x', d => x(d.pts.at(-1).income) + 6).attr('y', d => y(d.pts.at(-1).rentYr) - 6).text(d => d.short.split(',')[0]);
  paths.append('path').attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 10).attr('d', d => line(d.pts))
    .style('cursor', 'pointer')
    .on('mousemove', (ev, d) => { hover = d.cbsa; draw(); const a = d.pts[0], b = d.pts.at(-1);
      showTip(ev, `<b>${d.name}</b><br><span class="r">2015: rent ${fmtK(a.rentYr)}/yr · income ${fmtK(a.income)} (${fmtPct(a.rentYr / a.income)})<br>2024: rent ${fmtK(b.rentYr)}/yr · income ${fmtK(b.income)} (${fmtPct(b.rentYr / b.income)})</span>`); })
    .on('mouseleave', () => { hover = null; draw(); hideTip(); });
  const STEPS = [[], ['38060'], ['41860', '41940'], ['45300', '29820', '12060', '38060']];
  let step = 0, hover = null, picked = null;
  function draw() {
    const hi = new Set(hover ? [hover] : picked && step === 0 ? [picked] : STEPS[step]);
    paths.each(function (d) {
      const on = hi.has(d.cbsa), s = d3.select(this);
      s.selectAll('.solid,.bridge,.tail').attr('stroke', on ? C.focus : '#c3c2b7').attr('stroke-width', on ? 2.5 : 1.2).attr('stroke-opacity', on ? 1 : (hi.size ? .45 : .8));
      s.select('.tail').attr('marker-end', on ? 'url(#a-focus)' : 'url(#a-muted)');
      s.select('.start').attr('fill', on ? C.focus : '#c3c2b7').attr('opacity', on ? 1 : .6);
      s.select('.nm').attr('display', on ? null : 'none');
      if (on) s.raise();
    });
    // nudge end labels apart vertically
    const on = paths.filter(d => hi.has(d.cbsa)).data().map(d => ({ d, yy: y(d.pts.at(-1).rentYr) - 6 })).sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < on.length; i++) on[i].yy = Math.max(on[i].yy, on[i - 1].yy + 13);
    on.forEach(o => paths.filter(d => d === o.d).select('.nm').attr('y', o.yy).attr('x', x(o.d.pts.at(-1).income) + 10));
  }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { step = +e.target.dataset.step; d3.selectAll('.step').classed('active', function () { return this === e.target; }); draw(); }
  }), { rootMargin: '-45% 0px -45% 0px' });
  document.querySelectorAll('#ch-traj .step').forEach(el => io.observe(el));
  d3.select('#ch-traj .step').classed('active', true);
  draw();
  return { select(code) { picked = data.some(d => d.cbsa === code) ? code : null; draw(); }, setStep(s) { step = s; d3.selectAll('.step').classed('active', function () { return +this.dataset.step === s; }); draw(); } };
}

// ---------- Chapter 4b: trajectory glyphs morph from income–rent space to the map ----------
function morph(data, burden, cbsaTopo, stateTopo) {
  const W = 960, H = 600, m = { t: 20, r: 24, b: 46, l: 70 };
  const svg = d3.select('#morph').append('svg').attr('viewBox', [0, 0, W, H])
    .attr('role', 'img').attr('aria-label', 'Each large metro as a trajectory, shown either in income–rent space or as a glyph on a U.S. map');
  const states = topojson.feature(stateTopo, Object.values(stateTopo.objects)[0]);
  const cbsas = topojson.feature(cbsaTopo, Object.values(cbsaTopo.objects)[0]);
  const proj = d3.geoIdentity().reflectY(true).fitExtent([[10, 10], [W - 10, H - 10]], states);
  const geo = d3.geoPath(proj);
  const centroid = new Map(cbsas.features.map(f => [f.properties.GEOID, geo.centroid(f)]));
  // scatter frame (same encoding as Chapter 4)
  data.forEach(d => { d.gp = d.years.filter(y => y.income && y.zori).map(y => ({ year: y.year, income: y.income, rentYr: y.zori * 12 })); });
  const all = data.flatMap(d => d.gp);
  const x = d3.scaleLinear().domain([25000, d3.max(all, d => d.income) * 1.03]).nice().range([m.l, W - m.r]);
  const y = d3.scaleLinear().domain([8000, d3.max(all, d => d.rentYr) * 1.03]).nice().range([H - m.b, m.t]);
  const K = 46; // glyph px per +100% growth
  const b24 = d => (burden[d.cbsa] || {})['2024'];
  const cls = d => BURDEN_BINS.filter(t => b24(d) >= t).length;

  const mapLayer = svg.append('g').attr('class', 'm-map').attr('opacity', 0);
  mapLayer.append('g').selectAll('path').data(states.features).join('path').attr('d', geo)
    .attr('fill', '#f0efec').attr('stroke', '#fff').attr('stroke-width', 1);
  const sctLayer = svg.append('g').attr('class', 'm-sct');
  sctLayer.append('g').attr('class', 'grid').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(6).tickSize(-(H - m.t - m.b)).tickFormat(''));
  sctLayer.append('g').attr('class', 'grid').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickSize(-(W - m.l - m.r)).tickFormat(''));
  sctLayer.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(6).tickFormat(fmtK));
  sctLayer.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(6).tickFormat(fmtK));
  sctLayer.append('text').attr('class', 'lbl').attr('x', W - m.r).attr('y', H - 8).attr('text-anchor', 'end').text('Median renter household income →');
  sctLayer.append('text').attr('class', 'lbl').attr('transform', `translate(16,${m.t}) rotate(-90)`).attr('text-anchor', 'end').text('Typical asking rent per year →');
  const [x0, x1] = x.domain();
  sctLayer.append('line').attr('x1', x(x0)).attr('y1', y(.3 * x0)).attr('x2', x(x1)).attr('y2', y(.3 * x1))
    .attr('stroke', C.ink2).attr('stroke-dasharray', '6 4').attr('stroke-width', 1.5);
  sctLayer.append('text').attr('class', 'lbl strong').attr('x', x(x1) - 4).attr('y', y(.3 * x1) + 16).attr('text-anchor', 'end').text('30% of income');

  svg.append('defs').selectAll('marker').data(BURDEN_RAMP.concat([C.focus])).join('marker')
    .attr('id', (c, i) => 'mk' + i).attr('viewBox', '0 0 10 10').attr('refX', 5).attr('refY', 5)
    .attr('markerWidth', 4).attr('markerHeight', 4).attr('orient', 'auto')
    .append('path').attr('d', 'M0,0L10,5L0,10z').attr('fill', c => c);

  const line = d3.line();
  const scatterPts = d => d.gp.map(p => [x(p.income), y(p.rentYr)]);
  function glyphPts(d) {
    const c = centroid.get(d.cbsa) || [x(d.gp.at(-1).income), y(d.gp.at(-1).rentYr)];
    const a = d.gp[0], pts = d.gp.map(p => [K * (p.income / a.income - 1), -K * (p.rentYr / a.rentYr - 1)]);
    const e = pts.at(-1), ox = c[0] - e[0] / 2, oy = c[1] - e[1] / 2; // centre the glyph on the metro
    return pts.map(p => [p[0] + ox, p[1] + oy]);
  }
  function tickPts(d) { // equal-growth reference from the glyph's start, same length as the glyph's income growth
    const g = glyphPts(d), s = g[0], len = Math.hypot(g.at(-1)[0] - s[0], g.at(-1)[1] - s[1]) * 0.9;
    return [s, [s[0] + len / Math.SQRT2, s[1] - len / Math.SQRT2]];
  }
  data.forEach(d => { d.sPts = scatterPts(d); d.gPts = glyphPts(d); d.cls = cls(d); });
  const order = data.slice().sort((a, b) => d3.ascending(a.gPts[0][0], b.gPts[0][0]));
  const delay = new Map(order.map((d, i) => [d.cbsa, i * 18]));
  const g = svg.append('g');
  const items = g.selectAll('g.mg').data(data).join('g').attr('class', 'mg');
  const ticks = items.append('path').attr('class', 'tick').attr('fill', 'none').attr('stroke', C.muted)
    .attr('stroke-width', 1.2).attr('opacity', 0).attr('d', d => line(tickPts(d)));
  const trails = items.append('path').attr('class', 'trail').attr('fill', 'none').attr('stroke-linecap', 'round').attr('stroke-linejoin', 'round')
    .attr('d', d => line(d.sPts));
  const hit = items.append('path').attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 12)
    .attr('d', d => line(d.sPts)).style('cursor', 'pointer');
  const labels = items.append('text').attr('class', 'lbl strong').attr('text-anchor', 'middle').attr('opacity', 0)
    .text(d => d.short.split(/[-,/]/)[0]);
  let mode = 'scatter';
  function style() {
    trails.attr('stroke', d => d.cbsa === state.selected ? C.focus : BURDEN_RAMP[d.cls])
      .attr('stroke-width', d => d.cbsa === state.selected ? 3 : 2)
      .attr('marker-end', d => `url(#mk${d.cbsa === state.selected ? 5 : d.cls})`);
    items.filter(d => d.cbsa === state.selected).raise();
    const LAB = new Set(['38060', '45300', '41860', '35620', '39300', '29820', '19100']);
    LAB.add(state.selected);
    labels.attr('x', d => d3.mean(d.gPts, p => p[0])).attr('y', d => d3.min(d.gPts, p => p[1]) - 6)
      .attr('opacity', d => mode === 'map' && LAB.has(d.cbsa) ? 1 : 0);
  }
  function setMode(next, animate = true) {
    mode = next;
    d3.selectAll('#morph-toggle button').attr('aria-pressed', function () { return this.dataset.mode === mode; });
    const T = d => animate ? d3.transition().duration(1400).delay(delay.get(d.cbsa) || 0).ease(d3.easeCubicInOut) : d3.transition().duration(0);
    const toMap = mode === 'map';
    mapLayer.transition().duration(animate ? 900 : 0).attr('opacity', toMap ? 1 : 0);
    sctLayer.transition().duration(animate ? 900 : 0).attr('opacity', toMap ? 0 : 1);
    trails.each(function (d) { d3.select(this).transition(T(d)).attr('d', line(toMap ? d.gPts : d.sPts)); });
    hit.attr('d', d => line(toMap ? d.gPts : d.sPts));
    ticks.transition().duration(animate ? 600 : 0).delay(toMap && animate ? 1600 : 0).attr('opacity', toMap ? 0.9 : 0);
    labels.interrupt();
    style();
    labels.attr('opacity', 0).transition().duration(400).delay(toMap && animate ? 1800 : 0)
      .attr('opacity', function (d) { return toMap && (['38060', '45300', '41860', '35620', '39300', '29820', '19100'].includes(d.cbsa) || d.cbsa === state.selected) ? 1 : 0; });
  }
  hit.on('mousemove', (ev, d) => {
    const a = d.gp[0], b = d.gp.at(-1), rg = b.rentYr / a.rentYr - 1, ig = b.income / a.income - 1;
    trails.attr('opacity', o => o === d ? 1 : 0.35);
    showTip(ev, `<b>${d.name}</b><br><span class="r">Rent ${fmtSgn(rg)} vs. renter income ${fmtSgn(ig)} (2015 → 2024)` +
      `<br>${rg > ig ? 'Rent outpaced income' : 'Income kept pace'}<br>${b24(d) != null ? fmtPct(b24(d)) + ' of renters burdened in 2024' : ''}</span>`);
  }).on('mouseleave', () => { trails.attr('opacity', 1); hideTip(); })
    .on('click', (ev, d) => select(d.cbsa, 'morph'));
  d3.selectAll('#morph-toggle button').on('click', function () { setMode(this.dataset.mode); });
  bus.on('select.morph', () => style());
  setMode('scatter', false);
  // play the morph once when the reader first reaches this chapter
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { io.disconnect(); setTimeout(() => { if (mode === 'scatter') setMode('map'); }, 700); }
  }), { threshold: 0.55 });
  io.observe(document.querySelector('#morph'));
  // legend with a worked glyph key
  d3.select('#morph-legend').html('<span>2024 renters burdened:</span>' +
    BURDEN_RAMP.map((c, i) => `<span><i class="sw" style="background:${c};height:4px;width:22px"></i>${BURDEN_LABS[i]}</span>`).join('') +
    `<span class="glyph-key"><svg width="62" height="34" aria-hidden="true"><path d="M6,30L30,6" stroke="${C.muted}" stroke-width="1.2"/><path d="M6,30L14,16L20,4" stroke="${C.up}" stroke-width="2" fill="none"/><path d="M6,30L24,22L40,16" stroke="${C.down}" stroke-width="2" fill="none"/></svg>Grey tick = equal growth. Steeper (red) = rent outpaced income; flatter (blue) = income kept pace. Arrow points to 2024.</span>`);
}

// ---------- Chapter 5: jobs vs. income needed ----------
function jobs(metros, top50, byCode) {
  const sorted = metros.slice().sort((a, b) => d3.ascending(a.short, b.short));
  const sel = d3.select('#jobs-metro');
  sel.selectAll('option').data(sorted).join('option').attr('value', d => d.cbsa).text(d => d.short);
  sel.property('value', state.selected).on('change', e => { select(e.target.value, 'jobs'); render(); renderGaps(); });
  const shown = new Set(JOBS.map(j => j.key));
  const chips = d3.select('#jobs-chips').selectAll('button').data(JOBS).join('button').attr('type', 'button')
    .attr('class', 'chip').text(j => j.short).attr('aria-pressed', true)
    .on('click', function (ev, j) {
      if (shown.has(j.key) && shown.size > 1) shown.delete(j.key); else shown.add(j.key);
      chips.attr('aria-pressed', j2 => shown.has(j2.key)); render();
    });
  const W = 960, rowH = 46, m = { t: 34, r: 150, b: 30, l: 200 };
  const svg = d3.select('#jobs').append('svg').attr('viewBox', [0, 0, W, m.t + rowH * JOBS.length + m.b]);
  const x = d3.scaleLinear().range([m.l, W - m.r]);
  const gx = svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${m.t + rowH * JOBS.length})`);
  const gGrid = svg.append('g').attr('class', 'grid');
  const gBars = svg.append('g');
  const ref = svg.append('g');
  ref.append('line').attr('class', 'refl').attr('stroke', C.ink).attr('stroke-width', 2).attr('stroke-dasharray', '6 4');
  ref.append('text').attr('class', 'lbl strong reft').attr('text-anchor', 'middle');
  function render() {
    const d = byCode.get(state.selected) || byCode.get('38060');
    sel.property('value', d.cbsa);
    const rows = JOBS.filter(j => shown.has(j.key)).map(j => ({ j, v: d.wage[j.key] }));
    const max = d3.max([d.need, ...rows.map(r => r.v || 0)]);
    x.domain([0, max * 1.05]).nice();
    const y = d3.scaleBand().domain(rows.map(r => r.j.key)).range([m.t, m.t + rowH * rows.length]).padding(0.28);
    const t = svg.transition().duration(600);
    svg.attr('viewBox', [0, 0, W, m.t + rowH * rows.length + m.b]);
    gx.attr('transform', `translate(0,${m.t + rowH * rows.length})`).transition(t).call(d3.axisBottom(x).ticks(6).tickFormat(fmtK));
    gGrid.selectAll('line').data(x.ticks(6)).join('line').attr('y1', m.t - 4).attr('y2', m.t + rowH * rows.length).transition(t).attr('x1', x).attr('x2', x);
    const row = gBars.selectAll('g.row').data(rows, r => r.j.key).join(enter => {
      const g = enter.append('g').attr('class', 'row').attr('transform', r => `translate(0,${y(r.j.key)})`);
      g.append('text').attr('class', 'lbl jl').attr('x', m.l - 10).attr('text-anchor', 'end');
      g.append('rect').attr('x', m.l).attr('width', 0).attr('rx', 3);
      g.append('text').attr('class', 'lbl vl');
      return g;
    });
    row.transition(t).attr('transform', r => `translate(0,${y(r.j.key)})`);
    row.select('.jl').attr('y', y.bandwidth() / 2 + 4).text(r => r.j.label).style('font-size', '13px').attr('fill', C.ink);
    row.select('rect').attr('height', y.bandwidth()).transition(t)
      .attr('width', r => r.v ? x(r.v) - m.l : 0).attr('fill', r => r.v >= d.need ? C.down : C.up);
    row.select('.vl').attr('y', y.bandwidth() / 2 + 4).transition(t).attr('x', r => (r.v ? x(r.v) : m.l) + 8)
      .text(r => r.v ? `${fmtK1(r.v)} · ${r.v >= d.need ? fmtK1(r.v - d.need) + ' to spare' : fmtK1(d.need - r.v) + ' short'}` : 'not published');
    ref.select('.refl').transition(t).attr('x1', x(d.need)).attr('x2', x(d.need)).attr('y1', m.t - 12).attr('y2', m.t + rowH * rows.length);
    ref.select('.reft').transition(t).attr('x', x(d.need)).attr('y', m.t - 18).text(`Needed for typical rent in ${d.short.split(',')[0]}: ${fmtK1(d.need)}`);
    ref.raise();
  }
  // ---- diverging gap chart across the top 49
  let gapJob = 'teacher';
  const segs = d3.select('#gap-job').selectAll('button').data(JOBS).join('button').attr('type', 'button')
    .text(j => j.short).on('click', (ev, j) => { gapJob = j.key; renderGaps(); });
  const G = { W: 960, row: 15, m: { t: 26, r: 40, b: 10, l: 190 } };
  const gsvg = d3.select('#gaps').append('svg').attr('viewBox', [0, 0, G.W, G.m.t + G.row * top50.length + G.m.b]);
  const gxs = d3.scaleLinear().range([G.m.l, G.W - G.m.r]);
  const gAxis = gsvg.append('g').attr('class', 'axis').attr('transform', `translate(0,${G.m.t - 6})`);
  const gZero = gsvg.append('line').attr('stroke', C.ink2).attr('y1', G.m.t - 6).attr('y2', G.m.t + G.row * top50.length);
  const gRows = gsvg.append('g');
  function renderGaps() {
    segs.attr('aria-pressed', j => j.key === gapJob);
    const rows = top50.filter(d => d.wage[gapJob]).map(d => ({ d, gap: d.wage[gapJob] - d.need })).sort((a, b) => d3.descending(a.gap, b.gap));
    const ext = d3.max(rows, r => Math.abs(r.gap));
    gxs.domain([-ext, ext]).nice();
    const t = gsvg.transition().duration(700);
    gsvg.attr('viewBox', [0, 0, G.W, G.m.t + G.row * rows.length + G.m.b]);
    gAxis.transition(t).call(d3.axisTop(gxs).ticks(8).tickFormat(v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmtK(Math.abs(v))));
    gZero.transition(t).attr('x1', gxs(0)).attr('x2', gxs(0)).attr('y2', G.m.t + G.row * rows.length);
    const yy = new Map(rows.map((r, i) => [r.d.cbsa, G.m.t + i * G.row]));
    const row = gRows.selectAll('g.gr').data(rows, r => r.d.cbsa).join(enter => {
      const g = enter.append('g').attr('class', 'gr').style('cursor', 'pointer').attr('transform', r => `translate(0,${yy.get(r.d.cbsa)})`);
      g.append('rect').attr('class', 'bg').attr('x', 0).attr('width', G.W).attr('height', G.row).attr('fill', 'transparent');
      g.append('text').attr('class', 'lbl').attr('x', G.m.l - 8).attr('y', G.row - 4).attr('text-anchor', 'end');
      g.append('rect').attr('class', 'bar').attr('y', 2).attr('height', G.row - 4).attr('x', gxs(0)).attr('width', 0);
      return g;
    }, update => update, exit => exit.remove());
    row.on('click', (ev, r) => { select(r.d.cbsa, 'gaps'); render(); renderGaps(); })
      .on('mousemove', (ev, r) => showTip(ev, `<b>${r.d.name}</b><br><span class="r">${JOBS.find(j => j.key === gapJob).label}: ${fmtUSD(r.d.wage[gapJob])}<br>Needed for typical rent: ${fmtUSD(r.d.need)}<br>${r.gap >= 0 ? fmtUSD(r.gap) + ' to spare' : fmtUSD(-r.gap) + ' short'}</span>`))
      .on('mouseleave', hideTip);
    row.transition(t).attr('transform', r => `translate(0,${yy.get(r.d.cbsa)})`);
    row.select('text').text(r => r.d.short).attr('fill', r => r.d.cbsa === state.selected ? C.focus : C.ink2)
      .style('font-weight', r => r.d.cbsa === state.selected ? 700 : 400);
    row.select('.bar').transition(t).attr('x', r => gxs(Math.min(0, r.gap))).attr('width', r => Math.abs(gxs(r.gap) - gxs(0)))
      .attr('fill', r => r.gap >= 0 ? C.down : C.up)
      .attr('stroke', r => r.d.cbsa === state.selected ? C.focus : 'none').attr('stroke-width', 2.5);
    const ok = rows.filter(r => r.gap >= 0).length, J = JOBS.find(j => j.key === gapJob);
    const lead = gapJob === 'all' ? 'The median worker across all jobs' : `A typical ${J.label.toLowerCase()}`;
    d3.select('#jobs-takeaway').html(`${lead} could rent a typical home without being burdened in <strong>${ok} of ${rows.length}</strong> of the largest markets. ` +
      ({ teacher: 'Teachers do best in the Midwest and Rust Belt and worst in Miami, San Diego, San Jose and New York.',
         nurse: 'Nurses clear the bar almost everywhere; Miami is among the few exceptions.',
         retail: 'A retail salesperson cannot afford the typical new lease in any of them, and in none of the 216 metros we cover.',
         software: 'Software developers can afford every one of them.',
         all: 'Even in the most affordable large markets, the median wage falls short of the income a typical new lease requires.' })[gapJob]);
  }
  bus.on('select.jobs', () => { render(); renderGaps(); });
  render(); renderGaps();
}

// ---------- Chapter 6: budget treemap ----------
function budget(B, byCode) {
  const W = 640, H = 420;
  const svg = d3.select('#treemap').append('svg').attr('viewBox', [0, 0, W, H]).attr('role', 'img')
    .attr('aria-label', 'Treemap of a one-adult household budget');
  const CAT = ['Housing', 'Transportation', 'Taxes', 'Other necessities', 'Health care', 'Food'];
  const col = { 'Housing': C.focus, 'Transportation': '#9e9c93', 'Taxes': '#b9b7ae', 'Other necessities': '#d3d1c8', 'Health care': '#c7c5bb', 'Food': '#e4e2da' };
  const Tmax = d3.max(B.metros, d => d.total);
  const layouts = B.metros.map(mt => {
    const s = Math.sqrt(mt.total / Tmax), w = W * s, h = H * s;
    const root = d3.hierarchy({ children: CAT.map(k => ({ k, v: mt.items[k] })) }).sum(d => d.v).sort((a, b) => b.value - a.value);
    d3.treemap().size([w, h]).paddingInner(2).round(true)(root);
    return new Map(root.leaves().map(l => [l.data.k, { x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, v: l.data.v }]));
  });
  const ghost = svg.append('rect').attr('fill', 'none').attr('stroke', C.axis).attr('stroke-dasharray', '4 3');
  const ghostLab = svg.append('text').attr('class', 'lbl').attr('text-anchor', 'end');
  const cells = svg.selectAll('g.cell').data(CAT).join('g').attr('class', 'cell');
  cells.append('rect').attr('fill', k => col[k]).attr('rx', 3);
  cells.append('text').attr('class', 'tm-k').attr('x', 8).attr('y', 18);
  cells.append('text').attr('class', 'tm-v').attr('x', 8).attr('y', 36);
  let cur = 0;
  function render(i, animate = true) {
    cur = i;
    d3.selectAll('#budget-toggle button').attr('aria-pressed', function () { return +this.dataset.i === i; });
    const L = layouts[i], mt = B.metros[i], other = B.metros[1 - i];
    const t = d3.transition().duration(animate ? 900 : 0).ease(d3.easeCubicInOut);
    const so = Math.sqrt(other.total / Tmax);
    ghost.transition(t).attr('x', 0).attr('y', 0).attr('width', W * so).attr('height', H * so);
    ghostLab.transition(t).attr('x', W * so - 6).attr('y', H * so - 6).text(`${other.name} total`);
    cells.transition(t).attr('transform', k => `translate(${L.get(k).x0},${L.get(k).y0})`);
    cells.select('rect').transition(t).attr('width', k => L.get(k).x1 - L.get(k).x0).attr('height', k => L.get(k).y1 - L.get(k).y0);
    cells.select('.tm-k').text(k => k).attr('fill', k => k === 'Housing' ? '#fff' : C.ink)
      .attr('opacity', k => (L.get(k).x1 - L.get(k).x0) > 70 && (L.get(k).y1 - L.get(k).y0) > 24 ? 1 : 0);
    cells.select('.tm-v').text(k => `${fmtUSD(L.get(k).v)} · ${fmtPct(L.get(k).v / mt.total)}`).attr('fill', k => k === 'Housing' ? '#fff' : C.ink2)
      .attr('opacity', k => (L.get(k).x1 - L.get(k).x0) > 90 && (L.get(k).y1 - L.get(k).y0) > 44 ? 1 : 0);
    cells.on('mousemove', (ev, k) => showTip(ev, `<b>${k}, ${mt.name}</b><br><span class="r">${fmtUSD(L.get(k).v)} a year (${fmtUSD(L.get(k).v / 12)}/mo)<br>${fmtPct(L.get(k).v / mt.total)} of the budget<br>${other.name}: ${fmtUSD(other.items[k])}</span>`))
      .on('mouseleave', hideTip);
    const md = byCode.get(mt.cbsa), wage = md.wage.all;
    d3.select('#budget-side').html(
      `<div class="big">${fmtUSD(mt.total)}<span>/yr</span></div><div class="cap">for one adult to live modestly in ${mt.name} (${fmtUSD(mt.total / 12)} a month)</div>` +
      `<div class="kv"><span>Housing</span><b>${fmtUSD(mt.items.Housing / 12)}/mo · ${fmtPct(mt.items.Housing / mt.total)}</b></div>` +
      `<div class="kv"><span>Median wage, all jobs (BLS)</span><b>${fmtUSD(wage)}</b></div>` +
      `<div class="kv"><span>Shortfall for the median worker</span><b style="color:${C.up}">${fmtUSD(mt.total - wage)}</b></div>` +
      `<p class="note">Housing takes about the same share in both metros (${fmtPct(B.metros[0].items.Housing / B.metros[0].total)} vs. ${fmtPct(B.metros[1].items.Housing / B.metros[1].total)}), but every category costs more in San Francisco, and taxes rise fastest. In both places the median worker earns less than a single adult’s basic budget.</p>`);
  }
  d3.selectAll('#budget-toggle button').on('click', function () { render(+this.dataset.i); });
  render(0, false);
}

// ---------- Chapter 7: pick your metro and job ----------
function closer(metros, byCode) {
  const sorted = metros.slice().sort((a, b) => d3.ascending(a.short, b.short));
  const ms = d3.select('#close-metro');
  ms.selectAll('option').data(sorted).join('option').attr('value', d => d.cbsa).text(d => d.short);
  ms.property('value', state.selected);
  const js = d3.select('#close-job');
  js.selectAll('option').data(JOBS.concat([{ key: 'custom', label: 'my own salary…' }])).join('option')
    .attr('value', j => j.key).text(j => j.key === 'all' ? 'a typical worker (median, all jobs)' : j.label.toLowerCase().replace('…', '…'));
  js.property('value', 'teacher');
  const sal = d3.select('#close-salary');
  const W = 960, H = 110, m = { l: 20, r: 20 };
  const svg = d3.select('#gauge').append('svg').attr('viewBox', [0, 0, W, H]);
  const x = d3.scaleLinear().range([m.l, W - m.r]);
  svg.append('rect').attr('class', 'track').attr('x', m.l).attr('y', 40).attr('width', W - m.l - m.r).attr('height', 22).attr('rx', 11).attr('fill', '#f0efec');
  const bar = svg.append('rect').attr('x', m.l).attr('y', 40).attr('height', 22).attr('rx', 11);
  const need = svg.append('line').attr('y1', 28).attr('y2', 74).attr('stroke', C.ink).attr('stroke-width', 2.5).attr('stroke-dasharray', '5 3');
  const needT = svg.append('text').attr('class', 'lbl strong').attr('y', 20);
  const wageT = svg.append('text').attr('class', 'lbl strong').attr('y', 94);
  function render() {
    const d = byCode.get(ms.property('value')), jk = js.property('value');
    d3.select('#custom-wrap').attr('hidden', jk === 'custom' ? null : true);
    const J = JOBS.find(j => j.key === jk);
    const wage = jk === 'custom' ? Math.max(0, +sal.property('value') || 0) : d.wage[jk];
    const rent = d.need * 0.30 / 12, city = d.short;
    let html = `<p class="q">To rent a typical home in <b>${city}</b> without being rent-burdened, you would need to earn about</p><div class="big">${fmtUSD(Math.round(d.need / 100) * 100)}<span> a year</span></div>`;
    if (wage == null) {
      html += `<p>BLS does not publish a median wage for this job in ${city}. Try another job or enter your own salary.</p>`;
    } else {
      const who = jk === 'custom' ? 'At your salary you' : jk === 'all' ? 'The median worker there earns ' + fmtUSD(wage) + ', so they' : `${/^[aeiou]/i.test(J.label) ? 'An' : 'A'} ${J.label.toLowerCase()} there typically earns ${fmtUSD(wage)}, so they`;
      const gap = wage - d.need, afford = wage * 0.30 / 12;
      const n = metros.filter(o => (jk === 'custom' ? wage : o.wage[jk]) >= o.need).length, nn = metros.filter(o => jk === 'custom' || o.wage[jk]).length;
      html += `<p class="verdict ${gap >= 0 ? 'ok' : 'short'}">${who} ${gap >= 0 ? `would have <b>${fmtUSD(gap)}</b> to spare` : `would fall <b>${fmtUSD(-gap)}</b> short`}.</p>` +
        `<p>30% of that income covers ${fmtUSD(afford)} a month in rent; the typical asking rent in 2024 was ${fmtUSD(rent)}. ` +
        `${jk === 'custom' ? 'That salary' : 'That job'} clears the bar in <b>${n} of ${nn}</b> metros we cover.</p>`;
    }
    d3.select('#close-answer').html(html);
    const max = Math.max(d.need, wage || 0) * 1.12;
    x.domain([0, max]);
    const t = svg.transition().duration(600);
    bar.transition(t).attr('width', wage ? Math.max(0, x(wage) - m.l) : 0).attr('fill', wage >= d.need ? C.down : C.up);
    need.transition(t).attr('x1', x(d.need)).attr('x2', x(d.need));
    needT.transition(t).attr('x', x(d.need)).attr('text-anchor', x(d.need) > W - 200 ? 'end' : 'middle').text(`Needed: ${fmtK1(d.need)}`);
    wageT.transition(t).attr('x', wage ? Math.min(x(wage), W - m.r) : m.l).attr('text-anchor', wage && x(wage) > W - 200 ? 'end' : 'middle')
      .text(wage ? `${jk === 'custom' ? 'You' : J.short}: ${fmtK1(wage)}` : '');
  }
  ms.on('change', () => { select(ms.property('value'), 'closer'); render(); });
  js.on('change', render); sal.on('input', render);
  bus.on('select.closer', code => { ms.property('value', code); render(); });
  render();
}

// ---------- Accessible table view ----------
function dataTable(top50, burden) {
  const cols = [
    ['Metro', d => d.short, d => d.short],
    ['Rent 2015', d => d.a.zori, d => fmtUSD(d.a.zori)], ['Rent 2024', d => d.b.zori, d => fmtUSD(d.b.zori)],
    ['Rent growth', d => d.rentG, d => fmtSgn(d.rentG)],
    ['Renter income 2015', d => d.a.income, d => fmtUSD(d.a.income)], ['Renter income 2024', d => d.b.income, d => fmtUSD(d.b.income)],
    ['Income growth', d => d.incG, d => fmtSgn(d.incG)],
    ['Burdened 2024', d => (burden[d.cbsa] || {})['2024'], d => fmtPct1((burden[d.cbsa] || {})['2024'])],
    ['Income needed 2024', d => d.need, d => fmtUSD(d.need)],
  ];
  let sortI = 3, asc = false;
  const table = d3.select('#data-table').append('table');
  const thead = table.append('thead').append('tr');
  const tbody = table.append('tbody');
  thead.selectAll('th').data(cols).join('th').attr('scope', 'col')
    .append('button').attr('type', 'button').text(c => c[0])
    .on('click', (ev, c) => { const i = cols.indexOf(c); asc = sortI === i ? !asc : i === 0; sortI = i; render(); });
  function render() {
    thead.selectAll('th').attr('aria-sort', (c, i) => i === sortI ? (asc ? 'ascending' : 'descending') : 'none');
    const rows = top50.slice().sort((a, b) => (asc ? d3.ascending : d3.descending)(cols[sortI][1](a), cols[sortI][1](b)));
    tbody.selectAll('tr').data(rows, d => d.cbsa).join('tr').order()
      .selectAll('td').data(d => cols.map(c => c[2](d))).join('td').text(v => v);
  }
  render();
}
