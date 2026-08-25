import type { AnalysisReport } from '../types';

/**
 * Render a self-contained HTML dashboard for an {@link AnalysisReport}. The
 * page pulls its Cytoscape/dagre bundles from the local server's `/vendor/*`
 * routes (no external CDN), so it still renders fully offline.
 */
export function renderDashboardHtml(result: AnalysisReport): string {
  const payload = JSON.stringify(result).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ArchLens — ${escapeHtml(result.workspaceKind)} workspace</title>
<style>${STYLES}</style>
</head>
<body>
<header class="topbar">
  <div class="brand"><span class="logo">◈</span> ArchLens</div>
  <div class="subtitle">Monorepo &amp; Micro-Frontend Architecture Analytics</div>
</header>
<main id="app" class="container">
  <div id="meta" class="meta"></div>
  <div id="stats" class="stats"></div>

  <section class="canvas-wrap">
    <div class="canvas-toolbar">
      <div class="legend">
        <span class="lg"><i class="dot app"></i>Application</span>
        <span class="lg"><i class="dot lib"></i>Library</span>
        <span class="lg"><i class="dot cyc"></i>In cycle</span>
        <span class="lg"><i class="edge-cyc"></i>Circular edge</span>
      </div>
      <div class="canvas-controls">
        <button id="btn-layout" title="Toggle layout">Layout: Dagre</button>
        <button id="btn-zoom-in" title="Zoom in">+</button>
        <button id="btn-zoom-out" title="Zoom out">−</button>
        <button id="btn-fit" title="Fit to screen">Fit</button>
        <button id="btn-reset" title="Reset view">Reset</button>
      </div>
    </div>
    <div id="cy-stage" class="canvas-stage">
      <div id="cy"></div>
      <aside id="inspector" class="inspector" aria-hidden="true">
        <button id="inspector-close" class="inspector-close" title="Close">×</button>
        <div id="inspector-body"></div>
      </aside>
    </div>
  </section>

  <div id="cycles"></div>
  <div id="edges"></div>
  <div class="footer" id="footer"></div>

  <div id="modal-overlay" class="modal-overlay" aria-hidden="true">
    <div class="modal" role="dialog" aria-modal="true">
      <button id="modal-close" class="modal-close" title="Close">×</button>
      <div id="modal-body"></div>
    </div>
  </div>
</main>
<script src="/vendor/cytoscape.min.js"></script>
<script src="/vendor/dagre.min.js"></script>
<script src="/vendor/cytoscape-dagre.js"></script>
<script>window.__ARCHLENS__ = ${payload};</script>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STYLES = `
:root{color-scheme:dark;--bg:#0b0f19;--panel:#141a2a;--panel-2:#1b2438;--line:#26304a;--txt:#e6ebf5;--muted:#8a97b4;--accent:#6d8bff;--accent-2:#3ddc97;--warn:#ffb454;--danger:#ff6b6b}
*{box-sizing:border-box}
body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial;background:var(--bg);color:var(--txt)}
.topbar{display:flex;align-items:baseline;gap:16px;padding:18px 28px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#111726,#0b0f19)}
.brand{font-size:20px;font-weight:700;letter-spacing:.3px}
.logo{color:var(--accent)}
.subtitle{color:var(--muted);font-size:13px}
.container{max-width:1180px;margin:0 auto;padding:28px}
.meta{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:24px}
.chip{background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:6px 14px;font-size:13px;color:var(--muted)}
.chip b{color:var(--txt)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin-bottom:28px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.stat .n{font-size:28px;font-weight:700}
.stat .l{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.6px;margin-top:4px}
.stat.alert .n{color:var(--danger)}
h2{font-size:15px;text-transform:uppercase;letter-spacing:.8px;color:var(--muted);margin:28px 0 14px;border-bottom:1px solid var(--line);padding-bottom:8px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px 18px;transition:border-color .15s,transform .15s}
.card:hover{border-color:var(--accent);transform:translateY(-2px)}
.card.cyclic{border-color:var(--danger)}
.card h3{margin:0 0 6px;font-size:16px;display:flex;align-items:center;gap:8px}
.card .path{color:var(--muted);font-size:12px;font-family:ui-monospace,Menlo,Consolas,monospace;word-break:break-all}
.badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.badge{font-size:11px;padding:3px 9px;border-radius:6px;border:1px solid var(--line);background:var(--panel-2);color:var(--muted)}
.badge.app{color:#0b0f19;background:var(--accent);border-color:var(--accent)}
.badge.library{color:#0b0f19;background:var(--accent-2);border-color:var(--accent-2)}
.badge.ts{color:var(--accent)}
.metrics{display:flex;flex-wrap:wrap;gap:14px;margin-top:12px;font-size:12px;color:var(--muted)}
.metrics b{color:var(--txt)}
.tags{margin-top:10px;display:flex;flex-wrap:wrap;gap:6px}
.tag{font-size:11px;color:var(--muted);background:transparent;border:1px dashed var(--line);border-radius:6px;padding:2px 8px}
.cyc{background:var(--panel);border:1px solid var(--danger);border-radius:12px;padding:14px 16px;margin-bottom:12px}
.cyc .sev{font-size:11px;text-transform:uppercase;letter-spacing:.6px;padding:2px 8px;border-radius:6px;color:#0b0f19;font-weight:700}
.sev.low{background:#8a97b4}.sev.medium{background:var(--warn)}.sev.high{background:#ff8f4d}.sev.critical{background:var(--danger)}
.cyc .path-chain{margin-top:8px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;color:var(--txt)}
.edges{width:100%;border-collapse:collapse;font-size:13px}
.edges th,.edges td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line)}
.edges th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
.edges td.mono{font-family:ui-monospace,Menlo,Consolas,monospace}
.edges tr.circular td{color:var(--danger)}
.pill{font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.empty{color:var(--muted);text-align:center;padding:30px 0}
.footer{color:var(--muted);font-size:12px;text-align:center;margin-top:32px}
.canvas-wrap{position:relative;margin:8px 0 8px;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:radial-gradient(1200px 400px at 30% -10%,#141b2e,#0b0f19)}
.canvas-toolbar{position:relative;z-index:6;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--line);background:rgba(11,15,25,.92);flex-wrap:wrap}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:var(--muted)}
.legend .lg{display:flex;align-items:center;gap:6px}
.legend .dot{width:12px;height:12px;border-radius:50%;display:inline-block}
.legend .dot.app{background:var(--accent)}
.legend .dot.lib{background:var(--accent-2)}
.legend .dot.cyc{background:var(--danger);box-shadow:0 0 8px 2px rgba(255,45,120,.8)}
.legend .edge-cyc{width:22px;height:0;border-top:3px dotted #ff2d78;display:inline-block}
.canvas-controls{display:flex;gap:8px}
.canvas-controls button{background:var(--panel-2);color:var(--txt);border:1px solid var(--line);border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;transition:border-color .15s,background .15s}
.canvas-controls button:hover{border-color:var(--accent);background:#222c44}
#cy{width:100%;height:560px;display:block}
.canvas-stage{position:relative}
.inspector{position:absolute;top:0;right:0;height:100%;width:360px;max-width:88%;z-index:5;background:linear-gradient(180deg,#141a2a,#0f1422);border-left:1px solid var(--line);box-shadow:-14px 0 40px rgba(0,0,0,.45);transform:translateX(100%);transition:transform .25s ease;overflow-y:auto;padding:20px 20px 28px}
.inspector.open{transform:translateX(0)}
.inspector-close{position:absolute;top:12px;right:12px;background:transparent;border:none;color:var(--muted);font-size:22px;line-height:1;cursor:pointer}
.inspector-close:hover{color:var(--txt)}
.insp-title{font-size:18px;font-weight:700;margin:0 32px 4px 0;word-break:break-all}
.insp-sub{color:var(--muted);font-size:12px;font-family:ui-monospace,Menlo,Consolas,monospace;word-break:break-all;margin-bottom:14px}
.insp-badges{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px}
.insp-metrics{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px}
.insp-metrics .m{background:var(--panel-2);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.insp-metrics .m .mn{font-size:20px;font-weight:700}
.insp-metrics .m .ml{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;margin-top:2px}
.insp-warn{background:rgba(255,45,120,.12);border:1px solid var(--danger);color:#ffb3cc;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:16px}
.insp-h{font-size:12px;text-transform:uppercase;letter-spacing:.6px;color:var(--muted);margin:16px 0 8px}
.insp-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.insp-list li{background:var(--panel-2);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px}
.insp-list li .spec{color:var(--accent);font-family:ui-monospace,Menlo,Consolas,monospace}
.insp-list li .file{color:var(--muted);font-family:ui-monospace,Menlo,Consolas,monospace;word-break:break-all;display:block;margin-top:3px}
.insp-list li .k{float:right;font-size:10px;color:var(--muted);border:1px solid var(--line);border-radius:5px;padding:1px 6px}
.insp-empty{color:var(--muted);font-size:13px}
.ai-btn{width:100%;margin:4px 0 16px;padding:11px 14px;border:none;border-radius:10px;cursor:pointer;font-size:14px;font-weight:700;color:#0b0f19;background:linear-gradient(90deg,#6d8bff,#3ddc97);transition:filter .15s,transform .15s}
.ai-btn:hover{filter:brightness(1.08);transform:translateY(-1px)}
.modal-overlay{position:fixed;inset:0;background:rgba(4,7,14,.72);backdrop-filter:blur(3px);display:none;align-items:flex-start;justify-content:center;z-index:100;padding:40px 16px;overflow-y:auto}
.modal-overlay.open{display:flex}
.modal{position:relative;width:820px;max-width:100%;background:linear-gradient(180deg,#141a2a,#0f1422);border:1px solid var(--line);border-radius:16px;padding:24px 26px 30px;box-shadow:0 30px 80px rgba(0,0,0,.6)}
.modal-close{position:absolute;top:14px;right:16px;background:transparent;border:none;color:var(--muted);font-size:24px;line-height:1;cursor:pointer}
.modal-close:hover{color:var(--txt)}
.modal-head{display:flex;align-items:center;gap:12px;margin:0 30px 6px 0}
.modal-head h2{margin:0;font-size:20px}
.modal-head .prov{font-size:11px;text-transform:uppercase;letter-spacing:.6px;background:var(--panel-2);border:1px solid var(--line);color:var(--accent);border-radius:6px;padding:3px 9px;font-weight:700}
.modal-cycle{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px;color:var(--txt);margin-bottom:16px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.modal-cycle .sev{font-size:10px;text-transform:uppercase;letter-spacing:.5px;padding:2px 8px;border-radius:6px;color:#0b0f19;font-weight:700}
.modal h3{font-size:12px;text-transform:uppercase;letter-spacing:.7px;color:var(--muted);margin:20px 0 8px;border-bottom:1px solid var(--line);padding-bottom:6px}
.modal .rc{font-size:14px;line-height:1.55;color:var(--txt);margin:0}
.steps{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:10px}
.steps li{font-size:14px;line-height:1.5}
.steps li b{display:block;color:var(--txt)}
.steps li span{color:var(--muted);font-size:13px}
.modal-summary{margin-top:18px;padding:12px 14px;background:rgba(109,139,255,.1);border:1px solid var(--accent);border-radius:10px;font-size:13px;color:#c8d3ff}
.diff{border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-bottom:12px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px}
.diff-file{background:var(--panel-2);color:var(--muted);padding:7px 12px;border-bottom:1px solid var(--line);font-size:12px}
.diff .line{display:flex;gap:8px;padding:3px 12px;white-space:pre-wrap;word-break:break-all}
.diff .line .g{width:10px;flex:none;color:var(--muted);user-select:none}
.diff .line.del{background:rgba(255,45,120,.10)}
.diff .line.del .g{color:var(--danger)}
.diff .line.add{background:rgba(61,220,151,.10)}
.diff .line.add .g{color:var(--accent-2)}
.tok-kw{color:#ff8fd0}
.tok-str{color:#8be9a5}
.modal-loading{display:flex;flex-direction:column;align-items:center;gap:16px;padding:50px 0;color:var(--muted)}
.spinner{width:34px;height:34px;border:3px solid var(--line);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.modal-error{padding:30px 0;text-align:center;color:var(--danger)}
`;

const CLIENT_SCRIPT = `
(function(){
  var data = window.__ARCHLENS__;
  var nodes = data.nodes || [];
  var edges = data.edges || [];
  var cycles = data.circularDependencies || [];
  var metrics = data.metrics || {};
  var imports = data.imports || [];

  var cyclicNodes = {};
  var sevByNode = {};
  cycles.forEach(function(c){ (c.cycle||[]).forEach(function(id){ cyclicNodes[id]=true; sevByNode[id]=c.severity; }); });
  var nodeById = {};
  nodes.forEach(function(n){ nodeById[n.id]=n; });

  function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
  function $(id){return document.getElementById(id);}
  function el(tag, cls, html){var e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;}
  function badge(v){var c=v==='application'?'badge app':(v==='library'?'badge library':(v==='typescript'?'badge ts':'badge'));return '<span class="'+c+'">'+esc(v)+'</span>';}

  // --- Meta chips ---
  var meta = $('meta');
  meta.appendChild(el('span','chip','Workspace: <b>'+esc(data.workspaceKind)+'</b>'));
  meta.appendChild(el('span','chip','Root: <b>'+esc(data.workspaceRoot)+'</b>'));
  meta.appendChild(el('span','chip','Generated: <b>'+esc(new Date(data.generatedAt).toLocaleString())+'</b>'));
  meta.appendChild(el('span','chip','v<b>'+esc(data.toolVersion)+'</b>'));

  // --- Stat cards ---
  var stats = $('stats');
  [['Projects',metrics.projectCount,false],['Dependencies',metrics.edgeCount,false],
   ['Circular Deps',metrics.circularDependencyCount,(metrics.circularDependencyCount||0)>0],
   ['Max Depth',metrics.maxDependencyDepth,false],['Avg Fan-out',metrics.averageFanOut,false]
  ].forEach(function(s){
    var c=el('div', s[2]?'stat alert':'stat');
    c.appendChild(el('div','n', s[1]==null?'0':String(s[1])));
    c.appendChild(el('div','l', s[0]));
    stats.appendChild(c);
  });

  // --- Circular dependencies section ---
  var cycSec = $('cycles');
  cycSec.appendChild(el('h2', null, 'Circular Dependencies'));
  if(!cycles.length){
    cycSec.appendChild(el('div','empty','No circular dependencies detected.'));
  } else {
    cycles.forEach(function(c){
      var box = el('div','cyc');
      var head = el('div',null,'');
      head.appendChild(el('span','sev '+esc(c.severity), esc(c.severity)));
      box.appendChild(head);
      box.appendChild(el('div','path-chain', (c.cycle||[]).map(esc).join(' \u2192 ')+' \u2192 '+esc((c.cycle||[])[0]||'')));
      box.appendChild(el('div','metrics','<span>members: <b>'+(c.cycle||[]).length+'</b></span><span>edges: <b>'+(c.edges||[]).length+'</b></span>'));
      cycSec.appendChild(box);
    });
  }

  // --- Dependency edges table ---
  var edgeSec = $('edges');
  edgeSec.appendChild(el('h2', null, 'Dependency Edges'));
  if(!edges.length){
    edgeSec.appendChild(el('div','empty','No cross-project dependencies found.'));
  } else {
    var table = el('table','edges');
    table.innerHTML = '<thead><tr><th>Source</th><th>Target</th><th>Kind</th><th>Weight</th><th>Cycle</th></tr></thead>';
    var tbody = el('tbody');
    edges.forEach(function(e){
      var tr = el('tr', e.circular?'circular':null);
      tr.innerHTML = '<td class="mono">'+esc(e.source)+'</td><td class="mono">'+esc(e.target)+'</td><td>'+esc(e.kind)+'</td><td>'+e.weight+'</td><td>'+(e.circular?'\u26a0':'')+'</td>';
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    edgeSec.appendChild(table);
  }

  $('footer').textContent = 'ArchLens Phase 1 \u2014 analysis \u00b7 '+new Date().toLocaleString();

  // --- Cytoscape canvas ---
  if(typeof cytoscape === 'undefined'){
    $('cy').innerHTML = '<div class="empty" style="padding:90px 0">Graph engine (Cytoscape) failed to load.</div>';
    return;
  }
  var hasDagre = (typeof cytoscapeDagre !== 'undefined');
  if(hasDagre){ try{ cytoscape.use(cytoscapeDagre); }catch(e){ hasDagre=false; } }

  var elements = [];
  nodes.forEach(function(n){
    elements.push({ data:{ id:n.id, label:n.project.name, type:n.project.type, cyclic:cyclicNodes[n.id]?1:0, degree:(n.inDegree+n.outDegree) } });
  });
  edges.forEach(function(e){
    elements.push({ data:{ id:e.id, source:e.source, target:e.target, weight:e.weight, circular:e.circular?1:0, kind:e.kind } });
  });

  var animate = nodes.length <= 80;
  var layoutName = hasDagre ? 'dagre' : 'cose';
  function makeLayout(name){
    if(name === 'dagre'){
      return { name:'dagre', rankDir:'LR', nodeSep:40, rankSep:95, edgeSep:15, animate:animate, animationDuration:400, fit:true, padding:34 };
    }
    return { name:'cose', animate:animate, animationDuration:600, fit:true, padding:34,
      nodeRepulsion:function(){return 12000;}, idealEdgeLength:function(){return 95;}, edgeElasticity:function(){return 120;} };
  }

  var cy = cytoscape({
    container: $('cy'),
    elements: elements,
    wheelSensitivity: 0.2,
    minZoom: 0.15,
    maxZoom: 3,
    style: [
      { selector:'node', style:{
        'label':'data(label)','color':'#e6ebf5','font-size':11,
        'font-family':'ui-sans-serif, system-ui, Segoe UI, Roboto',
        'text-valign':'center','text-halign':'center','text-wrap':'wrap','text-max-width':110,
        'text-outline-width':2,'text-outline-color':'#0b0f19',
        'background-color':'#8a97b4','border-width':2,'border-color':'#26304a',
        'width':'mapData(degree,0,10,36,82)','height':'mapData(degree,0,10,36,82)',
        'transition-property':'opacity, border-color, background-color','transition-duration':'150ms'
      }},
      { selector:'node[type="application"]', style:{ 'background-color':'#6d8bff' } },
      { selector:'node[type="library"]', style:{ 'background-color':'#3ddc97' } },
      { selector:'node[cyclic=1]', style:{
        'background-color':'#ff6b6b','border-color':'#ff2d78','border-width':5,
        'underlay-color':'#ff2d78','underlay-opacity':0.35,'underlay-padding':10
      }},
      { selector:'edge', style:{
        'width':'mapData(weight,1,6,2,7)','line-color':'#41507a','target-arrow-color':'#41507a',
        'target-arrow-shape':'triangle','arrow-scale':1.1,'curve-style':'bezier','opacity':0.9,
        'transition-property':'opacity, line-color, width','transition-duration':'150ms'
      }},
      { selector:'edge[circular=1]', style:{
        'line-color':'#ff2d78','target-arrow-color':'#ff2d78','width':'mapData(weight,1,6,3,9)',
        'line-style':'dashed','line-dash-pattern':[6,4]
      }},
      { selector:'.dim', style:{ 'opacity':0.12 } },
      { selector:'node.dim', style:{ 'opacity':0.12,'underlay-opacity':0 } },
      { selector:'node.hl', style:{ 'border-color':'#6d8bff','border-width':4 } },
      { selector:'edge.hl', style:{ 'line-color':'#6d8bff','target-arrow-color':'#6d8bff','opacity':1 } }
    ],
    layout: makeLayout(layoutName)
  });

  // Marching-ants animation for circular edges.
  var circularEdges = cy.edges('[circular=1]');
  if(circularEdges.length){
    var dash = 0;
    setInterval(function(){ dash=(dash+1)%20; circularEdges.style('line-dash-offset', -dash); }, 60);
  }

  // --- Blast radius focus + inspector ---
  var selectedId = null;

  function clearFocus(){
    cy.elements().removeClass('dim hl');
    closeInspector();
    selectedId = null;
  }

  function focusNode(id){
    var node = cy.getElementById(id);
    if(node.empty()) return;
    cy.elements().addClass('dim');
    node.closedNeighborhood().removeClass('dim');
    cy.elements().removeClass('hl');
    node.addClass('hl');
    node.connectedEdges().addClass('hl');
    openInspector(id);
    selectedId = id;
  }

  cy.on('tap','node', function(evt){ focusNode(evt.target.id()); });
  cy.on('tap', function(evt){ if(evt.target === cy){ clearFocus(); } });

  function cycleOf(id){
    for(var i=0;i<cycles.length;i++){ if((cycles[i].cycle||[]).indexOf(id)>=0) return cycles[i]; }
    return null;
  }
  function neighborIds(id, dir){
    var node = cy.getElementById(id);
    var col = dir==='in' ? node.incomers('node') : node.outgoers('node');
    return col.map(function(n){ return n.id(); });
  }
  function listIds(ids){
    if(!ids.length) return '<div class="insp-empty">None</div>';
    return '<ul class="insp-list">'+ids.map(function(x){ return '<li class="mono">'+esc(x)+'</li>'; }).join('')+'</ul>';
  }

  function openInspector(id){
    var n = nodeById[id]; if(!n) return;
    var p = n.project;
    var sev = sevByNode[id];
    var cyc = cycleOf(id);
    var out = imports.filter(function(im){ return im.fromProjectId === id; });

    var html = '';
    html += '<div class="insp-title">'+esc(p.name)+'</div>';
    html += '<div class="insp-sub">'+esc(p.rootRelative)+'</div>';
    html += '<div class="insp-badges">'+badge(p.type)+badge(p.language)+(p.version?('<span class="badge">v'+esc(p.version)+'</span>'):'')+'</div>';
    if(sev && cyc){
      html += '<div class="insp-warn">\u26a0 Part of a <b>'+esc(sev)+'</b> circular dependency:<br>'+(cyc.cycle||[]).map(esc).join(' \u2192 ')+' \u2192 '+esc((cyc.cycle||[])[0]||'')+'</div>';
      html += '<button id="ai-refactor-btn" class="ai-btn" data-component="'+cyc.componentId+'">\u2728 Auto-Refactor with AI</button>';
    }
    html += '<div class="insp-metrics">'+
      '<div class="m"><div class="mn">'+n.instability+'</div><div class="ml">Instability</div></div>'+
      '<div class="m"><div class="mn">'+n.impact+'</div><div class="ml">Blast Impact</div></div>'+
      '<div class="m"><div class="mn">'+n.inDegree+'</div><div class="ml">Fan-in</div></div>'+
      '<div class="m"><div class="mn">'+n.outDegree+'</div><div class="ml">Fan-out</div></div>'+
    '</div>';

    html += '<div class="insp-h">Upstream dependents (fan-in)</div>'+listIds(neighborIds(id,'in'));
    html += '<div class="insp-h">Downstream consumers (fan-out)</div>'+listIds(neighborIds(id,'out'));

    html += '<div class="insp-h">Imported files (AST)</div>';
    if(!out.length){
      html += '<div class="insp-empty">No cross-project imports.</div>';
    } else {
      html += '<ul class="insp-list">'+out.map(function(im){
        return '<li><span class="k">'+esc(im.importKind)+(im.typeOnly?' · type':'')+'</span><span class="spec">'+esc(im.specifier)+'</span> \u2192 <b>'+esc(im.toProjectId)+'</b><span class="file">'+esc(im.sourceFile)+'</span></li>';
      }).join('')+'</ul>';
    }

    $('inspector-body').innerHTML = html;
    var insp = $('inspector');
    insp.classList.add('open');
    insp.setAttribute('aria-hidden','false');
    var aiBtn = document.getElementById('ai-refactor-btn');
    if(aiBtn){ aiBtn.onclick = function(){ requestRefactor(parseInt(aiBtn.getAttribute('data-component'),10)); }; }
  }

  function closeInspector(){
    var insp = $('inspector');
    insp.classList.remove('open');
    insp.setAttribute('aria-hidden','true');
  }

  $('inspector-close').onclick = clearFocus;

  // --- Canvas controls ---
  function zoomBy(factor){
    var c = { x: cy.width()/2, y: cy.height()/2 };
    cy.zoom({ level: cy.zoom()*factor, renderedPosition: c });
  }
  $('btn-zoom-in').onclick = function(){ zoomBy(1.2); };
  $('btn-zoom-out').onclick = function(){ zoomBy(0.8); };
  $('btn-fit').onclick = function(){ cy.fit(undefined, 40); };
  $('btn-reset').onclick = function(){ clearFocus(); cy.layout(makeLayout(layoutName)).run(); };

  var layoutBtn = $('btn-layout');
  if(!hasDagre){ layoutName='cose'; }
  layoutBtn.textContent = 'Layout: '+(layoutName==='dagre'?'Dagre':'Cose');
  layoutBtn.onclick = function(){
    layoutName = layoutName==='dagre' ? 'cose' : 'dagre';
    if(layoutName==='dagre' && !hasDagre){ layoutName='cose'; }
    layoutBtn.textContent = 'Layout: '+(layoutName==='dagre'?'Dagre':'Cose');
    cy.layout(makeLayout(layoutName)).run();
  };

  // --- AI refactor modal ---
  var aiStatus = { provider:'heuristic', model:'deterministic-heuristic' };
  fetch('/api/ai/status').then(function(r){ return r.json(); }).then(function(s){ if(s) aiStatus = s; }).catch(function(){});
  function providerLabel(){
    return aiStatus.provider==='heuristic' ? 'heuristic engine' : (aiStatus.provider+' ('+aiStatus.model+')');
  }

  var overlay = $('modal-overlay');
  var modalBody = $('modal-body');
  function openModal(){ overlay.classList.add('open'); overlay.setAttribute('aria-hidden','false'); }
  function closeModal(){ overlay.classList.remove('open'); overlay.setAttribute('aria-hidden','true'); }
  $('modal-close').onclick = closeModal;
  overlay.onclick = function(e){ if(e.target === overlay) closeModal(); };
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') closeModal(); });

  function hl(line){
    var e = esc(line);
    e = e.replace(/(['"])(.*?)\\1/g, '<span class="tok-str">$1$2$1</span>');
    e = e.replace(/\\b(import|export|from|const|let|var|require|type|default|as|interface)\\b/g, '<span class="tok-kw">$1</span>');
    return e;
  }
  function renderDiff(d){
    var rows = '';
    String(d.before).split('\\n').forEach(function(l){ rows += '<div class="line del"><span class="g">-</span><span>'+hl(l)+'</span></div>'; });
    String(d.after).split('\\n').forEach(function(l){ rows += '<div class="line add"><span class="g">+</span><span>'+hl(l)+'</span></div>'; });
    return '<div class="diff"><div class="diff-file">'+esc(d.file)+'</div>'+rows+'</div>';
  }
  function renderSuggestion(s){
    var html = '';
    html += '<div class="modal-head"><span class="prov">'+esc(s.provider)+'</span><h2>Auto-Refactor Proposal</h2></div>';
    html += '<div class="modal-cycle">'+(s.cycle||[]).map(esc).join(' \u2192 ')+' \u2192 '+esc((s.cycle||[])[0]||'')+' <span class="sev '+esc(s.severity)+'">'+esc(s.severity)+'</span></div>';
    html += '<h3>Root Cause</h3><p class="rc">'+esc(s.rootCause)+'</p>';
    html += '<h3>Breaking Point</h3><p class="rc">'+esc(s.breakingPoint)+'</p>';
    html += '<h3>Proposed Structural Fix</h3><ol class="steps">'+(s.steps||[]).map(function(st){ return '<li><b>'+esc(st.title)+'</b><span>'+esc(st.detail)+'</span></li>'; }).join('')+'</ol>';
    html += '<h3>Code Diff Preview</h3>';
    if(!(s.diffs||[]).length){
      html += '<div class="insp-empty">No import-level diffs — this cycle is formed via package.json dependencies rather than source imports.</div>';
    } else {
      html += (s.diffs||[]).map(renderDiff).join('');
    }
    html += '<div class="modal-summary">'+esc(s.summary)+'</div>';
    modalBody.innerHTML = html;
  }
  function requestRefactor(componentId){
    openModal();
    modalBody.innerHTML = '<div class="modal-loading"><div class="spinner"></div><div>Analyzing with '+esc(providerLabel())+'\u2026</div></div>';
    fetch('/api/ai/refactor', {
      method:'POST',
      headers:{ 'content-type':'application/json' },
      body: JSON.stringify({ componentId: componentId })
    }).then(function(r){
      if(!r.ok) throw new Error('HTTP '+r.status);
      return r.json();
    }).then(renderSuggestion).catch(function(err){
      modalBody.innerHTML = '<div class="modal-error">Refactor request failed: '+esc(err.message)+'</div>';
    });
  }
  window.__archlensRefactor = requestRefactor;
})();
`;
