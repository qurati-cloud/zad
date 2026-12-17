// Table editing for the paper: merge, split, add/remove rows and columns, column width.
function grid(table) {
  const rows = [...table.rows]; const g = [];
  rows.forEach((tr, r) => {
    g[r] = g[r] || []; let c = 0;
    for (const td of tr.cells) {
      while (g[r][c]) c++;
      const cs = td.colSpan || 1, rs = td.rowSpan || 1;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) { g[r + i] = g[r + i] || []; g[r + i][c + j] = { td, r0: r, c0: c, rs, cs }; }
      c += cs;
    }
  });
  const ncols = Math.max(0, ...g.map((row) => row.length));
  return { rows, g, ncols };
}
const pos = (G, td) => { for (const row of G.g) for (const x of row || []) if (x && x.td === td) return x; return null; };
function newCell(like) { const td = document.createElement('td'); if (like) td.className = like.className.replace(/\blogo\b/, '').trim(); td.innerHTML = '&nbsp;'; return td; }
// put td into row r at grid column c (before the first cell that starts in that row further along)
function placeAt(G, r, c, td) {
  const tr = G.rows[r];
  const after = [...tr.cells].find((x) => { const p = pos(G, x); return p && p.r0 === r && p.c0 > c; });
  tr.insertBefore(td, after || null);
}
const contentOf = (td) => (td.textContent.trim() || td.querySelector('img') ? td.innerHTML : '');

function ensureCols(table, n) {
  let cg = table.querySelector(':scope > colgroup');
  if (!cg) { cg = document.createElement('colgroup'); table.prepend(cg); }
  while (cg.children.length < n) cg.appendChild(document.createElement('col'));
  while (cg.children.length > n) cg.lastElementChild.remove();
  const w = [...cg.children].map((c) => parseFloat(c.style.width) || 0);
  if (w.some((x) => !x)) [...cg.children].forEach((c) => (c.style.width = (100 / n).toFixed(2) + '%'));
  return cg;
}
function normalise(cg) {
  const cols = [...cg.children]; const sum = cols.reduce((a, c) => a + (parseFloat(c.style.width) || 0), 0) || 1;
  cols.forEach((c) => (c.style.width = ((parseFloat(c.style.width) || 0) * 100 / sum).toFixed(2) + '%'));
}

export const TABLE_ACTIONS = [
  ['mergeNext', 'دمج مع الخلية المجاورة'],
  ['mergeDown', 'دمج مع الخلية التي تحتها'],
  ['split', 'تقسيم الخلية المدموجة'],
  ['splitRows', 'تقسيم الخلية إلى خليتين فوق بعض'],
  ['rowAbove', 'إدراج صف فوق'],
  ['rowBelow', 'إدراج صف تحت'],
  ['delRow', 'حذف الصف'],
  ['colAfter', 'إدراج عمود'],
  ['delCol', 'حذف العمود'],
  ['wider', 'توسيع العمود'],
  ['narrower', 'تضييق العمود'],
];

export function tableAction(action, td) {
  const table = td.closest('table'); let G = grid(table); const p = pos(G, td);
  if (!p) return 'no';
  switch (action) {
    case 'mergeNext': {
      const n = G.g[p.r0][p.c0 + p.cs];
      if (!n || n.r0 !== p.r0 || n.rs !== p.rs) return 'لا توجد خلية مجاورة بنفس الارتفاع.';
      const c = contentOf(n.td); if (c) td.insertAdjacentHTML('beforeend', ' ' + c);
      td.colSpan = p.cs + n.cs; n.td.remove(); return 'ok';
    }
    case 'mergeDown': {
      const row = G.g[p.r0 + p.rs]; const n = row && row[p.c0];
      if (!n || n.c0 !== p.c0 || n.cs !== p.cs) return 'لا توجد خلية تحتها بنفس العرض.';
      const c = contentOf(n.td); if (c) td.insertAdjacentHTML('beforeend', '<br>' + c);
      td.rowSpan = p.rs + n.rs; n.td.remove(); return 'ok';
    }
    case 'split': {
      if (p.cs === 1 && p.rs === 1) return 'هذه الخلية غير مدموجة.';
      td.colSpan = 1; td.rowSpan = 1;
      for (let r = p.r0; r < p.r0 + p.rs; r++) {
        for (let c = p.c0; c < p.c0 + p.cs; c++) {
          if (r === p.r0 && c === p.c0) continue;
          G = grid(table); placeAt(G, r, c, newCell(td));
        }
      }
      return 'ok';
    }
    case 'splitRows': {
      // add a new row under this one where only this cell gets a new cell; the others stretch over it
      const r = p.r0 + p.rs - 1; const tr = document.createElement('tr');
      G.rows[r].after(tr);
      for (let c = 0; c < G.ncols;) {
        const x = G.g[r][c]; if (!x) { c++; continue; }
        if (x.td === td) { const n = newCell(td); n.colSpan = x.cs; tr.appendChild(n); }
        else if (x.c0 === c) x.td.rowSpan = x.rs + 1;
        c += x.cs;
      }
      return 'ok';
    }
    case 'rowAbove': case 'rowBelow': {
      const r = action === 'rowAbove' ? p.r0 : p.r0 + p.rs - 1;
      const tr = document.createElement('tr');
      if (action === 'rowAbove') G.rows[r].before(tr); else G.rows[r].after(tr);
      for (let c = 0; c < G.ncols;) {
        const x = G.g[r][c]; if (!x) { tr.appendChild(newCell()); c++; continue; }
        const spans = action === 'rowAbove' ? x.r0 < r : x.r0 + x.rs - 1 > r;
        if (spans) { if (x.c0 === c) x.td.rowSpan = x.rs + 1; }
        else { const n = newCell(x.td); n.colSpan = x.cs; tr.appendChild(n); }
        c += x.cs;
      }
      return 'ok';
    }
    case 'delRow': {
      if (G.rows.length <= 1) return 'لا يمكن حذف الصف الوحيد.';
      const r = p.r0;
      for (let c = 0; c < G.ncols;) {
        const x = G.g[r][c]; if (!x) { c++; continue; }
        if (x.c0 === c) {
          if (x.r0 < r) x.td.rowSpan = x.rs - 1;
          else if (x.rs > 1) { x.td.rowSpan = x.rs - 1; G.rows[r + 1].insertBefore(x.td, [...G.rows[r + 1].cells].find((y) => { const q = pos(G, y); return q && q.r0 === r + 1 && q.c0 > c; }) || null); }
        }
        c += x.cs;
      }
      G.rows[r].remove(); return 'ok';
    }
    case 'colAfter': {
      const c = p.c0 + p.cs - 1; const cg = ensureCols(table, G.ncols);
      const done = new Set();
      for (let r = 0; r < G.rows.length; r++) {
        const x = G.g[r][c]; if (!x) continue;
        if (x.c0 + x.cs - 1 > c) { if (!done.has(x.td)) { x.td.colSpan = x.cs + 1; done.add(x.td); } }
        else if (x.r0 === r) { const n = newCell(x.td); n.rowSpan = x.rs; x.td.after(n); }
      }
      const col = document.createElement('col'); col.style.width = (100 / (G.ncols + 1)).toFixed(2) + '%';
      cg.children[c].after(col); normalise(cg); return 'ok';
    }
    case 'delCol': {
      if (G.ncols <= 1) return 'لا يمكن حذف العمود الوحيد.';
      const c = p.c0; const cg = ensureCols(table, G.ncols); const done = new Set();
      for (let r = 0; r < G.rows.length; r++) {
        const x = G.g[r][c]; if (!x || done.has(x.td)) continue; done.add(x.td);
        if (x.cs > 1) x.td.colSpan = x.cs - 1; else x.td.remove();
      }
      cg.children[c].remove(); normalise(cg); return 'ok';
    }
    case 'wider': case 'narrower': {
      const cg = ensureCols(table, G.ncols); const cols = [...cg.children];
      const i = p.c0 + p.cs - 1; const step = action === 'wider' ? 4 : -4;
      const w = cols.map((c) => parseFloat(c.style.width));
      if (w[i] + step < 6) return 'العمود ضيّق جدًّا.';
      w[i] += step; const others = w.reduce((a, x, k) => a + (k === i ? 0 : x), 0);
      cols.forEach((c, k) => { c.style.width = (k === i ? w[k] : Math.max(4, w[k] - step * w[k] / others)).toFixed(2) + '%'; });
      normalise(cg); return 'ok';
    }
  }
  return 'no';
}
