import { bag } from '../bag.js';

export function install() {
  bag.shareBtn = function shareBtn(type, key, title = 'Partager') {
    return bag.iconBtn({
      title,
      icon: 'users',
      info: true,
      shareType: type,
      shareKey: key,
    });
  };

  bag.bindShareButtons = function bindShareButtons(scope = bag.root) {
    if (!scope) return;
    scope.querySelectorAll('[data-share-type]').forEach((btn) => {
      btn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const type = btn.dataset.shareType;
        const key = btn.dataset.shareKey;
        if (!type || !key) return;
        await bag.openShareModal(type, key);
      };
    });
  };

  bag.openShareModal = async function openShareModal(type, key) {
    if (type === 'template') {
      await bag.openTemplateShareModal(key);
      return;
    }
    const endpointId = bag.Api.getEndpointId();
    if (!endpointId || bag.Api.isAllEndpoints()) {
      alert('Choisissez un nœud pour partager');
      return;
    }
    bag.closeAppModal();
    const host = bag.modalHost();
    const typeLabel = ({
      stack: 'stack',
      container: 'conteneur',
      volume: 'volume',
      network: 'réseau',
    })[type] || type;

    host.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal modal-form" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>Partager ce ${bag.esc(typeLabel)}</h3>
              <div class="modal-sub mono">${bag.esc(key)}</div>
            </div>
            <button type="button" class="icon-btn" data-close-modal title="Fermer" aria-label="Fermer">✕</button>
          </div>
          <p class="muted" style="margin:0 0 14px">${
            type === 'stack'
              ? 'En plus des droits nœuds. Inclut aussi les conteneurs, volumes et réseaux Compose de cette stack.'
              : 'En plus des droits nœuds — le destinataire pourra utiliser cette ressource.'
          }</p>
          <div id="share-err"></div>
          <div class="form-group">
            <label class="field-label">Utilisateur</label>
            <div class="img-search" id="share-user-wrap">
              <input id="share-user-q" type="search" placeholder="Rechercher un utilisateur…" autocomplete="off" spellcheck="false">
              <div class="img-search-panel" id="share-user-panel" hidden>
                <div class="img-search-hint muted" id="share-user-hint">Saisissez un nom…</div>
                <div id="share-user-results"></div>
              </div>
            </div>
            <div class="img-selected" id="share-user-sel" hidden>
              <span class="img-selected-badge is-local">User</span>
              <code class="mono" id="share-user-ref"></code>
              <button type="button" class="icon-btn img-selected-clear" id="share-user-clear" title="Changer" aria-label="Changer">✕</button>
            </div>
          </div>
          <div class="actions-bar">
            <button type="button" class="btn btn-primary" id="share-add">Partager</button>
            <button type="button" class="btn" data-close-modal>Fermer</button>
          </div>
          <div id="share-list-wrap" hidden>
            <div class="section-title" style="margin-top:18px">Déjà partagé avec</div>
            <div id="share-list" class="muted"></div>
          </div>
        </div>
      </div>`;
    bag.bindAppModalChrome();
    await bag.bindResourceShareHandlers(type, key, endpointId);
  };

  /** Rafraîchit liste/fiche templates derrière le modal (sans F5). */
  bag.refreshTemplatesVisibilityView = async function refreshTemplatesVisibilityView(templateId) {
    const route = String(bag.state.route || '');
    try {
      if (route === 'templates' || route === 'templates/new') {
        await bag.viewTemplates?.();
        return;
      }
      if (route.startsWith('templates/')) {
        const parts = route.split('/');
        if (parts[1] === 'official') {
          if (parts[2] && typeof bag.viewOfficialTemplateDetail === 'function') {
            await bag.viewOfficialTemplateDetail(parts[2]);
          } else {
            bag.state.templateFilter = 'official';
            await bag.viewTemplates?.();
          }
          return;
        }
        const id = templateId || parts[1];
        if (id && typeof bag.viewTemplateDetail === 'function') {
          await bag.viewTemplateDetail(id);
        }
      }
    } catch (_) {
      /* ignore: l’écran sera correct au prochain navigage */
    }
  };

  /** Modes exclusifs pour un template : none | all | people */
  bag.openTemplateShareModal = async function openTemplateShareModal(key) {
    let templateMeta;
    let shares = [];
    try {
      templateMeta = await bag.Api.template(key);
      const raw = await bag.Api.templateShares(key);
      shares = Array.isArray(raw) ? raw : [];
    } catch (err) {
      alert(err.message || String(err));
      return;
    }

    const modeFromState = () => {
      if (templateMeta?.IsPublic) return 'all';
      if (shares.length) return 'people';
      return 'none';
    };
    let mode = modeFromState();

    bag.closeAppModal();
    const host = bag.modalHost();
    const tplTitle = templateMeta?.Title || key;
    const canTeam = Number(bag.state.user?.Role) === 1;

    host.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal modal-form" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>Visibilité du template</h3>
              <div class="modal-sub">${bag.esc(tplTitle)} <span class="mono" style="opacity:.75">· ${bag.esc(key)}</span></div>
            </div>
            <button type="button" class="icon-btn" data-close-modal title="Fermer" aria-label="Fermer">✕</button>
          </div>
          <div id="share-err"></div>
          <div class="form-group" role="radiogroup" aria-label="Mode de partage" style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px">
            <label class="field-inline" style="gap:10px;cursor:pointer;align-items:flex-start;padding:10px 12px;border:1px solid var(--border);border-radius:12px">
              <input type="radio" name="tpl-share-mode" value="none" ${mode === 'none' ? 'checked' : ''} style="margin-top:3px">
              <span>
                <strong>Aucun partage</strong>
                <span class="muted" style="display:block;font-size:12.5px;margin-top:2px;font-weight:400">Privé — visible seulement par vous${Number(bag.state.user?.Role) === 1 ? ' (et les admins)' : ''}.</span>
              </span>
            </label>
            <label class="field-inline" style="gap:10px;cursor:pointer;align-items:flex-start;padding:10px 12px;border:1px solid var(--border);border-radius:12px">
              <input type="radio" name="tpl-share-mode" value="all" ${mode === 'all' ? 'checked' : ''} style="margin-top:3px">
              <span>
                <strong>Toute l’infra</strong>
                <span class="muted" style="display:block;font-size:12.5px;margin-top:2px;font-weight:400">Tous les utilisateurs peuvent voir et déployer ce template.</span>
              </span>
            </label>
            <label class="field-inline" style="gap:10px;cursor:pointer;align-items:flex-start;padding:10px 12px;border:1px solid var(--border);border-radius:12px">
              <input type="radio" name="tpl-share-mode" value="people" ${mode === 'people' ? 'checked' : ''} style="margin-top:3px">
              <span>
                <strong>Utilisateurs / équipes</strong>
                <span class="muted" style="display:block;font-size:12.5px;margin-top:2px;font-weight:400">Partage ciblé uniquement avec les personnes choisies.</span>
              </span>
            </label>
          </div>
          <div id="share-mode-status" class="muted" style="font-size:12.5px;margin:-6px 0 12px"></div>
          <div id="share-targeted" ${mode === 'people' ? '' : 'hidden'}>
            ${canTeam ? `<div class="form-group">
              <label class="field-label">Type de destinataire</label>
              <select id="share-grantee-type" class="select-block">
                <option value="user" selected>Utilisateur</option>
                <option value="team">Équipe</option>
              </select>
            </div>` : ''}
            <div class="form-group">
              <label class="field-label">Destinataire</label>
              <div class="img-search" id="share-user-wrap">
                <input id="share-user-q" type="search" placeholder="Rechercher un utilisateur…" autocomplete="off" spellcheck="false">
                <div class="img-search-panel" id="share-user-panel" hidden>
                  <div class="img-search-hint muted" id="share-user-hint">Saisissez un nom…</div>
                  <div id="share-user-results"></div>
                </div>
              </div>
              <div class="img-selected" id="share-user-sel" hidden>
                <span class="img-selected-badge is-local">User</span>
                <code class="mono" id="share-user-ref"></code>
                <button type="button" class="icon-btn img-selected-clear" id="share-user-clear" title="Changer" aria-label="Changer">✕</button>
              </div>
            </div>
            <div class="actions-bar">
              <button type="button" class="btn btn-primary" id="share-add">Ajouter</button>
            </div>
            <div id="share-list-wrap" ${shares.length ? '' : 'hidden'}>
              <div class="section-title" style="margin-top:18px">Partagé avec</div>
              <div id="share-list"></div>
            </div>
          </div>
          <div class="actions-bar" style="margin-top:14px">
            <button type="button" class="btn" data-close-modal>Fermer</button>
          </div>
        </div>
      </div>`;
    bag.bindAppModalChrome();

    const errBox = document.getElementById('share-err');
    const statusEl = document.getElementById('share-mode-status');
    const targeted = document.getElementById('share-targeted');
    const listWrap = document.getElementById('share-list-wrap');
    const listEl = document.getElementById('share-list');
    const addBtn = document.getElementById('share-add');
    const qInput = document.getElementById('share-user-q');
    const panel = document.getElementById('share-user-panel');
    const resultsEl = document.getElementById('share-user-results');
    const hintEl = document.getElementById('share-user-hint');
    const wrap = document.getElementById('share-user-wrap');
    const selBox = document.getElementById('share-user-sel');
    const selRef = document.getElementById('share-user-ref');
    const clearBtn = document.getElementById('share-user-clear');
    const granteeTypeEl = document.getElementById('share-grantee-type');
    const radios = [...host.querySelectorAll('input[name="tpl-share-mode"]')];

    let directory = [];
    let teams = [];
    let selected = null;
    let applying = false;

    const showErr = (msg) => {
      errBox.innerHTML = msg ? `<div class="error-box">${bag.esc(msg)}</div>` : '';
    };
    const setStatus = (msg, ok = true) => {
      if (!statusEl) return;
      statusEl.textContent = msg || '';
      statusEl.style.color = ok ? '' : 'var(--danger, #c44)';
    };

    const renderList = () => {
      if (!listEl || !listWrap) return;
      if (!shares.length) {
        listWrap.hidden = true;
        listEl.innerHTML = '';
        return;
      }
      listWrap.hidden = false;
      listEl.innerHTML = `<table class="data"><tbody>${shares.map((s) => `
        <tr>
          <td>${bag.esc(`${s.GranteeType === 'team' ? 'Équipe' : 'User'} · ${s.GranteeName || s.GranteeId}`)}</td>
          <td class="actions">
            <button type="button" class="btn btn-icon btn-sm btn-danger" data-unshare="${bag.esc(s.Id)}" title="Retirer">
              <span class="btn-ico">${bag.ico('remove')}</span>
            </button>
          </td>
        </tr>`).join('')}</tbody></table>`;
      listEl.querySelectorAll('[data-unshare]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await bag.withBusy(btn, () => bag.Api.deleteTemplateShare(key, btn.dataset.unshare));
            shares = shares.filter((s) => String(s.Id) !== String(btn.dataset.unshare));
            renderList();
            if (!shares.length && mode === 'people') {
              // Plus de destinataires → repasse en « aucun partage »
              const noneRadio = radios.find((r) => r.value === 'none');
              if (noneRadio) {
                noneRadio.checked = true;
                await applyMode('none', { skipClearShares: true });
              } else {
                await bag.refreshTemplatesVisibilityView(key);
              }
            } else {
              await bag.refreshTemplatesVisibilityView(key);
            }
          } catch (err) {
            showErr(err.message || String(err));
          }
        };
      });
    };

    const clearAllShares = async () => {
      const current = [...shares];
      for (const s of current) {
        await bag.Api.deleteTemplateShare(key, s.Id);
      }
      shares = [];
      renderList();
    };

    const syncUi = () => {
      if (targeted) targeted.hidden = mode !== 'people';
      radios.forEach((r) => {
        const lab = r.closest('label');
        if (lab) {
          lab.style.borderColor = r.checked ? 'var(--accent, var(--border))' : 'var(--border)';
          lab.style.background = r.checked ? 'var(--bg-muted, transparent)' : 'transparent';
        }
      });
    };

    const applyMode = async (next, opts = {}) => {
      if (applying) return;
      applying = true;
      showErr('');
      setStatus('Enregistrement…');
      radios.forEach((r) => { r.disabled = true; });
      try {
        if (next === 'all') {
          templateMeta = await bag.Api.updateTemplate(key, { IsPublic: true }) || templateMeta;
          if (!opts.skipClearShares && shares.length) await clearAllShares();
          mode = 'all';
          setStatus('Visible par toute l’infra.');
        } else if (next === 'none') {
          templateMeta = await bag.Api.updateTemplate(key, { IsPublic: false }) || templateMeta;
          if (!opts.skipClearShares && shares.length) await clearAllShares();
          mode = 'none';
          setStatus('Privé — aucun partage.');
        } else {
          templateMeta = await bag.Api.updateTemplate(key, { IsPublic: false }) || templateMeta;
          mode = 'people';
          setStatus(shares.length
            ? `${shares.length} destinataire${shares.length > 1 ? 's' : ''}.`
            : 'Ajoutez au moins un utilisateur ou une équipe.');
          queueMicrotask(() => qInput?.focus());
        }
        syncUi();
        renderList();
        await bag.refreshTemplatesVisibilityView(key);
      } catch (err) {
        // Revert radio to previous mode
        radios.forEach((r) => { r.checked = r.value === mode; });
        syncUi();
        setStatus(err.message || String(err), false);
      } finally {
        radios.forEach((r) => { r.disabled = false; });
        applying = false;
      }
    };

    radios.forEach((r) => {
      r.addEventListener('change', () => {
        if (r.checked) applyMode(r.value);
      });
    });

    syncUi();
    renderList();
    setStatus(
      mode === 'all' ? 'Visible par toute l’infra.'
        : mode === 'none' ? 'Privé — aucun partage.'
          : (shares.length ? `${shares.length} destinataire${shares.length > 1 ? 's' : ''}.` : 'Ajoutez au moins un utilisateur ou une équipe.')
    );

    const hidePanel = () => { if (panel) panel.hidden = true; };
    const clearSelection = () => {
      selected = null;
      if (selBox) selBox.hidden = true;
      wrap?.classList.remove('is-picked');
      if (qInput) qInput.value = '';
    };
    const pickUser = (u) => {
      selected = u;
      if (selRef) selRef.textContent = u.Username;
      if (selBox) selBox.hidden = false;
      wrap?.classList.add('is-picked');
      if (qInput) qInput.value = '';
      hidePanel();
      showErr('');
    };
    const pickerSource = () => {
      if (granteeTypeEl?.value === 'team') {
        return teams.map((tm) => ({ Id: tm.Id, Username: tm.Name || tm.Username || `#${tm.Id}` }));
      }
      return directory;
    };
    const renderResults = (q) => {
      if (!resultsEl || !hintEl || !panel) return;
      const needle = String(q || '').trim().toLowerCase();
      const isTeam = granteeTypeEl?.value === 'team';
      const source = pickerSource();
      if (!needle) {
        resultsEl.innerHTML = '';
        hintEl.hidden = false;
        hintEl.textContent = source.length
          ? (isTeam ? 'Saisissez un nom d’équipe…' : 'Saisissez un nom…')
          : (isTeam ? 'Aucune équipe' : 'Aucun autre utilisateur');
        panel.hidden = false;
        return;
      }
      const matches = source
        .filter((u) => String(u.Username || '').toLowerCase().includes(needle))
        .slice(0, 12);
      hintEl.hidden = true;
      if (!matches.length) {
        resultsEl.innerHTML = `<div class="img-search-hint muted">Aucun résultat pour « ${bag.esc(q)} »</div>`;
      } else {
        resultsEl.innerHTML = matches.map((u) => `
          <button type="button" class="img-search-item" data-uid="${bag.esc(u.Id)}">
            <div class="img-search-main">
              <span class="img-search-name">${bag.esc(u.Username)}</span>
            </div>
          </button>`).join('');
        resultsEl.querySelectorAll('[data-uid]').forEach((btn) => {
          btn.onclick = () => {
            const id = parseInt(btn.dataset.uid, 10);
            const u = source.find((x) => Number(x.Id) === id);
            if (u) pickUser(u);
          };
        });
      }
      panel.hidden = false;
    };

    try {
      const users = await bag.Api.usersDirectory();
      directory = Array.isArray(users) ? users : [];
    } catch (err) {
      directory = [];
      showErr(err.message || String(err));
    }
    if (canTeam) {
      try {
        const res = await bag.Api.teams(true);
        teams = Array.isArray(res) ? res : (res?.Items || []);
      } catch (_) {
        teams = [];
      }
    }

    qInput?.addEventListener('input', () => renderResults(qInput.value));
    qInput?.addEventListener('focus', () => renderResults(qInput.value));
    qInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hidePanel();
    });
    clearBtn && (clearBtn.onclick = () => {
      clearSelection();
      qInput?.focus();
    });
    document.addEventListener('click', function onDocClick(e) {
      if (!host.contains(e.target)) return;
      if (wrap?.contains(e.target) || selBox?.contains(e.target)) return;
      hidePanel();
    });
    granteeTypeEl?.addEventListener('change', () => {
      clearSelection();
      const isTeam = granteeTypeEl.value === 'team';
      if (qInput) qInput.placeholder = isTeam ? 'Rechercher une équipe…' : 'Rechercher un utilisateur…';
      const badge = document.querySelector('#share-user-sel .img-selected-badge');
      if (badge) badge.textContent = isTeam ? 'Team' : 'User';
    });

    addBtn?.addEventListener('click', async () => {
      if (mode !== 'people') return;
      if (!selected?.Id) {
        showErr(granteeTypeEl?.value === 'team'
          ? 'Recherchez et sélectionnez une équipe'
          : 'Recherchez et sélectionnez un utilisateur');
        qInput?.focus();
        return;
      }
      try {
        const created = await bag.withBusy(addBtn, () => bag.Api.createTemplateShare(key, {
          GranteeType: granteeTypeEl?.value === 'team' ? 'team' : 'user',
          GranteeId: selected.Id,
        }));
        if (created && created.Id) shares = [...shares.filter((s) => s.Id !== created.Id), created];
        else {
          const raw = await bag.Api.templateShares(key);
          shares = Array.isArray(raw) ? raw : [];
        }
        clearSelection();
        renderList();
        setStatus(`${shares.length} destinataire${shares.length > 1 ? 's' : ''}.`);
        await bag.refreshTemplatesVisibilityView(key);
      } catch (err) {
        showErr(err.message || String(err));
      }
    });

    if (mode === 'people') qInput?.focus();
  };

  bag.bindResourceShareHandlers = async function bindResourceShareHandlers(type, key, endpointId) {
    const host = bag.modalHost();
    const errBox = document.getElementById('share-err');
    const listWrap = document.getElementById('share-list-wrap');
    const listEl = document.getElementById('share-list');
    const addBtn = document.getElementById('share-add');
    const qInput = document.getElementById('share-user-q');
    const panel = document.getElementById('share-user-panel');
    const resultsEl = document.getElementById('share-user-results');
    const hintEl = document.getElementById('share-user-hint');
    const wrap = document.getElementById('share-user-wrap');
    const selBox = document.getElementById('share-user-sel');
    const selRef = document.getElementById('share-user-ref');
    const clearBtn = document.getElementById('share-user-clear');

    let directory = [];
    let selected = null;

    const showErr = (msg) => {
      errBox.innerHTML = msg ? `<div class="error-box">${bag.esc(msg)}</div>` : '';
    };
    const hidePanel = () => { panel.hidden = true; };
    const clearSelection = () => {
      selected = null;
      selBox.hidden = true;
      wrap.classList.remove('is-picked');
      qInput.value = '';
      qInput.focus();
    };
    const pickUser = (u) => {
      selected = u;
      selRef.textContent = u.Username;
      selBox.hidden = false;
      wrap.classList.add('is-picked');
      qInput.value = '';
      hidePanel();
      showErr('');
    };
    const renderResults = (q) => {
      const needle = String(q || '').trim().toLowerCase();
      if (!needle) {
        resultsEl.innerHTML = '';
        hintEl.hidden = false;
        hintEl.textContent = directory.length ? 'Saisissez un nom…' : 'Aucun autre utilisateur';
        panel.hidden = false;
        return;
      }
      const matches = directory
        .filter((u) => String(u.Username || '').toLowerCase().includes(needle))
        .slice(0, 12);
      hintEl.hidden = true;
      if (!matches.length) {
        resultsEl.innerHTML = `<div class="img-search-hint muted">Aucun résultat pour « ${bag.esc(q)} »</div>`;
      } else {
        resultsEl.innerHTML = matches.map((u) => `
          <button type="button" class="img-search-item" data-uid="${bag.esc(u.Id)}">
            <div class="img-search-main">
              <span class="img-search-name">${bag.esc(u.Username)}</span>
            </div>
          </button>`).join('');
        resultsEl.querySelectorAll('[data-uid]').forEach((btn) => {
          btn.onclick = () => {
            const id = parseInt(btn.dataset.uid, 10);
            const u = directory.find((x) => Number(x.Id) === id);
            if (u) pickUser(u);
          };
        });
      }
      panel.hidden = false;
    };

    const renderList = (shares) => {
      if (!shares.length) {
        listWrap.hidden = true;
        listEl.innerHTML = '';
        return;
      }
      listWrap.hidden = false;
      listEl.innerHTML = `<table class="data"><tbody>${shares.map((s) => `
        <tr>
          <td>${bag.esc(s.GranteeUsername || s.GranteeUserId)}</td>
          <td class="actions">
            <button type="button" class="btn btn-icon btn-sm btn-danger" data-unshare="${bag.esc(s.Id)}" title="Retirer">
              <span class="btn-ico">${bag.ico('remove')}</span>
            </button>
          </td>
        </tr>`).join('')}</tbody></table>`;
      listEl.querySelectorAll('[data-unshare]').forEach((btn) => {
        btn.onclick = async () => {
          try {
            await bag.withBusy(btn, () => bag.Api.deleteShare(btn.dataset.unshare));
            await refresh();
          } catch (err) {
            showErr(err.message || String(err));
          }
        };
      });
    };

    const refresh = async () => {
      showErr('');
      try {
        const shares = await bag.Api.listShares(type, endpointId, key);
        renderList(Array.isArray(shares) ? shares : []);
      } catch (err) {
        listEl.innerHTML = '';
        listWrap.hidden = true;
        showErr(err.message || String(err));
      }
    };

    try {
      const users = await bag.Api.usersDirectory();
      directory = Array.isArray(users) ? users : [];
    } catch (err) {
      directory = [];
      showErr(err.message || String(err));
    }

    qInput.addEventListener('input', () => renderResults(qInput.value));
    qInput.addEventListener('focus', () => renderResults(qInput.value));
    qInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') hidePanel();
    });
    clearBtn.onclick = () => clearSelection();
    document.addEventListener('click', function onDocClick(e) {
      if (!host.contains(e.target)) return;
      if (wrap.contains(e.target) || selBox.contains(e.target)) return;
      hidePanel();
    });

    addBtn.onclick = async () => {
      if (!selected?.Id) {
        showErr('Recherchez et sélectionnez un utilisateur');
        qInput.focus();
        return;
      }
      try {
        await bag.withBusy(addBtn, () => bag.Api.createShare({
          Type: type,
          EndpointId: endpointId,
          Key: key,
          GranteeUserId: selected.Id,
        }));
        clearSelection();
        await refresh();
      } catch (err) {
        showErr(err.message || String(err));
      }
    };

    await refresh();
    qInput.focus();
  };
}
