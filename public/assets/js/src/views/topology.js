import { bag } from '../bag.js';

/**
 * Topologie globale (GET /api/topology) — graphe force type « neural »
 * (ressorts + répulsion), rendu canvas, style WharfMaster.
 */
export function install() {
  if (!bag.state.topoUi) {
    bag.state.topoUi = {
      expanded: new Set(['root']),
      includeStopped: true,
      scopeMine: false,
      selected: null,
      cam: { ox: 0, oy: 0, k: 1 },
      cam3: { yaw: 0.55, pitch: 0.42, dist: 780, target: { x: 0, y: 0, z: 0 } },
      camFitted: false,
      viewMode: '2d',
      positions: new Map(),
      filters: {
        stacks: true,
        orphans: true,
        networks: true,
        volumes: true,
        containers: true,
      },
      query: '',
    };
  }
  if (!bag.state.topoUi.filters) {
    bag.state.topoUi.filters = {
      stacks: true,
      orphans: true,
      networks: true,
      volumes: true,
      containers: true,
    };
  }
  if (typeof bag.state.topoUi.query !== 'string') bag.state.topoUi.query = '';
  if (!bag.state.topoUi.cam3) bag.state.topoUi.cam3 = { yaw: 0.55, pitch: 0.42, dist: 780, target: { x: 0, y: 0, z: 0 } };
  if (!bag.state.topoUi.cam3.target) bag.state.topoUi.cam3.target = { x: 0, y: 0, z: 0 };
  if (bag.state.topoUi.viewMode !== '3d') bag.state.topoUi.viewMode = bag.state.topoUi.viewMode || '2d';

  const PHYS = {
    springStrength: 0.045,
    membershipSpring: 0.028,
    friction: 0.88,
    centerPull: 0.00022,
    repelPad: 52,
    softRepel: 420, // portée répulsion douce (écarte les amas)
  };

  const MEMBERSHIP_KINDS = new Set(['stack_container', 'container_network', 'container_volume']);

  const TYPE_R = {
    root: 22,
    endpoint: 16,
    folder: 14,
    stack: 12,
    network: 12,
    volume: 11,
    container: 9,
  };

  const TYPE_COLOR = {
    root: '#3b82f6',
    endpoint: '#14b8a6',
    folder: '#64748b',
    stack: '#8b5cf6',
    network: '#0ea5e9',
    volume: '#f59e0b',
    container: '#22c55e',
  };

  bag.viewTopology = async function viewTopology() {
    const ui = bag.state.topoUi;
    const isAdmin = !!bag.isGlobalAdmin?.();
    if (!isAdmin) ui.scopeMine = false;
    bag.state.topoFsCleanup?.();
    bag.state.topoFsCleanup = null;
    bag.stopTopologySim?.();
    bag.root.innerHTML = bag.shell('Topologie', `
      ${bag.pageHeader('Topologie infra')}
      <p class="muted" style="margin:0 0 12px">
        Graphe force — <strong>plein</strong> = arborescence, <strong>pointillés</strong> = liens conteneur (stack / réseau / volume).
      </p>
      <div class="topo-fs-root" id="topo-fs-root">
        <div class="topo-global-toolbar">
          <div class="topo-view-switch" role="group" aria-label="Mode d’affichage">
            <button type="button" class="topo-view-btn ${ui.viewMode !== '3d' ? 'is-active' : ''}" data-topo-view="2d" aria-pressed="${ui.viewMode !== '3d'}">2D</button>
            <button type="button" class="topo-view-btn ${ui.viewMode === '3d' ? 'is-active' : ''}" data-topo-view="3d" aria-pressed="${ui.viewMode === '3d'}">3D</button>
          </div>
          ${isAdmin ? `<label class="topo-check"><input type="checkbox" id="topo-scope-mine" ${ui.scopeMine ? 'checked' : ''}> Scope personnel</label>` : ''}
          <button type="button" class="btn btn-sm" id="topo-expand-all">Tout déplier</button>
          <button type="button" class="btn btn-sm" id="topo-collapse">Replier</button>
          <button type="button" class="btn btn-sm" id="topo-fit">Recadrer</button>
          <button type="button" class="btn btn-sm" id="topo-fullscreen" aria-pressed="false" title="Plein écran (Échap pour quitter)">Plein écran</button>
          <span class="muted mono" id="topo-meta" style="font-size:12px;margin-left:auto"></span>
        </div>
        <div class="topo-filter-bar" id="topo-filters">
          <input type="search" class="topo-filter-search" id="topo-query" placeholder="Filtrer par nom…" value="${bag.esc(ui.query || '')}" autocomplete="off">
          <div class="topo-filter-chips" role="group" aria-label="Types visibles">
            ${[
              ['stacks', 'Stacks', TYPE_COLOR.stack],
              ['orphans', 'Hors stack', TYPE_COLOR.container],
              ['networks', 'Réseaux', TYPE_COLOR.network],
              ['volumes', 'Volumes', TYPE_COLOR.volume],
              ['containers', 'Conteneurs', '#16a34a'],
            ].map(([key, label, color]) => `
              <label class="topo-filter-chip ${ui.filters[key] ? 'is-on' : ''}" style="--chip:${color}">
                <input type="checkbox" data-topo-filter="${key}" ${ui.filters[key] ? 'checked' : ''}>
                <span>${label}</span>
              </label>`).join('')}
          </div>
          <button type="button" class="btn btn-sm topo-fs-exit" id="topo-fullscreen-exit" hidden>Quitter plein écran</button>
        </div>
        <div class="topo-global-layout">
          <div class="topo-global-stage" id="topo-stage">
            <div class="muted" style="padding:24px">Chargement du graphe…</div>
          </div>
          <aside class="topo-global-side" id="topo-side">
            <div class="muted">Sélectionnez un nœud</div>
          </aside>
        </div>
      </div>
    `, { subtitle: 'Graphe neuronal multi-nœuds' });

    document.getElementById('refresh')?.addEventListener('click', () => bag.viewTopology());
    bag.bindPageHelp?.();

    const load = async () => {
      ui.scopeMine = isAdmin && !!document.getElementById('topo-scope-mine')?.checked;
      const stage = document.getElementById('topo-stage');
      const meta = document.getElementById('topo-meta');
      if (stage) stage.innerHTML = `<div class="muted" style="padding:24px">Chargement…</div>`;
      try {
        const data = await bag.Api.topology({
          scope: ui.scopeMine ? 'mine' : undefined,
        });
        bag.state.topoData = data;
        ui.camFitted = false;
        if (meta) {
          meta.textContent = `${(data.endpoints || []).length} nœuds · ${(data.stacks || []).length} stacks · ${(data.networks || []).length} réseaux · ${(data.volumes || []).length} vol · ${(data.containers || []).length} ctr`;
        }
        bag.renderTopologyGraph(data);
      } catch (err) {
        if (stage) stage.innerHTML = `<div class="error-box">${bag.esc(err.message || 'Topologie indisponible')}</div>`;
      }
    };

    document.getElementById('topo-scope-mine')?.addEventListener('change', load);
    document.getElementById('topo-expand-all')?.addEventListener('click', () => {
      const d = bag.state.topoData;
      if (!d) return;
      const next = new Set(['root']);
      (d.endpoints || []).forEach((e) => {
        const eid = `e:${e.id}`;
        next.add(eid);
        next.add(`sf:${eid}`);
        next.add(`nf:${eid}`);
        next.add(`vf:${eid}`);
        next.add(`of:${eid}`);
      });
      (d.stacks || []).forEach((s) => next.add(`s:${s.id}`));
      (d.networks || []).forEach((n) => next.add(`n:${n.id}`));
      (d.volumes || []).forEach((v) => {
        if (v?.id) next.add(v.id);
        else if (v?.name != null && v?.endpointId != null) next.add(`v:${v.endpointId}:${v.name}`);
      });
      ui.expanded = next;
      ui.positions = new Map(); // reseeder large, évite l’amas des positions repliées
      ui.camFitted = false;
      bag.renderTopologyGraph(d);
    });
    document.getElementById('topo-collapse')?.addEventListener('click', () => {
      ui.expanded = new Set(['root']);
      const d = bag.state.topoData;
      if (d) bag.renderTopologyGraph(d);
    });
    document.getElementById('topo-fit')?.addEventListener('click', () => {
      bag.fitTopologyCamera?.({ force: true });
      bag.state.topoWake?.({ redrawOnly: true });
    });

    const fsRoot = document.getElementById('topo-fs-root');
    const fsBtn = document.getElementById('topo-fullscreen');
    const fsExitBtn = document.getElementById('topo-fullscreen-exit');
    const topoIsFullscreen = () => !!(
      (fsRoot && document.fullscreenElement === fsRoot)
      || fsRoot?.classList.contains('is-fs-fallback')
    );
    const syncTopoFullscreenUi = () => {
      const on = topoIsFullscreen();
      fsRoot?.classList.toggle('is-fs-active', on);
      if (fsBtn) {
        fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        fsBtn.hidden = on;
      }
      if (fsExitBtn) {
        fsExitBtn.hidden = !on;
      }
      // Laisser le layout se recalculer puis resize canvas
      requestAnimationFrame(() => {
        bag.state.topoResizeHandler?.();
        window.dispatchEvent(new Event('resize'));
        bag.state.topoWake?.({ redrawOnly: true });
      });
    };
    const exitTopoFullscreen = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
      } catch { /* ignore */ }
      fsRoot?.classList.remove('is-fs-fallback');
      syncTopoFullscreenUi();
    };
    const enterTopoFullscreen = async () => {
      if (!fsRoot) return;
      try {
        if (fsRoot.requestFullscreen) {
          await fsRoot.requestFullscreen();
        } else {
          fsRoot.classList.add('is-fs-fallback');
        }
      } catch {
        fsRoot.classList.add('is-fs-fallback');
      }
      syncTopoFullscreenUi();
    };
    fsBtn?.addEventListener('click', () => {
      if (topoIsFullscreen()) exitTopoFullscreen();
      else enterTopoFullscreen();
    });
    fsExitBtn?.addEventListener('click', () => exitTopoFullscreen());
    const onFsChange = () => {
      if (!document.fullscreenElement) fsRoot?.classList.remove('is-fs-fallback');
      syncTopoFullscreenUi();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    const onFsKey = (ev) => {
      if (ev.key === 'Escape' && fsRoot?.classList.contains('is-fs-fallback')) {
        exitTopoFullscreen();
      }
    };
    document.addEventListener('keydown', onFsKey);
    // Nettoyage si on quitte la vue (re-render shell)
    bag.state.topoFsCleanup = () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('keydown', onFsKey);
      if (document.fullscreenElement === fsRoot) {
        document.exitFullscreen?.().catch(() => {});
      }
      fsRoot?.classList.remove('is-fs-fallback');
    };

    document.querySelectorAll('[data-topo-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-topo-view') === '3d' ? '3d' : '2d';
        if (ui.viewMode === mode) return;
        ui.viewMode = mode;
        ui.camFitted = false;
        // Reset Z en passant 2D↔3D pour éviter un nuage plat hérité
        if (mode === '3d') {
          ui.positions.forEach((p, id) => {
            ui.positions.set(id, { x: p.x, y: p.y, z: undefined });
          });
        } else {
          ui.positions.forEach((p, id) => {
            ui.positions.set(id, { x: p.x, y: p.y, z: 0 });
          });
        }
        document.querySelectorAll('[data-topo-view]').forEach((b) => {
          const on = b.getAttribute('data-topo-view') === mode;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const d = bag.state.topoData;
        if (d) bag.renderTopologyGraph(d);
      });
    });

    const applyLocalFilters = () => {
      const d = bag.state.topoData;
      if (d) bag.renderTopologyGraph(d);
    };
    document.querySelectorAll('[data-topo-filter]').forEach((el) => {
      el.addEventListener('change', () => {
        const key = el.getAttribute('data-topo-filter');
        if (!key || !(key in ui.filters)) return;
        ui.filters[key] = !!el.checked;
        el.closest('.topo-filter-chip')?.classList.toggle('is-on', ui.filters[key]);
        applyLocalFilters();
      });
    });
    let qTimer = 0;
    document.getElementById('topo-query')?.addEventListener('input', (ev) => {
      const val = String(ev.target?.value || '');
      clearTimeout(qTimer);
      qTimer = setTimeout(() => {
        ui.query = val;
        applyLocalFilters();
      }, 120);
    });

    await load();
  };

  bag.buildTopologyGraphModel = function buildTopologyGraphModel(data) {
    const ui = bag.state.topoUi;
    const f = ui.filters || {};
    const q = String(ui.query || '').trim().toLowerCase();
    const matchQ = (name) => !q || String(name || '').toLowerCase().includes(q);
    const endpoints = Array.isArray(data?.endpoints) ? data.endpoints : [];
    const stacks = Array.isArray(data?.stacks) ? data.stacks : [];
    const networks = Array.isArray(data?.networks) ? data.networks : [];
    const volumes = Array.isArray(data?.volumes) ? data.volumes : [];
    const containers = Array.isArray(data?.containers) ? data.containers : [];
    const linksRaw = Array.isArray(data?.links) ? data.links : [];

    const stacksByEp = new Map();
    stacks.forEach((s) => {
      const eid = Number(s.endpointId);
      if (!stacksByEp.has(eid)) stacksByEp.set(eid, []);
      stacksByEp.get(eid).push(s);
    });
    const netsByEp = new Map();
    networks.forEach((n) => {
      const eid = Number(n.endpointId);
      if (!netsByEp.has(eid)) netsByEp.set(eid, []);
      netsByEp.get(eid).push(n);
    });
    const volsByEp = new Map();
    volumes.forEach((v) => {
      const eid = Number(v.endpointId);
      if (!volsByEp.has(eid)) volsByEp.set(eid, []);
      volsByEp.get(eid).push(v);
    });
    const ctrByStack = new Map();
    const ctrByNet = new Map();
    const ctrByVol = new Map();
    const orphanByEp = new Map();
    containers.forEach((c) => {
      let inStack = false;
      if (c.stackName) {
        const st = stacks.find((s) => Number(s.endpointId) === Number(c.endpointId) && s.name === c.stackName);
        if (st) {
          const key = `s:${st.id}`;
          if (!ctrByStack.has(key)) ctrByStack.set(key, []);
          ctrByStack.get(key).push(c);
          inStack = true;
        }
      }
      if (!inStack) {
        const eid = Number(c.endpointId);
        if (!orphanByEp.has(eid)) orphanByEp.set(eid, []);
        orphanByEp.get(eid).push(c);
      }
      (c.networks || []).forEach((cn) => {
        if (!cn?.id) return;
        const key = `n:${cn.id}`;
        if (!ctrByNet.has(key)) ctrByNet.set(key, []);
        ctrByNet.get(key).push(c);
      });
    });
    linksRaw.forEach((l) => {
      if (l?.type !== 'container_volume') return;
      const vid = String(l.to || '');
      const cid = String(l.from || '');
      if (!vid.startsWith('v:') || !cid.startsWith('c:')) return;
      if (!ctrByVol.has(vid)) ctrByVol.set(vid, []);
      const c = containers.find((x) => `c:${x.id}` === cid);
      if (c) ctrByVol.get(vid).push({ ...c, _mountDest: l.destination || '', _mountRw: l.rw !== false });
    });

    const nodes = [];
    const edges = [];
    const addNode = (n) => { nodes.push(n); };
    const addEdge = (from, to, kind) => { edges.push({ from, to, kind }); };

    addNode({
      id: 'root',
      type: 'root',
      label: 'Infra',
      sub: `${endpoints.length} nœud${endpoints.length > 1 ? 's' : ''}`,
      expandable: endpoints.length > 0,
      childCount: endpoints.length,
    });

    if (ui.expanded.has('root')) {
      endpoints.forEach((e) => {
        const eid = `e:${e.id}`;
        const showContainers = f.containers !== false;
        const childStacks = (f.stacks === false ? [] : (stacksByEp.get(Number(e.id)) || [])).filter((s) => {
          if (matchQ(s.name)) return true;
          if (!q || !showContainers) return !q;
          return (ctrByStack.get(`s:${s.id}`) || []).some((c) => matchQ(c.name));
        });
        const childNets = (f.networks === false ? [] : (netsByEp.get(Number(e.id)) || [])).filter((n) => {
          if (matchQ(n.name)) return true;
          if (!q || !showContainers) return !q;
          return (ctrByNet.get(`n:${n.id}`) || []).some((c) => matchQ(c.name));
        });
        const childVols = (f.volumes === false ? [] : (volsByEp.get(Number(e.id)) || [])).filter((v) => {
          if (matchQ(v.name)) return true;
          if (!q || !showContainers) return !q;
          const vid = v.id || `v:${e.id}:${v.name}`;
          return (ctrByVol.get(vid) || []).some((c) => matchQ(c.name));
        });
        const orphans = (f.orphans === false || !showContainers
          ? []
          : (orphanByEp.get(Number(e.id)) || [])).filter((c) => matchQ(c.name));
        const folderCount = (childStacks.length ? 1 : 0)
          + (childNets.length ? 1 : 0)
          + (childVols.length ? 1 : 0)
          + (orphans.length ? 1 : 0);
        // Garder le nœud si son nom matche, ou s’il a encore des enfants filtrés
        if (q && !matchQ(e.name) && folderCount === 0) return;
        addNode({
          id: eid,
          type: 'endpoint',
          label: e.name || `nœud ${e.id}`,
          sub: `${e.kind || 'local'} · ${e.status === 1 ? 'up' : 'down'}`,
          status: e.status,
          raw: e,
          expandable: folderCount > 0,
          childCount: folderCount,
          parent: 'root',
        });
        addEdge('root', eid, 'root_endpoint');

        if (ui.expanded.has(eid)) {
          const sfid = `sf:${eid}`;
          const nfid = `nf:${eid}`;
          const vfid = `vf:${eid}`;
          const ofid = `of:${eid}`;
          if (childStacks.length) {
            addNode({
              id: sfid,
              type: 'folder',
              label: 'Stacks',
              sub: `${childStacks.length}`,
              expandable: true,
              childCount: childStacks.length,
              parent: eid,
            });
            addEdge(eid, sfid, 'endpoint_stack');
          }
          if (orphans.length) {
            addNode({
              id: ofid,
              type: 'folder',
              label: 'Hors stack',
              sub: `${orphans.length}`,
              expandable: true,
              childCount: orphans.length,
              parent: eid,
            });
            addEdge(eid, ofid, 'endpoint_orphan');
          }
          if (childNets.length) {
            addNode({
              id: nfid,
              type: 'folder',
              label: 'Réseaux',
              sub: `${childNets.length}`,
              expandable: true,
              childCount: childNets.length,
              parent: eid,
            });
            addEdge(eid, nfid, 'endpoint_network');
          }
          if (childVols.length) {
            addNode({
              id: vfid,
              type: 'folder',
              label: 'Volumes',
              sub: `${childVols.length}`,
              expandable: true,
              childCount: childVols.length,
              parent: eid,
            });
            addEdge(eid, vfid, 'endpoint_volume');
          }

          if (ui.expanded.has(ofid) && showContainers) {
            orphans.forEach((c) => {
              const cid = `c:${c.id}`;
              if (!nodes.some((n) => n.id === cid)) {
                addNode({
                  id: cid,
                  type: 'container',
                  label: c.name,
                  sub: `${c.state || '—'}`,
                  raw: c,
                  expandable: false,
                  childCount: 0,
                  parent: ofid,
                });
              }
              addEdge(ofid, cid, 'orphan_container');
            });
          }

          if (ui.expanded.has(sfid)) {
            childStacks.forEach((s) => {
              const sid = `s:${s.id}`;
              const kids = showContainers
                ? (ctrByStack.get(sid) || []).filter((c) => matchQ(c.name) || matchQ(s.name))
                : [];
              addNode({
                id: sid,
                type: 'stack',
                label: s.name,
                sub: `${(ctrByStack.get(sid) || []).length} ctr`,
                raw: s,
                expandable: showContainers && kids.length > 0,
                childCount: kids.length,
                parent: sfid,
              });
              addEdge(sfid, sid, 'endpoint_stack');
              if (ui.expanded.has(sid) && showContainers) {
                kids.forEach((c) => {
                  const cid = `c:${c.id}`;
                  if (!nodes.some((n) => n.id === cid)) {
                    addNode({
                      id: cid,
                      type: 'container',
                      label: c.name,
                      sub: `${c.state || '—'}`,
                      raw: c,
                      expandable: false,
                      childCount: 0,
                      parent: sid,
                    });
                  }
                  addEdge(sid, cid, 'stack_container');
                });
              }
            });
          }

          if (ui.expanded.has(nfid)) {
            childNets.forEach((n) => {
              const nid = `n:${n.id}`;
              const kids = showContainers
                ? (ctrByNet.get(nid) || []).filter((c) => matchQ(c.name) || matchQ(n.name))
                : [];
              addNode({
                id: nid,
                type: 'network',
                label: n.name,
                sub: n.driver || 'net',
                raw: n,
                expandable: showContainers && kids.length > 0,
                childCount: kids.length,
                parent: nfid,
              });
              addEdge(nfid, nid, 'endpoint_network');
              if (ui.expanded.has(nid) && showContainers) {
                kids.forEach((c) => {
                  const cid = `c:${c.id}`;
                  if (!nodes.some((x) => x.id === cid)) {
                    addNode({
                      id: cid,
                      type: 'container',
                      label: c.name,
                      sub: `${c.state || '—'}`,
                      raw: c,
                      expandable: false,
                      childCount: 0,
                      parent: nid,
                    });
                  }
                  addEdge(nid, cid, 'container_network');
                });
              }
            });
          }

          if (ui.expanded.has(vfid)) {
            childVols.forEach((v) => {
              const vid = v.id || `v:${e.id}:${v.name}`;
              const kids = showContainers
                ? (ctrByVol.get(vid) || []).filter((c) => matchQ(c.name) || matchQ(v.name))
                : [];
              addNode({
                id: vid,
                type: 'volume',
                label: v.name,
                sub: v.driver || 'local',
                raw: v,
                expandable: showContainers && kids.length > 0,
                childCount: kids.length,
                parent: vfid,
              });
              addEdge(vfid, vid, 'endpoint_volume');
              if (ui.expanded.has(vid) && showContainers) {
                kids.forEach((c) => {
                  const cid = `c:${c.id}`;
                  if (!nodes.some((x) => x.id === cid)) {
                    addNode({
                      id: cid,
                      type: 'container',
                      label: c.name,
                      sub: c._mountDest ? `→ ${c._mountDest}` : `${c.state || '—'}`,
                      raw: c,
                      expandable: false,
                      childCount: 0,
                      parent: vid,
                    });
                  }
                  addEdge(cid, vid, 'container_volume');
                });
              }
            });
          }

          // Liens métier entre nœuds déjà visibles (sans devoir déplier réseau/volume)
          const visibleIds = new Set(nodes.map((n) => n.id));
          const hasKind = (a, b, kind) => edges.some(
            (e2) => e2.kind === kind
              && ((e2.from === a && e2.to === b) || (e2.from === b && e2.to === a)),
          );
          const volIdFor = (c, name) => {
            if (!name) return null;
            const exact = `v:${c.endpointId}:${name}`;
            if (visibleIds.has(exact)) return exact;
            // fallback si l’id volume diffère légèrement
            for (const id of visibleIds) {
              if (id.startsWith('v:') && id.endsWith(`:${name}`)) return id;
            }
            return exact;
          };
          linksRaw.forEach((l) => {
            if (l?.type !== 'container_volume') return;
            const from = String(l.from || '');
            const to = String(l.to || '');
            if (visibleIds.has(from) && visibleIds.has(to) && !hasKind(from, to, 'container_volume')) {
              addEdge(from, to, 'container_volume');
            }
          });
          containers.forEach((c) => {
            const cid = `c:${c.id}`;
            if (!visibleIds.has(cid)) return;
            (c.networks || []).forEach((cn) => {
              if (!cn?.id) return;
              const nid = `n:${cn.id}`;
              if (!visibleIds.has(nid) || hasKind(nid, cid, 'container_network')) return;
              addEdge(nid, cid, 'container_network');
            });
            (c.volumes || []).forEach((mv) => {
              if (!mv?.name || String(mv.type || 'volume').toLowerCase() !== 'volume') return;
              const vid = volIdFor(c, mv.name);
              if (!vid || !visibleIds.has(vid) || hasKind(cid, vid, 'container_volume')) return;
              addEdge(cid, vid, 'container_volume');
            });
          });
        }
      });
    }

    return { nodes, edges };
  };

  function idealLink(a, b, kind, spread = 1) {
    let base = 120;
    if (a.type === 'root' || b.type === 'root') base = 200;
    else if (a.type === 'endpoint' || b.type === 'endpoint') base = 170;
    else if (a.type === 'folder' || b.type === 'folder') base = 145;
    else if (MEMBERSHIP_KINDS.has(kind)) base = 155;
    else if (a.type === 'volume' || b.type === 'volume') base = 130;
    else base = 125;
    return base * spread;
  }

  function seedPositions(nodes, edges, w, h, prev) {
    const cx = 0;
    const cy = 0;
    const spread = Math.max(1, Math.sqrt(nodes.length / 28));
    const byParent = new Map();
    nodes.forEach((n) => {
      if (!n.parent) return;
      if (!byParent.has(n.parent)) byParent.set(n.parent, []);
      byParent.get(n.parent).push(n);
    });

    const pos = new Map();
    const place = (id, x, y) => {
      if (prev.has(id)) {
        const p = prev.get(id);
        pos.set(id, { x: p.x, y: p.y });
        return;
      }
      pos.set(id, { x, y });
    };

    place('root', cx, cy);

    const walk = (parentId, baseAngle, depth) => {
      const kids = byParent.get(parentId) || [];
      if (!kids.length) return;
      const n = kids.length;
      const sweep = Math.min(Math.PI * 1.85, Math.max(1.0, n * 0.48));
      const radius = Math.max(120, (70 + n * 26 + depth * 18) * spread);
      const step = n === 1 ? 0 : sweep / (n - 1);
      const start = baseAngle - sweep / 2;
      const parent = pos.get(parentId) || { x: 0, y: 0 };
      kids.forEach((k, i) => {
        const a = n === 1 ? baseAngle : start + i * step;
        place(k.id, parent.x + Math.cos(a) * radius, parent.y + Math.sin(a) * radius);
        walk(k.id, a, depth + 1);
      });
    };
    walk('root', -Math.PI / 2, 0);

    // Jitter pour casser les collages / alignements
    nodes.forEach((n) => {
      if (!pos.has(n.id)) {
        pos.set(n.id, {
          x: (Math.random() - 0.5) * 120 * spread,
          y: (Math.random() - 0.5) * 120 * spread,
        });
      }
      if (!prev.has(n.id)) {
        const p = pos.get(n.id);
        p.x += (Math.random() - 0.5) * 28 * spread;
        p.y += (Math.random() - 0.5) * 28 * spread;
      }
    });

    void edges;
    void w;
    void h;
    return pos;
  }

  bag.stopTopologySim = function stopTopologySim() {
    if (bag.state.topoRaf) {
      cancelAnimationFrame(bag.state.topoRaf);
      bag.state.topoRaf = 0;
    }
  };

  bag.fitTopologyCamera = function fitTopologyCamera(opts = {}) {
    const ui = bag.state.topoUi;
    const sim = bag.state.topoSim;
    if (!sim?.particles?.length) return;
    // Ne pas recentrer à chaque dépliage — seulement 1er affichage ou bouton Recadrer
    if (ui.camFitted && !opts.force) return;
    if (ui.viewMode === '3d') {
      let maxR = 80;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      sim.particles.forEach((p) => {
        cx += p.x;
        cy += p.y;
        cz += p.z || 0;
        maxR = Math.max(maxR, Math.hypot(p.x, p.y, p.z || 0));
      });
      const n = sim.particles.length || 1;
      if (!ui.cam3.target) ui.cam3.target = { x: 0, y: 0, z: 0 };
      ui.cam3.target.x = cx / n;
      ui.cam3.target.y = cy / n;
      ui.cam3.target.z = cz / n;
      // Inclure l’étendue Z dans la dist caméra
      let maxZ = 0;
      sim.particles.forEach((p) => { maxZ = Math.max(maxZ, Math.abs(p.z || 0)); });
      ui.cam3.dist = Math.min(4200, Math.max(320, maxR * 2.4 + maxZ * 1.1));
      if (!ui.camFitted || opts.force) {
        ui.cam3.yaw = 0.85;
        ui.cam3.pitch = 0.72;
      }
    } else {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      sim.particles.forEach((p) => {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      });
      const pad = 80;
      const gw = Math.max(40, maxX - minX + pad * 2);
      const gh = Math.max(40, maxY - minY + pad * 2);
      const k = Math.min(6, Math.max(0.15, Math.min(sim.width / gw, sim.height / gh) * 0.92));
      ui.cam.k = k;
      ui.cam.ox = sim.width / 2 - ((minX + maxX) / 2) * k;
      ui.cam.oy = sim.height / 2 - ((minY + maxY) / 2) * k;
    }
    ui.camFitted = true;
  };

  bag.renderTopologyGraph = function renderTopologyGraph(data) {
    const stage = document.getElementById('topo-stage');
    if (!stage) return;
    bag.stopTopologySim();

    const ui = bag.state.topoUi;
    const model = bag.buildTopologyGraphModel(data);
    const { nodes, edges } = model;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));

    const is3d = ui.viewMode === '3d';
    stage.innerHTML = `
      <div class="topo-canvas-wrap ${is3d ? 'is-3d' : ''}" id="topo-canvas-wrap">
        <canvas class="topo-neural-canvas" id="topo-canvas"></canvas>
        <div class="topo-neural-hint muted">${is3d
          ? 'glisser oriente · molette zoom · drag nœud · double-clic déplier'
          : 'molette zoom · fond pan · drag nœud · double-clic déplier'}</div>
      </div>`;

    const wrap = stage.querySelector('#topo-canvas-wrap');
    const canvas = stage.querySelector('#topo-canvas');
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(420, Math.floor(rect.height || 520));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    };

    let { w: width, h: height } = resize();
    if (!ui.cam.ox && !ui.cam.oy && ui.cam.k === 1) {
      ui.cam.ox = width / 2;
      ui.cam.oy = height / 2;
    }

    const spread = Math.max(1, Math.sqrt(nodes.length / 28));
    /** Couche Z « maison » par type — étale vraiment le nuage 3D. */
    const zBand = (type) => {
      if (type === 'root') return 0;
      if (type === 'endpoint') return 0;
      if (type === 'folder') return 120;
      if (type === 'stack') return -180;
      if (type === 'network') return 260;
      if (type === 'volume') return -300;
      return 380; // containers
    };
    const idHash = (id) => {
      let h = 2166136261;
      for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0) / 4294967295; // 0..1
    };
    const zHomeFor = (n) => {
      const h = idHash(n.id);
      const band = zBand(n.type) * spread;
      // Alterne devant/derrière + jitter large dans la bande
      const side = h > 0.5 ? 1 : -1;
      return band * side * (0.65 + h * 0.7) + (h - 0.5) * 220 * spread;
    };

    const seeded = seedPositions(nodes, edges, width, height, ui.positions);
    const particles = nodes.map((n) => {
      const s = seeded.get(n.id) || { x: 0, y: 0 };
      const prev = ui.positions.get(n.id);
      const home = zHomeFor(n);
      // En 3D : ignorer un z≈0 hérité du mode 2D (sinon tout reste plat)
      const keepZ = is3d && prev?.z != null && Math.abs(prev.z) > 12;
      const z0 = is3d ? (keepZ ? prev.z : home) : 0;
      return {
        id: n.id,
        type: n.type,
        label: n.label || '',
        sub: n.sub || '',
        expandable: !!n.expandable,
        childCount: n.childCount || 0,
        status: n.status,
        raw: n.raw,
        parent: n.parent,
        color: TYPE_COLOR[n.type] || '#64748b',
        radius: TYPE_R[n.type] || 10,
        x: s.x,
        y: s.y,
        z: z0,
        zHome: home,
        h: idHash(n.id),
        vx: 0,
        vy: 0,
        vz: 0,
        isDragging: false,
      };
    });
    const byId = new Map(particles.map((p) => [p.id, p]));
    const links = edges
      .map((e) => ({ sourceId: e.from, targetId: e.to, kind: e.kind }))
      .filter((l) => byId.has(l.sourceId) && byId.has(l.targetId));
    // Paires d’appartenance précalculées (évite de rescanner l’API à chaque frame)
    const assocPairs = [];
    {
      const seen = new Set();
      const data = bag.state.topoData || {};
      const addPair = (a, b) => {
        if (!a || !b || a.id === b.id) return;
        const k = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (seen.has(k)) return;
        seen.add(k);
        assocPairs.push([a, b]);
      };
      particles.forEach((from) => {
        if (from.type !== 'container') return;
        const c = from.raw || {};
        (c.networks || []).forEach((n) => {
          if (n?.id) addPair(from, byId.get(`n:${n.id}`));
        });
        (data.links || []).forEach((l) => {
          if (l.type === 'container_volume' && l.from === from.id && l.to) {
            addPair(from, byId.get(l.to) || resolveVolNodeStatic(c, l.to));
          }
        });
        (c.volumes || []).forEach((mv) => {
          if (!mv?.name || String(mv.type || 'volume').toLowerCase() !== 'volume') return;
          addPair(from, resolveVolNodeStatic(c, mv.name));
        });
        if (c.stackName) {
          const st = (data.stacks || []).find(
            (s) => s.name === c.stackName && Number(s.endpointId) === Number(c.endpointId),
          );
          const stack = st ? byId.get(`s:${st.id}`) : null;
          if (stack) {
            addPair(stack, from);
            (c.networks || []).forEach((n) => {
              if (n?.id) addPair(stack, byId.get(`n:${n.id}`));
            });
            (c.volumes || []).forEach((mv) => {
              if (!mv?.name || String(mv.type || 'volume').toLowerCase() !== 'volume') return;
              addPair(stack, resolveVolNodeStatic(c, mv.name));
            });
          }
        }
      });
    }
    function resolveVolNodeStatic(c, nameOrId) {
      if (!nameOrId) return null;
      if (byId.has(nameOrId)) return byId.get(nameOrId);
      const name = String(nameOrId).includes(':')
        ? String(nameOrId).split(':').slice(2).join(':')
        : String(nameOrId);
      const exact = `v:${c.endpointId}:${name}`;
      if (byId.has(exact)) return byId.get(exact);
      for (const p of particles) {
        if (p.type === 'volume' && (p.label === name || p.raw?.name === name)
          && Number(p.raw?.endpointId) === Number(c.endpointId)) {
          return p;
        }
      }
      return null;
    }

    const sim = { particles, links, byId, width, height, canvas, ctx, wrap };
    bag.state.topoSim = sim;

    const isLight = () => document.documentElement.getAttribute('data-theme') === 'light';

    const cam3Focal = () => Math.min(width, height) * 0.9;

    const project3 = (x, y, z) => {
      const c = ui.cam3;
      const t = c.target || { x: 0, y: 0, z: 0 };
      const cy = Math.cos(c.yaw);
      const sy = Math.sin(c.yaw);
      const cp = Math.cos(c.pitch);
      const sp = Math.sin(c.pitch);
      // Relative au point regardé, puis yaw / pitch
      const dx = x - t.x;
      const dy = y - t.y;
      const dz = z - t.z;
      const x1 = dx * cy - dz * sy;
      const z1 = dx * sy + dz * cy;
      const y2 = dy * cp - z1 * sp;
      const z2 = dy * sp + z1 * cp;
      const focal = cam3Focal();
      const depth = Math.max(90, c.dist + z2);
      const persp = focal / depth;
      return {
        sx: width / 2 + x1 * persp,
        sy: height / 2 + y2 * persp,
        scale: persp,
        depth: z2,
      };
    };

    /** Décalage caméra (x1,y2) → monde (yaw/pitch inversés, z2=0). */
    const cameraXyToWorld = (cx, cy) => {
      const c = ui.cam3;
      const cp = Math.cos(c.pitch);
      const sp = Math.sin(c.pitch);
      const cyw = Math.cos(c.yaw);
      const syw = Math.sin(c.yaw);
      const dy = cy * cp;
      const z1 = -cy * sp;
      const dx = cx * cyw + z1 * syw;
      const dz = -cx * syw + z1 * cyw;
      return { x: dx, y: dy, z: dz };
    };

    /** Rayon écran → point monde à une profondeur caméra z2 donnée. */
    const unproject3AtDepth = (sx, sy, z2) => {
      const c = ui.cam3;
      const t = c.target || { x: 0, y: 0, z: 0 };
      const focal = cam3Focal();
      const depth = Math.max(90, c.dist + z2);
      const persp = focal / depth;
      const x1 = (sx - width / 2) / persp;
      const y2 = (sy - height / 2) / persp;
      const cp = Math.cos(c.pitch);
      const sp = Math.sin(c.pitch);
      const cyw = Math.cos(c.yaw);
      const syw = Math.sin(c.yaw);
      // inverse pitch of (x1,y2,z2)
      const dy = y2 * cp + z2 * sp;
      const z1 = -y2 * sp + z2 * cp;
      const dx = x1 * cyw + z1 * syw;
      const dz = -x1 * syw + z1 * cyw;
      return { x: t.x + dx, y: t.y + dy, z: t.z + dz };
    };

    const pick3Pivot = (sx, sy) => {
      // 1) Nœud sous la souris (priorité)
      let best = null;
      let bestD = Infinity;
      for (const p of particles) {
        const pr = project3(p.x, p.y, p.z || 0);
        const r = p.radius * Math.max(0.45, pr.scale) + 14;
        const d = Math.hypot(pr.sx - sx, pr.sy - sy);
        if (d < r && d < bestD) {
          best = p;
          bestD = d;
        }
      }
      if (best) return { x: best.x, y: best.y, z: best.z || 0, lockScreen: true };

      // 2) Sinon : point à la profondeur du nœud le plus proche à l’écran
      let near = null;
      let nearD = Infinity;
      for (const p of particles) {
        const pr = project3(p.x, p.y, p.z || 0);
        const d = Math.hypot(pr.sx - sx, pr.sy - sy);
        if (d < nearD) {
          nearD = d;
          near = pr;
        }
      }
      const z2 = near ? near.depth : 0;
      const wpt = unproject3AtDepth(sx, sy, z2);
      return { x: wpt.x, y: wpt.y, z: wpt.z, lockScreen: true };
    };

    const screenToWorld = (sx, sy) => ({
      x: (sx - ui.cam.ox) / ui.cam.k,
      y: (sy - ui.cam.oy) / ui.cam.k,
    });

    const zoomAt = (sx, sy, factor) => {
      const before = screenToWorld(sx, sy);
      ui.cam.k = Math.min(12, Math.max(0.08, ui.cam.k * factor));
      ui.cam.ox = sx - before.x * ui.cam.k;
      ui.cam.oy = sy - before.y * ui.cam.k;
    };

    /** Zoom 3D en gardant le pivot (nœud / point sous souris) fixe à l’écran. */
    const zoom3At = (sx, sy, deltaY) => {
      if (!ui.cam3.target) ui.cam3.target = { x: 0, y: 0, z: 0 };
      const pivot = pick3Pivot(sx, sy);
      const wantX = sx;
      const wantY = sy;

      const minD = 180;
      const maxD = 4500;
      // Capote les gros ticks (souris/trackpad) pour éviter un saut soudain
      const dy = Math.max(-120, Math.min(120, deltaY));
      const dist = ui.cam3.dist;
      // Plus on est proche, plus le zoom ralenti (évite l’explosion perspective)
      const t = Math.max(0, Math.min(1, (dist - minD) / (900 - minD)));
      const sens = 0.00105 * (0.42 + 0.58 * t);
      let next = dist * Math.exp(dy * sens);
      // Soft clamp près des bornes
      if (next < minD + 40) next = minD + (next - minD) * 0.45;
      if (next > maxD - 200) next = maxD - (maxD - next) * 0.45;
      ui.cam3.dist = Math.min(maxD, Math.max(minD, next));

      // Ajuste la cible pour que le pivot reste sous le curseur
      for (let i = 0; i < 6; i++) {
        const now = project3(pivot.x, pivot.y, pivot.z);
        const errX = wantX - now.sx;
        const errY = wantY - now.sy;
        if (Math.hypot(errX, errY) < 0.35) break;
        const focal = cam3Focal();
        const depth = Math.max(90, ui.cam3.dist + now.depth);
        const persp = focal / depth;
        // Déplacer la cible pour déplacer le pivot à l’écran
        const camDx = errX / persp;
        const camDy = errY / persp;
        const off = cameraXyToWorld(camDx, camDy);
        ui.cam3.target.x -= off.x;
        ui.cam3.target.y -= off.y;
        ui.cam3.target.z -= off.z;
      }
      void pivot.lockScreen;
    };

    // Ressorts en XY seulement — un ressort 3D aplatissait le Z dès que XY ≈ idéal
    const spring = (p1, p2, ideal, strength) => {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const force = (dist - ideal) * strength;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      if (!p1.isDragging) { p1.vx += fx; p1.vy += fy; }
      if (!p2.isDragging) { p2.vx -= fx; p2.vy -= fy; }
    };

    const resolve = () => {
      for (const l of links) {
        const a = byId.get(l.sourceId);
        const b = byId.get(l.targetId);
        if (!a || !b) continue;
        const membership = MEMBERSHIP_KINDS.has(l.kind);
        spring(
          a,
          b,
          idealLink(a, b, l.kind, spread),
          membership ? PHYS.membershipSpring : PHYS.springStrength,
        );
      }

      // Répulsion par grille spatiale (≪ O(n²) sur graphes denses)
      const softR = PHYS.softRepel * spread;
      const softR2 = softR * softR;
      const cell = Math.max(90, softR * 0.5);
      const grid = new Map();
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const ix = Math.floor(p.x / cell);
        const iy = Math.floor(p.y / cell);
        const iz = is3d ? Math.floor((p.z || 0) / cell) : 0;
        const k = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791);
        let bucket = grid.get(k);
        if (!bucket) {
          bucket = [];
          grid.set(k, bucket);
        }
        bucket.push(i);
      }
      const zRange = is3d ? [-1, 0, 1] : [0];
      const interact = (p1, p2) => {
        const dx = p1.x - p2.x;
        const dy = p1.y - p2.y;
        const dz = (p1.z || 0) - (p2.z || 0);
        const xy2 = dx * dx + dy * dy || 0.001;
        if (xy2 > softR2 && (!is3d || dz * dz > softR2)) return;
        const xy = Math.sqrt(xy2);
        const dist = Math.sqrt(xy2 + dz * dz) || 0.001;
        let pad = PHYS.repelPad * spread;
        if (p1.type === 'endpoint' || p2.type === 'endpoint') pad = 64 * spread;
        if (p1.type === 'root' || p2.type === 'root') pad = 78 * spread;
        if (is3d) pad += 22 * spread;
        const minDist = p1.radius + p2.radius + pad;
        if (dist < minDist) {
          const force = (minDist - dist) * 0.075;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          const fz = is3d ? (dz / dist) * force * 1.8 : 0;
          if (!p1.isDragging) { p1.vx += fx; p1.vy += fy; if (is3d) p1.vz += fz; }
          if (!p2.isDragging) { p2.vx -= fx; p2.vy -= fy; if (is3d) p2.vz -= fz; }
        } else if (xy2 < softR2) {
          const force = (0.9 * spread) / xy2;
          if (!p1.isDragging) { p1.vx += dx * force; p1.vy += dy * force; }
          if (!p2.isDragging) { p2.vx -= dx * force; p2.vy -= dy * force; }
        }
        if (is3d && xy < softR * 0.7) {
          let gap = dz;
          if (Math.abs(gap) < 40 * spread) {
            const dir = Math.sign(gap) || ((p1.h || 0) > (p2.h || 0) ? 1 : -1);
            gap = dir * 40 * spread;
          }
          const zForce = (gap - dz) * 0.012;
          if (!p1.isDragging) p1.vz += zForce;
          if (!p2.isDragging) p2.vz -= zForce;
        }
      };
      for (let i = 0; i < particles.length; i++) {
        const p1 = particles[i];
        const ix = Math.floor(p1.x / cell);
        const iy = Math.floor(p1.y / cell);
        const iz = is3d ? Math.floor((p1.z || 0) / cell) : 0;
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            for (const oz of zRange) {
              const k = ((ix + ox) * 73856093) ^ ((iy + oy) * 19349663) ^ ((iz + oz) * 83492791);
              const bucket = grid.get(k);
              if (!bucket) continue;
              for (let b = 0; b < bucket.length; b++) {
                const j = bucket[b];
                if (j <= i) continue;
                interact(p1, particles[j]);
              }
            }
          }
        }
      }

      const pull = PHYS.centerPull / Math.max(1, spread * 0.85);
      const zMax = 520 * spread;
      for (const p of particles) {
        if (p.isDragging) continue;
        if (p.type === 'root') {
          p.x *= 0.92;
          p.y *= 0.92;
          p.z = 0;
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          continue;
        }
        p.vx -= p.x * pull;
        p.vy -= p.y * pull;
        if (is3d) p.vz += ((p.zHome || 0) - (p.z || 0)) * 0.035;
        p.vx *= PHYS.friction;
        p.vy *= PHYS.friction;
        p.vz *= PHYS.friction;
        p.x += p.vx;
        p.y += p.vy;
        if (is3d) {
          p.z = (p.z || 0) + p.vz;
          if (p.z > zMax) p.z = zMax;
          if (p.z < -zMax) p.z = -zMax;
        } else {
          p.z = 0;
          p.vz = 0;
        }
      }
    };

    /** Ids liés à la sélection (graphe + associations métier stack/ctr). */
    const relatedIdsFor = (sel) => {
      const related = new Set();
      if (!sel) return related;
      related.add(sel);
      links.forEach((l) => {
        if (l.sourceId === sel) related.add(l.targetId);
        if (l.targetId === sel) related.add(l.sourceId);
      });

      const data = bag.state.topoData || {};
      const selPart = byId.get(sel);
      const selType = selPart?.type || '';
      const raw = selPart?.raw || {};

      const addContainerRelations = (c) => {
        if (!c?.id) return;
        related.add(`c:${c.id}`);
        (c.networks || []).forEach((n) => {
          if (n?.id) related.add(`n:${n.id}`);
        });
        (data.links || []).forEach((l) => {
          if (l.type === 'container_volume' && l.from === `c:${c.id}` && l.to) related.add(l.to);
        });
        if (c.stackName) {
          const st = (data.stacks || []).find(
            (s) => s.name === c.stackName && Number(s.endpointId) === Number(c.endpointId),
          );
          if (st) related.add(`s:${st.id}`);
        }
      };

      if (selType === 'stack' || String(sel).startsWith('s:')) {
        const stack = raw.name
          ? raw
          : (data.stacks || []).find((s) => `s:${s.id}` === sel);
        if (stack) {
          (data.containers || [])
            .filter((c) => c.stackName === stack.name && Number(c.endpointId) === Number(stack.endpointId))
            .forEach(addContainerRelations);
        }
      } else if (selType === 'container' || String(sel).startsWith('c:')) {
        const c = raw.id
          ? raw
          : (data.containers || []).find((x) => `c:${x.id}` === sel);
        if (c) addContainerRelations(c);
      } else if (selType === 'network' || String(sel).startsWith('n:')) {
        const nid = raw.id || String(sel).slice(2);
        (data.containers || [])
          .filter((c) => (c.networks || []).some((n) => n.id === nid || n.name === raw.name))
          .forEach(addContainerRelations);
      } else if (selType === 'volume' || String(sel).startsWith('v:')) {
        const vid = raw.id || sel;
        (data.links || [])
          .filter((l) => l.type === 'container_volume' && l.to === vid)
          .forEach((l) => {
            const cid = String(l.from || '').replace(/^c:/, '');
            const c = (data.containers || []).find((x) => x.id === cid);
            if (c) addContainerRelations(c);
          });
      }
      return related;
    };

    const roleOf = (p, relatedSet) => {
      const sel = ui.selected;
      if (!sel) return 'normal';
      if (p.id === sel) return 'selected';
      if (relatedSet?.has(p.id)) return 'related';
      return 'dim';
    };

    const projected = new Map();

    /** Un seul style de pointillés métier (sélection = plus opaque seulement). */
    const strokeAssoc = (from, to, invScale, hot, dim) => {
      const pa = is3d ? projected.get(from.id) : null;
      const pb = is3d ? projected.get(to.id) : null;
      const ax = is3d ? pa?.sx : from.x;
      const ay = is3d ? pa?.sy : from.y;
      const bx = is3d ? pb?.sx : to.x;
      const by = is3d ? pb?.sy : to.y;
      if (is3d && (!pa || !pb)) return;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      // Gradient seulement si hot (coûteux sinon)
      if (hot) {
        const g = ctx.createLinearGradient(ax, ay, bx, by);
        g.addColorStop(0, from.color || '#8b5cf6');
        g.addColorStop(1, to.color || '#8b5cf6');
        ctx.strokeStyle = g;
      } else {
        ctx.strokeStyle = from.color || '#8b5cf6';
      }
      ctx.globalAlpha = dim ? 0.08 : hot ? 0.82 : (is3d ? 0.4 : 0.48);
      ctx.lineWidth = (hot ? 2.1 : 1.45) * (is3d ? Math.max(0.6, (((pa?.scale || 1) + (pb?.scale || 1)) / 2)) : invScale);
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    /**
     * Liens métier précalculés — même set avec ou sans sélection.
     */
    const drawVisibleAssocs = (invScale, relatedSet) => {
      const sel = ui.selected;
      ctx.setLineDash([5 * invScale, 4 * invScale]);
      for (let i = 0; i < assocPairs.length; i++) {
        const [a, b] = assocPairs[i];
        const hot = !!sel && (
          a.id === sel || b.id === sel
          || (relatedSet?.has(a.id) && relatedSet?.has(b.id) && relatedSet.has(sel))
        );
        const dim = !!sel && !hot && !(relatedSet?.has(a.id) && relatedSet?.has(b.id));
        strokeAssoc(a, b, invScale, hot, dim);
      }
      ctx.setLineDash([]);
    };

    const drawNode = (p, scr, light, labelCol, labelDim, relatedSet) => {
      const role = roleOf(p, relatedSet);
      const scale = is3d ? scr.scale : 1 / ui.cam.k;
      const inv = is3d ? 1 : 1 / ui.cam.k;
      let r = p.radius * (is3d ? Math.max(0.45, scr.scale) : 1);
      let alpha = 1;
      if (role === 'selected') r *= 1.25;
      if (role === 'dim') alpha = 0.2;
      const x = is3d ? scr.sx : p.x;
      const y = is3d ? scr.sy : p.y;
      void scale;

      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x, y, r + 6 * (is3d ? 1 : inv), 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha * (role === 'dim' ? 0.08 : 0.18);
      ctx.fill();
      ctx.globalAlpha = alpha;

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      if (role === 'selected') {
        ctx.strokeStyle = light ? '#0f172a' : '#f8fafc';
        ctx.lineWidth = is3d ? 2 : 2.2 * inv;
        ctx.stroke();
      } else if (role === 'related') {
        ctx.strokeStyle = light ? 'rgba(15,23,42,0.55)' : 'rgba(248,250,252,0.65)';
        ctx.lineWidth = is3d ? 1.4 : 1.5 * inv;
        ctx.stroke();
      } else if (p.status === 2) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = is3d ? 1.2 : 1.4 * inv;
        ctx.stroke();
      }

      ctx.fillStyle = light ? '#ffffff' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(is3d ? 2 : 2 * inv, r * 0.28), 0, Math.PI * 2);
      ctx.fill();

      const maxLen = p.type === 'root' || p.type === 'endpoint' ? 28 : 22;
      const short = p.label.length > maxLen ? `${p.label.slice(0, maxLen - 1)}…` : p.label;
      const fontPx = is3d
        ? (p.type === 'root' || p.type === 'endpoint' ? 13 : 11.5)
        : (p.type === 'root' || p.type === 'endpoint' ? 13 : 11.5) * inv;
      ctx.font = `${p.type === 'root' || p.type === 'endpoint' ? 650 : 500} ${fontPx}px system-ui, sans-serif`;
      ctx.fillStyle = role === 'dim' ? labelDim : labelCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(short, x, y + r + (is3d ? 12 : 12 * inv));

      if (p.expandable) {
        ctx.font = `500 ${is3d ? 10 : 10 * inv}px system-ui, sans-serif`;
        ctx.fillStyle = role === 'dim' ? labelDim : (light ? 'rgba(100,116,139,0.9)' : 'rgba(148,163,184,0.9)');
        const mark = ui.expanded.has(p.id) ? '▾' : '▸';
        ctx.fillText(`${mark} ${p.childCount}`, x, y + r + (is3d ? 24 : 24 * inv));
      }
      ctx.globalAlpha = 1;
    };

    let relatedCacheKey = Symbol('empty');
    let relatedCache = new Set();
    const getRelatedSet = () => {
      if (ui.selected === relatedCacheKey) return relatedCache;
      relatedCacheKey = ui.selected;
      relatedCache = relatedIdsFor(ui.selected);
      return relatedCache;
    };

    let drawOrder = particles.slice();
    let depthSortTick = 0;
    let posSaveTick = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const light = isLight();
      const labelCol = light ? 'rgba(15,23,42,0.92)' : 'rgba(226,232,240,0.92)';
      const labelDim = light ? 'rgba(15,23,42,0.22)' : 'rgba(226,232,240,0.18)';
      const gridCol = light ? 'rgba(37,99,235,0.06)' : 'rgba(148,163,184,0.07)';

      if (!is3d) {
        ctx.save();
        ctx.strokeStyle = gridCol;
        ctx.lineWidth = 1;
        const step = 48 * ui.cam.k;
        const ox = ((ui.cam.ox % step) + step) % step;
        const oy = ((ui.cam.oy % step) + step) % step;
        ctx.beginPath();
        for (let x = ox; x < width + step; x += step) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height);
        }
        for (let y = oy; y < height + step; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
        }
        ctx.stroke();
        ctx.restore();
      }

      projected.clear();
      if (is3d) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          projected.set(p.id, project3(p.x, p.y, p.z || 0));
        }
      }

      const relatedSet = getRelatedSet();
      const selPart = ui.selected ? byId.get(ui.selected) : null;

      const drawLinks = (list) => {
        for (const l of list) {
          if (MEMBERSHIP_KINDS.has(l.kind)) continue;
          const a = byId.get(l.sourceId);
          const b = byId.get(l.targetId);
          if (!a || !b) continue;
          const pa = is3d ? projected.get(a.id) : null;
          const pb = is3d ? projected.get(b.id) : null;
          if (is3d && (!pa || !pb)) continue;
          const hot = ui.selected && (
            a.id === ui.selected
            || b.id === ui.selected
            || (relatedSet.has(a.id) && relatedSet.has(b.id) && (a.id === ui.selected || b.id === ui.selected || selPart?.type === 'stack'))
          );
          const dim = ui.selected && !hot && !(relatedSet.has(a.id) && relatedSet.has(b.id));
          const ax = is3d ? pa.sx : a.x;
          const ay = is3d ? pa.sy : a.y;
          const bx = is3d ? pb.sx : b.x;
          const by = is3d ? pb.sy : b.y;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          if (hot) {
            const g = ctx.createLinearGradient(ax, ay, bx, by);
            g.addColorStop(0, a.color);
            g.addColorStop(1, b.color);
            ctx.strokeStyle = g;
          } else {
            ctx.strokeStyle = a.color;
          }
          ctx.globalAlpha = dim ? 0.08 : hot ? 0.78 : (is3d ? 0.32 : 0.38);
          const inv = is3d ? 1 : 1 / ui.cam.k;
          ctx.lineWidth = (hot ? 2.2 : 1.3) * (is3d ? Math.max(0.6, ((pa.scale || 1) + (pb.scale || 1)) / 2) : inv);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      };

      if (is3d) {
        drawLinks(links);
        drawVisibleAssocs(1, relatedSet);
        // Tri profondeur 1 frame / 3 — assez pour le peintre, moins cher
        if ((depthSortTick++ % 3) === 0) {
          drawOrder.sort((a, b) => (projected.get(a.id)?.depth || 0) - (projected.get(b.id)?.depth || 0));
        }
        for (let i = 0; i < drawOrder.length; i++) {
          const p = drawOrder[i];
          drawNode(p, projected.get(p.id), light, labelCol, labelDim, relatedSet);
        }
      } else {
        ctx.save();
        ctx.translate(ui.cam.ox, ui.cam.oy);
        ctx.scale(ui.cam.k, ui.cam.k);
        drawLinks(links);
        drawVisibleAssocs(1 / ui.cam.k, relatedSet);
        for (const p of particles) drawNode(p, null, light, labelCol, labelDim, relatedSet);
        ctx.restore();
      }

      // Persistance positions : pas chaque frame
      if ((posSaveTick++ % 8) === 0 || settled) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          ui.positions.set(p.id, { x: p.x, y: p.y, z: p.z || 0 });
        }
      }
    };

    let frames = 0;
    let settled = false;
    let calmFrames = 0;
    const MAX_SIM_FRAMES = Math.min(480, 220 + Math.floor(particles.length * 1.2));
    const freezeParticles = () => {
      for (const p of particles) {
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
      }
    };
    const stopSim = () => {
      freezeParticles();
      settled = true;
      calmFrames = 0;
      if (bag.state.topoRaf) {
        cancelAnimationFrame(bag.state.topoRaf);
        bag.state.topoRaf = 0;
      }
      draw();
    };
    const tick = () => {
      bag.state.topoRaf = 0;
      if (settled) {
        draw();
        return;
      }
      const dragging = particles.some((p) => p.isDragging);
      resolve();
      // Amortissement très progressif (ease-in doux)
      const t = Math.min(1, frames / MAX_SIM_FRAMES);
      const ease = t * t; // lent au début, plus marqué ensuite
      const damp = 0.94 - ease * 0.16; // 0.94 → 0.78
      const snap = 0.0008 + ease * 0.0014;
      for (const p of particles) {
        if (p.isDragging) continue;
        p.vx *= damp;
        p.vy *= damp;
        p.vz *= damp;
        if (Math.abs(p.vx) < snap) p.vx = 0;
        if (Math.abs(p.vy) < snap) p.vy = 0;
        if (Math.abs(p.vz) < snap) p.vz = 0;
      }
      draw();
      frames += 1;
      if (frames === 6) bag.fitTopologyCamera();
      let energy = 0;
      for (const p of particles) energy += p.vx * p.vx + p.vy * p.vy + (p.vz || 0) * (p.vz || 0);
      if (!dragging && energy < 0.008) calmFrames += 1;
      else calmFrames = 0;
      // Figé seulement après une longue stabilité, ou timeout long
      if (!dragging && (calmFrames >= 36 || frames >= MAX_SIM_FRAMES)) {
        stopSim();
        return;
      }
      bag.state.topoRaf = requestAnimationFrame(tick);
    };
    let redrawQueued = false;
    const wake = (opts = {}) => {
      const { redrawOnly = false } = opts;
      if (redrawOnly) {
        // Coalescer les redraw orbit/pan/molette sur 1 frame
        if (redrawQueued) return;
        redrawQueued = true;
        requestAnimationFrame(() => {
          redrawQueued = false;
          draw();
        });
        return;
      }
      settled = false;
      calmFrames = 0;
      frames = Math.min(frames, Math.floor(MAX_SIM_FRAMES * 0.35));
      if (bag.state.topoRaf) return;
      bag.state.topoRaf = requestAnimationFrame(tick);
    };
    bag.state.topoWake = wake;
    bag.state.topoRaf = requestAnimationFrame(tick);

    bag.renderTopologySidePanel(ui.selected ? nodeMap.get(ui.selected) : null);

    let drag = null;
    let moved = false;

    const hitTest = (sx, sy) => {
      let best = null;
      let bestD = Infinity;
      if (is3d) {
        for (const p of particles) {
          const pr = projected.get(p.id) || project3(p.x, p.y, p.z || 0);
          const r = p.radius * Math.max(0.45, pr.scale) + 8;
          const d = Math.hypot(pr.sx - sx, pr.sy - sy);
          if (d < r && d < bestD) {
            best = p;
            bestD = d;
          }
        }
        return best;
      }
      const wpt = screenToWorld(sx, sy);
      for (const p of particles) {
        const d = Math.hypot(p.x - wpt.x, p.y - wpt.y);
        if (d < p.radius + 8 / ui.cam.k && d < bestD) {
          best = p;
          bestD = d;
        }
      }
      return best;
    };

    const localXY = (ev) => {
      const rect = canvas.getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    };

    wrap.addEventListener('pointerdown', (ev) => {
      const { x, y } = localXY(ev);
      const hit = hitTest(x, y);
      moved = false;
      if (hit) {
        wake();
        hit.isDragging = true;
        drag = { mode: 'node', id: hit.id, last: { x, y } };
        ui.selected = hit.id;
        bag.renderTopologySidePanel(nodeMap.get(hit.id) || hit);
        draw();
      } else {
        drag = {
          mode: is3d ? 'orbit' : 'pan',
          last: { x: ev.clientX, y: ev.clientY },
        };
        wrap.classList.add('is-panning');
      }
      wrap.setPointerCapture?.(ev.pointerId);
    });

    wrap.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      moved = true;
      if (drag.mode === 'pan') {
        ui.cam.ox += ev.clientX - drag.last.x;
        ui.cam.oy += ev.clientY - drag.last.y;
        drag.last = { x: ev.clientX, y: ev.clientY };
        wake({ redrawOnly: true });
        return;
      }
      if (drag.mode === 'orbit') {
        ui.cam3.yaw += (ev.clientX - drag.last.x) * 0.008;
        ui.cam3.pitch = Math.max(-1.2, Math.min(1.2, ui.cam3.pitch + (ev.clientY - drag.last.y) * 0.008));
        drag.last = { x: ev.clientX, y: ev.clientY };
        wake({ redrawOnly: true });
        return;
      }
      wake();
      const { x, y } = localXY(ev);
      const p = byId.get(drag.id);
      if (!p) return;
      if (is3d) {
        // déplace dans le plan caméra (approximation écran → monde)
        const pr = projected.get(p.id) || project3(p.x, p.y, p.z || 0);
        const dx = (x - pr.sx) / Math.max(0.35, pr.scale);
        const dy = (y - pr.sy) / Math.max(0.35, pr.scale);
        const cy = Math.cos(ui.cam3.yaw);
        const sy = Math.sin(ui.cam3.yaw);
        p.x += dx * cy;
        p.z = (p.z || 0) - dx * sy;
        p.y += dy;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
      } else {
        const wpt = screenToWorld(x, y);
        p.x = wpt.x;
        p.y = wpt.y;
        p.vx = 0;
        p.vy = 0;
      }
    });

    const endDrag = (ev) => {
      if (drag?.mode === 'node') {
        const p = byId.get(drag.id);
        if (p) p.isDragging = false;
        if (!moved && drag.id) {
          ui.selected = drag.id;
          bag.renderTopologySidePanel(nodeMap.get(drag.id) || byId.get(drag.id));
          wake({ redrawOnly: true });
        } else {
          // Relâche un nœud déplacé → laisse le graphe se restabiliser puis figer
          wake();
        }
      } else if ((drag?.mode === 'pan' || drag?.mode === 'orbit') && !moved) {
        ui.selected = null;
        bag.renderTopologySidePanel(null);
        wake({ redrawOnly: true });
      }
      drag = null;
      wrap.classList.remove('is-panning');
      void ev;
    };
    wrap.addEventListener('pointerup', endDrag);
    wrap.addEventListener('pointercancel', endDrag);

    wrap.addEventListener('dblclick', (ev) => {
      const { x, y } = localXY(ev);
      const hit = hitTest(x, y);
      if (!hit) return;
      ev.preventDefault();
      if (hit.expandable) bag.toggleTopologyNode(hit.id);
      else if (hit.type === 'container' && hit.raw?.id) location.hash = `#containers/${hit.raw.id}`;
      else if (hit.type === 'stack' && hit.raw?.id) location.hash = `#stacks/${hit.raw.id}`;
    });

    wrap.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const { x, y } = localXY(ev);
      if (is3d) {
        let dy = ev.deltaY;
        if (ev.deltaMode === 1) dy *= 16;
        else if (ev.deltaMode === 2) dy *= Math.max(240, height);
        zoom3At(x, y, dy);
      } else {
        let dy = ev.deltaY;
        if (ev.deltaMode === 1) dy *= 16;
        else if (ev.deltaMode === 2) dy *= Math.max(240, height);
        const step = Math.max(-0.22, Math.min(0.22, dy * 0.0014));
        zoomAt(x, y, Math.exp(step));
      }
      wake({ redrawOnly: true });
    }, { passive: false });

    const onResize = () => {
      const size = resize();
      sim.width = size.w;
      sim.height = size.h;
      width = size.w;
      height = size.h;
      wake({ redrawOnly: true });
    };
    window.addEventListener('resize', onResize);
    bag.state.topoResizeHandler = onResize;
  };

  bag.renderTopologySidePanel = function renderTopologySidePanel(node) {
    const side = document.getElementById('topo-side');
    if (!side) return;
    if (!node) {
      side.innerHTML = `<div class="section-title" style="margin-top:0">Détail</div><div class="muted">Cliquez un nœud — double-clic pour déplier.</div>`;
      return;
    }

    const raw = node.raw || {};
    const data = bag.state.topoData || {};
    const typeLabel = {
      root: 'Infra',
      endpoint: 'Nœud',
      folder: 'Dossier',
      stack: 'Stack',
      network: 'Réseau',
      volume: 'Volume',
      container: 'Conteneur',
    }[node.type] || node.type;

    const epName = (id) => {
      const ep = (data.endpoints || []).find((e) => Number(e.id) === Number(id));
      return ep?.name || (id != null ? `nœud ${id}` : '—');
    };
    const shortId = (id) => {
      const s = String(id || '');
      return s.length > 16 ? `${s.slice(0, 12)}…` : s;
    };
    const rows = [];
    const add = (dt, dd) => {
      if (dd == null || dd === '') return;
      rows.push(`<dt>${bag.esc(dt)}</dt><dd>${dd}</dd>`);
    };
    const chips = (items) => {
      if (!items?.length) return '<span class="muted">—</span>';
      return `<div class="topo-side-chips">${items.map((t) => `<span class="topo-side-chip">${t}</span>`).join('')}</div>`;
    };

    let actions = '';
    let extraHtml = '';

    if (node.type === 'container') {
      const nets = Array.isArray(raw.networks) ? raw.networks : [];
      const ports = Array.isArray(raw.ports) ? raw.ports : [];
      const vols = Array.isArray(raw.volumes) ? raw.volumes : [];
      add('État', bag.esc(raw.state || node.sub || '—'));
      add('Image', `<span class="mono" title="${bag.esc(raw.image || '')}">${bag.esc(raw.image || '—')}</span>`);
      add('Stack', raw.stackName
        ? bag.esc(raw.stackName)
        : '<span class="muted">hors stack</span>');
      add('Nœud', bag.esc(epName(raw.endpointId)));
      add('Id', `<span class="mono" title="${bag.esc(raw.id || '')}">${bag.esc(shortId(raw.id))}</span>`);

      const netChips = nets.map((n) => {
        const ip = n.ip ? ` · ${bag.esc(n.ip)}` : '';
        return `${bag.esc(n.name || shortId(n.id))}${ip}`;
      });
      add('Réseaux', chips(netChips));

      const portChips = ports
        .filter((p) => p.public || p.private)
        .map((p) => {
          if (p.public) return `${bag.esc(String(p.public))}→${bag.esc(String(p.private || '?'))}/${bag.esc(p.type || 'tcp')}`;
          return `${bag.esc(String(p.private))}/${bag.esc(p.type || 'tcp')}`;
        });
      add('Ports', chips(portChips));

      if (vols.length) {
        extraHtml = `<div class="topo-side-section"><div class="topo-side-section-title">Volumes</div><ul class="topo-side-list">${
          vols.slice(0, 8).map((v) => {
            const isNamed = (v.type || '') === 'volume' && v.name;
            const srcLabel = isNamed ? bag.esc(v.name) : bag.esc(v.source || '—');
            const dst = bag.esc(v.destination || '—');
            const kind = bag.esc(v.type || 'volume');
            const nameLink = isNamed
              ? `<a href="#volumes/${encodeURIComponent(v.name)}">${srcLabel}</a>`
              : `<span class="mono">${srcLabel}</span>`;
            return `<li>${nameLink} <span class="muted">→</span> <span class="mono">${dst}</span> <span class="muted">(${kind})</span></li>`;
          }).join('')
        }${vols.length > 8 ? `<li class="muted">+${vols.length - 8} autres</li>` : ''}</ul></div>`;
      }
      if (raw.id) {
        actions = `<a class="btn btn-sm btn-primary" href="#containers/${bag.esc(raw.id)}">Ouvrir conteneur</a>`;
      }
    } else if (node.type === 'stack') {
      const kids = (data.containers || []).filter(
        (c) => c.stackName === raw.name && Number(c.endpointId) === Number(raw.endpointId),
      );
      const running = kids.filter((c) => String(c.state || '').toLowerCase() === 'running').length;
      add('Statut', Number(raw.status) === 1 ? 'actif' : (raw.status != null ? String(raw.status) : '—'));
      add('Nœud', bag.esc(epName(raw.endpointId)));
      add('Conteneurs', `${kids.length} · ${running} running`);
      add('Id', `<span class="mono">${bag.esc(String(raw.id || ''))}</span>`);
      if (kids.length) {
        extraHtml = `<div class="topo-side-section"><div class="topo-side-section-title">Services</div><ul class="topo-side-list">${
          kids.slice(0, 12).map((c) => {
            const st = bag.esc(c.state || '—');
            return `<li><a href="#containers/${bag.esc(c.id)}">${bag.esc(c.name)}</a> <span class="muted">${st}</span></li>`;
          }).join('')
        }${kids.length > 12 ? `<li class="muted">+${kids.length - 12} autres</li>` : ''}</ul></div>`;
      }
      if (raw.id) {
        actions = `<a class="btn btn-sm btn-primary" href="#stacks/${bag.esc(String(raw.id))}">Ouvrir stack</a>`;
      }
    } else if (node.type === 'network') {
      const attached = (data.containers || []).filter(
        (c) => (c.networks || []).some((n) => n.id === raw.id || n.name === raw.name),
      );
      add('Driver', bag.esc(raw.driver || '—'));
      add('Subnet', raw.subnet ? `<span class="mono">${bag.esc(raw.subnet)}</span>` : '—');
      add('Gateway', raw.gateway ? `<span class="mono">${bag.esc(raw.gateway)}</span>` : '—');
      add('Nœud', bag.esc(epName(raw.endpointId)));
      add('Attachés', `${attached.length}`);
      add('Id', `<span class="mono" title="${bag.esc(raw.id || '')}">${bag.esc(shortId(raw.id))}</span>`);
      if (attached.length) {
        extraHtml = `<div class="topo-side-section"><div class="topo-side-section-title">Conteneurs</div><ul class="topo-side-list">${
          attached.slice(0, 12).map((c) => {
            const net = (c.networks || []).find((n) => n.id === raw.id || n.name === raw.name);
            const ip = net?.ip ? ` · ${bag.esc(net.ip)}` : '';
            return `<li><a href="#containers/${bag.esc(c.id)}">${bag.esc(c.name)}</a><span class="muted">${ip}</span></li>`;
          }).join('')
        }${attached.length > 12 ? `<li class="muted">+${attached.length - 12} autres</li>` : ''}</ul></div>`;
      }
      actions = `<a class="btn btn-sm" href="#networks">Voir réseaux</a>`;
    } else if (node.type === 'volume') {
      const vid = raw.id || node.id;
      const mounts = (data.links || []).filter((l) => l.type === 'container_volume' && l.to === vid);
      add('Driver', bag.esc(raw.driver || 'local'));
      if (raw.scope) add('Scope', bag.esc(raw.scope));
      add('Nœud', bag.esc(epName(raw.endpointId)));
      add('Montages', `${mounts.length}`);
      if (raw.mountpoint) {
        add('Mountpoint', `<span class="mono" title="${bag.esc(raw.mountpoint)}">${bag.esc(raw.mountpoint.length > 42 ? `${raw.mountpoint.slice(0, 40)}…` : raw.mountpoint)}</span>`);
      }
      if (mounts.length) {
        extraHtml = `<div class="topo-side-section"><div class="topo-side-section-title">Lié à</div><ul class="topo-side-list">${
          mounts.slice(0, 12).map((l) => {
            const cid = String(l.from || '').replace(/^c:/, '');
            const c = (data.containers || []).find((x) => x.id === cid);
            const dest = l.destination ? ` → ${bag.esc(l.destination)}` : '';
            const rw = l.rw === false ? ' <span class="muted">ro</span>' : '';
            const label = c?.name || shortId(cid);
            return `<li><a href="#containers/${bag.esc(cid)}">${bag.esc(label)}</a><span class="muted">${dest}</span>${rw}</li>`;
          }).join('')
        }${mounts.length > 12 ? `<li class="muted">+${mounts.length - 12} autres</li>` : ''}</ul></div>`;
      }
      if (raw.name) {
        actions = `<a class="btn btn-sm btn-primary" href="#volumes/${encodeURIComponent(raw.name)}">Ouvrir volume</a>`;
      } else {
        actions = `<a class="btn btn-sm" href="#volumes">Voir volumes</a>`;
      }
    } else if (node.type === 'endpoint') {
      const eid = Number(raw.id);
      const stCount = (data.stacks || []).filter((s) => Number(s.endpointId) === eid).length;
      const netCount = (data.networks || []).filter((n) => Number(n.endpointId) === eid).length;
      const volCount = (data.volumes || []).filter((v) => Number(v.endpointId) === eid).length;
      const ctrCount = (data.containers || []).filter((c) => Number(c.endpointId) === eid).length;
      const orphan = (data.containers || []).filter(
        (c) => Number(c.endpointId) === eid && !c.stackName,
      ).length;
      add('Kind', bag.esc(raw.kind || '—'));
      add('Statut', Number(raw.status) === 1 ? 'up' : 'down');
      add('Stacks', String(stCount));
      add('Réseaux', String(netCount));
      add('Volumes', String(volCount));
      add('Conteneurs', `${ctrCount}${orphan ? ` · ${orphan} hors stack` : ''}`);
      add('Id', `<span class="mono">${bag.esc(String(raw.id || ''))}</span>`);
    } else if (node.type === 'folder') {
      add('Contenu', `${node.childCount || 0} élément${(node.childCount || 0) > 1 ? 's' : ''}`);
      add('Parent', bag.esc(node.parent || '—'));
    } else if (node.type === 'root') {
      add('Nœuds', String((data.endpoints || []).length));
      add('Stacks', String((data.stacks || []).length));
      add('Réseaux', String((data.networks || []).length));
      add('Volumes', String((data.volumes || []).length));
      add('Conteneurs', String((data.containers || []).length));
    } else {
      add('Id', `<span class="mono">${bag.esc(node.id)}</span>`);
      if (node.sub) add('Info', bag.esc(node.sub));
    }

    if (node.expandable) {
      add('Graphe', bag.state.topoUi.expanded.has(node.id) ? 'déplié' : 'replié');
    }

    side.innerHTML = `
      <div class="section-title" style="margin-top:0">${bag.esc(node.label)}</div>
      <div class="topo-side-type">${bag.esc(typeLabel)}</div>
      <dl class="kv topo-side-kv">${rows.join('')}</dl>
      ${extraHtml}
      <div class="actions-bar" style="margin-top:12px;flex-wrap:wrap;gap:6px">
        ${node.expandable ? `<button type="button" class="btn btn-sm" id="topo-side-toggle">${bag.state.topoUi.expanded.has(node.id) ? 'Replier' : 'Déplier'}</button>` : ''}
        ${actions}
      </div>`;
    document.getElementById('topo-side-toggle')?.addEventListener('click', () => {
      bag.toggleTopologyNode(node.id);
    });
  };

  bag.toggleTopologyNode = function toggleTopologyNode(id) {
    const ui = bag.state.topoUi;
    const d = bag.state.topoData;
    if (!d || !id) return;
    if (ui.expanded.has(id)) ui.expanded.delete(id);
    else ui.expanded.add(id);
    bag.renderTopologyGraph(d);
  };
}
