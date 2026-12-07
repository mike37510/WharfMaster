import { bag } from '../bag.js';

export function install() {
  const SLUG_RE = /^[a-z0-9][a-z0-9_-]{2,63}$/;
  const isPortKey = (key, label = '') => /PORT/i.test(String(key || '')) || /\bport\b/i.test(String(label || ''));
  const portDefault = (key, label, fallback = '') => (isPortKey(key, label) ? '0' : fallback);
  const RESERVED_KEYS = new Set(['USER', 'USERNAME', 'USERID', 'UUID', 'DATE', 'TIMESTAMP', 'RANDOMPASSWORD', 'INC']);
  const defaultCompose = `services:
  app:
    image: nginx:alpine
    container_name: [[APP_NAME]]
    environment:
      OWNER: "[[user]]"
      APP_PASSWORD: "[[APP_PASSWORD]]"
    ports:
      - "[[HOST_PORT]]:80"
`;

  const sampleBuiltins = () => ({
    user: bag.state.user?.Username || 'demo',
    username: bag.state.user?.Username || 'demo',
    userid: String(bag.state.user?.Id || 1),
    uuid: '550e8400-e29b-41d4-a716-446655440000',
    date: '2026-12-04',
    timestamp: '20261204-120000',
    randompassword: 'ExemplePass123!',
    inc: '1',
  });

  const renderTemplatePreview = (yaml, variables = []) => {
    const values = sampleBuiltins();
    (variables || []).forEach((v) => {
      const key = String(v.Key || '').trim();
      if (!key) return;
      values[key.toLowerCase()] = String(v.Default ?? `${key.toLowerCase()}-demo`);
    });
    return String(yaml || '').replace(/\[\[([A-Za-z0-9_:-]+)\]\]/g, (_m, token) => {
      const raw = String(token || '');
      const [base, arg] = raw.split(':', 2);
      const lower = String(base || '').toLowerCase();
      if (lower === 'randompassword') {
        return arg ? `Pass${arg}!` : values.randompassword;
      }
      if (lower === 'inc') {
        return '1';
      }
      return values[lower] ?? `__${raw}__`;
    });
  };

  const analyzeTemplateDraft = (yaml, variables = []) => {
    const messages = [];
    const declared = new Set();
    const unused = [];
    const missing = new Set();
    (variables || []).forEach((v) => {
      const key = String(v.Key || '').trim().toUpperCase();
      if (key) declared.add(key);
    });
    const seen = new Set();
    const matches = String(yaml || '').matchAll(/\[\[([A-Za-z0-9_:-]+)\]\]/g);
    for (const match of matches) {
      const base = String(match[1] || '').split(':', 1)[0].trim().toUpperCase();
      if (!base || RESERVED_KEYS.has(base)) continue;
      seen.add(base);
      if (!declared.has(base)) missing.add(base);
    }
    declared.forEach((key) => {
      if (!seen.has(key)) unused.push(key);
    });
    if (!/^\s*services\s*:/mi.test(String(yaml || ''))) {
      messages.push({ level: 'error', text: 'Le YAML doit contenir au moins une section services:.' });
    }
    if (missing.size) {
      messages.push({ level: 'error', text: `Variables présentes dans le YAML mais absentes du formulaire: ${Array.from(missing).join(', ')}` });
    }
    if (unused.length) {
      messages.push({ level: 'warn', text: `Variables déclarées mais non utilisées dans le YAML: ${unused.join(', ')}` });
    }
    return messages;
  };

  bag.openTemplateVariablesHelpModal = function openTemplateVariablesHelpModal() {
    bag.closeAppModal?.();
    const host = bag.modalHost();
    host.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal modal-form modal-form-wide" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>Aide variables template</h3>
              <div class="modal-sub">Placeholders <code>[[...]]</code> disponibles dans le Compose et dans les valeurs par défaut</div>
            </div>
            <button type="button" class="icon-btn" data-close-modal title="Fermer" aria-label="Fermer">✕</button>
          </div>

          <div class="section-title">Built-ins automatiques</div>
          <div class="table-wrap" style="margin-bottom:1rem">
            <table class="data">
              <thead><tr><th>Placeholder</th><th>Résultat</th><th>Exemple</th></tr></thead>
              <tbody>
                <tr><td class="mono">[[user]]</td><td>nom du user connecté</td><td class="mono">mike</td></tr>
                <tr><td class="mono">[[username]]</td><td>alias de <code>[[user]]</code></td><td class="mono">mike</td></tr>
                <tr><td class="mono">[[userid]]</td><td>ID numérique du user</td><td class="mono">12</td></tr>
                <tr><td class="mono">[[uuid]]</td><td>UUID aléatoire</td><td class="mono">550e8400-e29b-41d4-a716-446655440000</td></tr>
                <tr><td class="mono">[[date]]</td><td>date du déploiement</td><td class="mono">2026-12-04</td></tr>
                <tr><td class="mono">[[timestamp]]</td><td>horodatage du déploiement</td><td class="mono">20261204-2329</td></tr>
                <tr><td class="mono">[[randompassword]]</td><td>mot de passe aléatoire (24 car. par défaut)</td><td class="mono">S3cr3t...</td></tr>
                <tr><td class="mono">[[randompassword:16]]</td><td>mot de passe aléatoire avec longueur forcée</td><td class="mono">16 caractères</td></tr>
                <tr><td class="mono">[[inc]]</td><td>compteur auto-incrémenté</td><td class="mono">7</td></tr>
                <tr><td class="mono">[[inc:ns]]</td><td>compteur auto-incrémenté par namespace</td><td class="mono">3</td></tr>
              </tbody>
            </table>
          </div>

          <div class="section-title">Variables utilisateur</div>
          <p class="muted" style="margin:0 0 12px">
            Toute variable de la forme <code>[[MA_VARIABLE]]</code> peut devenir un champ du formulaire de déploiement.
            Ajoutez-la dans le YAML puis utilisez <strong>Détecter depuis le YAML</strong>.
          </p>
          <div class="table-wrap" style="margin-bottom:1rem">
            <table class="data">
              <thead><tr><th>Exemple</th><th>Usage</th></tr></thead>
              <tbody>
                <tr><td class="mono">[[APP_NAME]]</td><td>nom de conteneur, hostname, label...</td></tr>
                <tr><td class="mono">[[DB_PASSWORD]]</td><td>mot de passe applicatif</td></tr>
                <tr><td class="mono">[[HOST_PORT]]</td><td>port publié sur l’hôte ; <code>0</code> = auto Docker puis figé</td></tr>
              </tbody>
            </table>
          </div>

          <div class="section-title">Exemples rapides</div>
          <pre class="compose-preview cm-s-wharf" style="margin-bottom:12px">container_name: app-[[user]]-[[inc]]
MYSQL_ROOT_PASSWORD: "[[randompassword:24]]"
ports:
  - "[[HOST_PORT]]:80"
labels:
  deployed_by: "[[user]]"
  deployed_at: "[[timestamp]]"</pre>

          <div class="actions-bar">
            <button type="button" class="btn" data-close-modal>Fermer</button>
          </div>
        </div>
      </div>`;
    bag.bindAppModalChrome();
  };

  bag.templateVisibilityBadge = function templateVisibilityBadge(t) {
    const v = t.Visibility || (t.IsPublic ? 'public' : (t.ShareCount > 0 ? 'shared' : 'private'));
    if (v === 'official' || t.Source === 'official') {
      return '<span class="badge badge-running" title="Catalogue Git officiel"><span class="badge-dot"></span>Officiel</span>';
    }
    if (v === 'public') return '<span class="badge badge-running" title="Visible par tous"><span class="badge-dot"></span>Public</span>';
    if (v === 'shared') return '<span class="badge badge-paused" title="Partagé"><span class="badge-dot"></span>Partagé</span>';
    return '<span class="badge badge-created" title="Privé"><span class="badge-dot"></span>Privé</span>';
  };

  bag.viewTemplates = async function viewTemplates() {
    if (bag.state.route === 'templates/new') {
      bag.showTemplateEditor(null);
      return;
    }
    // Deux univers distincts : locaux (création) vs catalogue communautaire (Git)
    if (!bag.state.templateMode) bag.state.templateMode = 'mine';
    if (bag.state.templateFilter === 'official') bag.state.templateMode = 'community';
    if (bag.state.route === 'templates/official' || String(bag.state.route || '').startsWith('templates/official')) {
      bag.state.templateMode = 'community';
    }
    const mode = bag.state.templateMode === 'community' ? 'community' : 'mine';
    const isOfficial = mode === 'community';
    const filter = isOfficial ? 'official' : (bag.state.templateFilter === 'official' ? 'mine' : (bag.state.templateFilter || 'mine'));
    if (!isOfficial && (bag.state.templateFilter === 'official' || bag.state.templateFilter === '')) {
      bag.state.templateFilter = filter;
    }

    let list = [];
    let officialMeta = null;
    try {
      if (isOfficial) {
        officialMeta = await bag.Api.officialTemplates();
        list = officialMeta?.Items || [];
        // Sync fond si besoin — ne bloque pas l’affichage
        if (officialMeta?.NeedsSync || officialMeta?.SyncStarted) {
          bag.Api.syncOfficialTemplates?.().then((res) => {
            if (res?.Started && !(list || []).length) {
              // Première sync : recharger la liste une fois le miroir prêt (polling léger)
              let tries = 0;
              const poll = () => {
                tries += 1;
                bag.Api.officialTemplates().then((meta) => {
                  if ((meta?.Items || []).length) {
                    if (bag.state.templateMode === 'community') bag.viewTemplates();
                  } else if (tries < 8) {
                    setTimeout(poll, 1500);
                  }
                }).catch(() => {});
              };
              setTimeout(poll, 1200);
            }
          }).catch(() => {});
        }
      } else {
        list = await bag.Api.templates(filter === 'mine' || filter === 'public' || filter === 'shared' ? filter : 'mine');
      }
    } catch (err) {
      bag.root.innerHTML = bag.shell('Templates', `
        ${bag.pageHeader('Templates')}
        <div class="error-box">${bag.esc(err.message || String(err))}</div>`);
      return;
    }
    const rows = (list || []).map((t) => {
      if (isOfficial) {
        const search = `${t.Title} ${t.Slug} ${t.Category} ${t.Description}`.toLowerCase();
        const desc = String(t.Description || '').slice(0, 120) + (String(t.Description || '').length > 120 ? '…' : '');
        return `<tr data-search="${bag.esc(search)}">
          <td>
            <strong><a href="#templates/official/${bag.esc(t.Slug)}">${bag.esc(t.Title || t.Slug)}</a></strong>
            <div class="muted mono" style="font-size:12px">${bag.esc(t.Slug)}${t.Version ? ` · ${bag.esc(t.Version)}` : ''}</div>
          </td>
          <td>${bag.esc(t.Category || '—')}</td>
          <td class="muted" style="max-width:320px">${bag.esc(desc)}</td>
          <td class="actions"><div class="quick-actions">
            ${bag.iconBtn({ deployOfficialTpl: t.Slug, title: 'Déployer (dernière version Git)', icon: 'start', success: true })}
            ${bag.iconBtn({ title: 'Copier dans mes templates', icon: 'copy', info: true, duplicateOfficialTpl: t.Slug })}
          </div></td>
        </tr>`;
      }
      const search = `${t.Title} ${t.Slug} ${t.OwnerUsername} ${t.Description}`.toLowerCase();
      const desc = String(t.Description || '').slice(0, 120) + (String(t.Description || '').length > 120 ? '…' : '');
      return `<tr data-search="${bag.esc(search)}">
        <td>
          <strong><a href="#templates/${t.Id}">${bag.esc(t.Title)}</a></strong>
          <div class="muted mono" style="font-size:12px">${bag.esc(t.Slug)}</div>
        </td>
        <td>${bag.templateVisibilityBadge(t)}</td>
        <td>@${bag.esc(t.OwnerUsername || '?')}</td>
        <td class="muted" style="max-width:280px">${bag.esc(desc)}</td>
        <td class="actions"><div class="quick-actions">
          ${bag.iconBtn({ deployTpl: t.Id, title: 'Déployer', icon: 'start', success: true })}
          ${bag.iconBtn({ title: 'Dupliquer', icon: 'copy', info: true, duplicateTpl: t.Id })}
          ${t.CanManage ? bag.iconBtn({ tag: 'a', href: `#templates/${t.Id}/edit`, title: 'Éditer', icon: 'edit', info: true }) : ''}
          ${t.CanManage ? bag.iconBtn({ title: 'Partager', icon: 'users', info: true, shareType: 'template', shareKey: String(t.Id) }) : ''}
          ${t.CanManage ? bag.iconBtn({ del: t.Id, title: 'Supprimer', icon: 'remove', danger: true }) : ''}
        </div></td>
      </tr>`;
    }).join('');

    const localFilters = [
      ['mine', 'Créés par moi'],
      ['shared', 'Partagés avec moi'],
      ['public', 'Visibles sur l’infra'],
    ].map(([v, label]) =>
      `<button type="button" class="btn btn-sm${filter === v ? ' btn-primary' : ''}" data-tpl-filter="${bag.esc(v)}">${label}</button>`
    ).join(' ');

    const emptyLocal = `<tr><td colspan="5" class="empty">
      <div class="tpl-empty">
        <strong>Aucun template de votre côté</strong>
        <p>Créez un Compose réutilisable, ou partez d’un modèle du catalogue communautaire (bouton « Copier dans mes templates »).</p>
        <div class="tpl-empty-actions">
          <a class="btn btn-info" href="#templates/new">Créer mon template</a>
          <button type="button" class="btn" data-tpl-mode="community">Voir le catalogue</button>
        </div>
      </div>
    </td></tr>`;

    const emptyCommunity = `<tr><td colspan="4" class="empty">
      <div class="tpl-empty">
        <strong>${officialMeta?.SyncStarted || officialMeta?.NeedsSync ? 'Synchronisation en cours…' : 'Catalogue vide'}</strong>
        <p>${officialMeta?.SyncStarted || officialMeta?.NeedsSync
          ? 'Téléchargement du catalogue Git en arrière-plan. La liste apparaîtra automatiquement dans quelques secondes.'
          : 'Aucun template en cache. Réessayez ou créez le vôtre.'}</p>
        <div class="tpl-empty-actions">
          <button type="button" class="btn" data-tpl-mode="mine">Retour à mes templates</button>
        </div>
      </div>
    </td></tr>`;

    bag.root.innerHTML = bag.shell('Templates', `
      ${bag.pageHeader('Templates')}

      <div class="tpl-mode-switch" role="tablist" aria-label="Source des templates">
        <button type="button" role="tab" class="tpl-mode${mode === 'mine' ? ' is-active' : ''}" data-tpl-mode="mine" aria-selected="${mode === 'mine' ? 'true' : 'false'}">
          <span class="tpl-mode-title">Mes templates</span>
          <span class="tpl-mode-sub">Créer, éditer et partager vos propres Compose</span>
        </button>
        <button type="button" role="tab" class="tpl-mode${mode === 'community' ? ' is-active' : ''}" data-tpl-mode="community" aria-selected="${mode === 'community' ? 'true' : 'false'}">
          <span class="tpl-mode-title">Catalogue communautaire</span>
          <span class="tpl-mode-sub">WordPress, bases, etc. — dernière version Git à chaque ouverture</span>
        </button>
      </div>

      ${isOfficial ? `
        <p class="tpl-mode-hint muted">
          Miroir local du
          <a href="https://github.com/${bag.esc(officialMeta?.Repo || 'mike37510/wharfmaster-templates')}" target="_blank" rel="noopener noreferrer">catalogue Git communautaire</a>
          (sync auto ~toutes les 24&nbsp;h, sans bloquer la page).
          ${officialMeta?.SyncedAt ? `Dernière sync : <span class="mono">${bag.esc(bag.fmtTs?.(officialMeta.SyncedAt) || String(officialMeta.SyncedAt))}</span>.` : 'Première synchronisation en arrière-plan…'}
          Utilisez <strong>Copier dans mes templates</strong> pour personnaliser.
        </p>
      ` : `
        <p class="tpl-mode-hint muted">
          Espace personnel : écrivez vos stacks Compose avec des variables <code>[[…]]</code>, puis déployez-les sur vos nœuds.
          Besoin d’un point de départ ? Passez sur <button type="button" class="linkish" data-tpl-mode="community">le catalogue communautaire</button>.
        </p>
      `}

      <div class="toolbar">
        <input class="search" id="filter" type="search" placeholder="${isOfficial ? 'Rechercher dans le catalogue…' : 'Rechercher mes templates…'}" value="${bag.esc(bag.state.filters.templates || '')}">
        ${isOfficial ? '' : `<a class="btn btn-info btn-create" href="#templates/new" title="Créer un template">
          <span class="btn-ico">${bag.ico('plus')}</span><span>Créer un template</span>
        </a>`}
        <div class="spacer"></div>
        ${isOfficial ? '' : `<div class="btn-group" style="display:flex;gap:6px;flex-wrap:wrap">${localFilters}</div>`}
        <span class="muted mono" id="filter-count">${(list || []).length}</span>
      </div>
      <div class="table-wrap"><table class="data">
        <thead><tr>
          <th>Titre</th>
          ${isOfficial ? '<th>Catégorie</th><th>Description</th>' : '<th>Visibilité</th><th>Auteur</th><th>Description</th>'}
          <th></th>
        </tr></thead>
        <tbody>${rows || (isOfficial ? emptyCommunity : emptyLocal)}</tbody>
      </table></div>`);

    bag.bindPagedSearch('templates');
    bag.bindTemplateDuplicateButtons();
    bag.bindOfficialTemplateButtons();
    bag.bindShareButtons();
    bag.bindTemplateDeployButtons();
    const setMode = (next) => {
      bag.state.templateMode = next === 'community' ? 'community' : 'mine';
      bag.state.templateFilter = next === 'community' ? 'official' : 'mine';
      bag.state.filters.templates = '';
      bag.state.route = next === 'community' ? 'templates/official' : 'templates';
      history.replaceState(null, '', next === 'community' ? '#templates/official' : '#templates');
      bag.viewTemplates();
    };
    bag.root.querySelectorAll('[data-tpl-mode]').forEach((btn) => {
      btn.onclick = () => setMode(btn.dataset.tplMode || 'mine');
    });
    bag.root.querySelectorAll('[data-tpl-filter]').forEach((btn) => {
      btn.onclick = () => {
        bag.state.templateMode = 'mine';
        bag.state.templateFilter = btn.dataset.tplFilter || 'mine';
        bag.viewTemplates();
      };
    });
    bag.root.querySelectorAll('[data-del]').forEach((btn) => {
      bag.onBusyClick(btn, async (el) => {
        await bag.Api.deleteTemplate(el.dataset.del);
        await bag.viewTemplates();
      }, { confirm: 'Supprimer ce template ?', minMs: 250 });
    });
  };

  bag.viewTemplateDetail = async function viewTemplateDetail(id) {
    let t;
    try {
      t = await bag.Api.template(id);
    } catch (err) {
      bag.root.innerHTML = bag.shell('Template', `
        ${bag.pageHeader('Template')}
        <div class="error-box">${bag.esc(err.message || String(err))}</div>
        <a class="btn" href="#templates">Retour</a>`);
      return;
    }
    const vars = (t.Variables || []).map((v) =>
      `<tr>
        <td class="mono">${bag.esc(v.Key)}</td>
        <td>${bag.esc(v.Label || v.Key)}</td>
        <td>${bag.esc(v.Type || 'string')}${v.Required ? ' · requis' : ''}</td>
        <td class="mono muted">${bag.esc(v.Default || '')}</td>
      </tr>`
    ).join('');

    bag.root.innerHTML = bag.shell(`Template · ${t.Title}`, `
      ${bag.pageHeader(t.Title, false)}
      <div class="toolbar">
        ${bag.iconBtn({ tag: 'a', href: '#templates', title: 'Retour', icon: 'back' })}
        <div class="quick-actions">
          ${bag.iconBtn({ deployTpl: t.Id, title: 'Déployer', icon: 'start', success: true })}
          ${bag.iconBtn({ title: 'Dupliquer', icon: 'copy', info: true, duplicateTpl: t.Id })}
          ${t.CanManage ? bag.iconBtn({ tag: 'a', href: `#templates/${t.Id}/edit`, title: 'Éditer', icon: 'edit', info: true }) : ''}
          ${t.CanManage ? bag.iconBtn({ title: 'Partager', icon: 'users', info: true, shareType: 'template', shareKey: String(t.Id) }) : ''}
          ${t.CanManage ? bag.iconBtn({ del: t.Id, title: 'Supprimer', icon: 'remove', danger: true }) : ''}
        </div>
      </div>
      <div class="panel" style="margin-bottom:1rem">
        <dl class="kv">
          <dt>Slug</dt><dd class="mono">${bag.esc(t.Slug)}</dd>
          <dt>Visibilité</dt><dd>
            ${bag.templateVisibilityBadge(t)}
            ${t.CanManage ? '<div class="muted" style="font-size:12.5px;margin-top:6px">Modifier via le bouton Partager</div>' : ''}
          </dd>
          <dt>Auteur</dt><dd>@${bag.esc(t.OwnerUsername || '?')}</dd>
          <dt>Créé</dt><dd class="muted">${bag.esc(bag.fmtTs?.(t.CreatedAt) || t.CreatedAt || '—')}</dd>
        </dl>
      </div>
      <div class="section-title">Documentation</div>
      <div class="panel" style="margin-bottom:1rem;white-space:pre-wrap">${bag.esc(t.Description || '')}</div>
      <div class="section-title">Variables</div>
      <div class="table-wrap" style="margin-bottom:1rem">
        <table class="data">
          <thead><tr><th>Clé</th><th>Libellé</th><th>Type</th><th>Défaut</th></tr></thead>
          <tbody>${vars || `<tr><td colspan="4" class="muted">Aucune variable utilisateur (built-ins seuls)</td></tr>`}</tbody>
        </table>
      </div>
      <div class="section-title">Compose</div>
      <pre class="compose-preview cm-s-wharf" id="tpl-compose-preview"></pre>
      <p class="muted" style="margin-top:10px;font-size:12.5px">
        Built-ins : <code>[[user]]</code> <code>[[randompassword]]</code> <code>[[inc]]</code> <code>[[uuid]]</code> <code>[[date]]</code> <code>[[timestamp]]</code>
        ${bag.helpChipHtml('tpl-vars-help-detail', 'Aide variables', 'template-vars')}
      </p>
      <div class="section-title">Historique des versions</div>
      <div class="panel" id="tpl-version-history">Chargement…</div>
    `);

    const preview = document.getElementById('tpl-compose-preview');
    if (preview) {
      if (typeof CodeMirror !== 'undefined' && CodeMirror.runMode) {
        CodeMirror.runMode(t.ComposeYaml || '', 'yaml', preview);
      } else {
        preview.textContent = t.ComposeYaml || '';
      }
    }
    bag.bindShareButtons();
    bag.bindTemplateDeployButtons();
    bag.bindTemplateDuplicateButtons();
    (async () => {
      const host = document.getElementById('tpl-version-history');
      if (!host) return;
      try {
        const versions = await bag.Api.templateVersions(t.Id);
        host.innerHTML = versions.length ? `
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Version</th><th>Quand</th><th>Auteur</th><th>Note</th><th></th></tr></thead>
              <tbody>${versions.map((v) => `
                <tr>
                  <td class="mono">v${bag.esc(v.VersionNo)}</td>
                  <td>${bag.esc(bag.fmtTs?.(v.CreatedAt) || v.CreatedAt || '—')}</td>
                  <td>@${bag.esc(v.CreatedByUsername || '?')}</td>
                  <td>${bag.esc(v.Note || 'Snapshot')}</td>
                  <td class="actions">${t.CanManage ? `<button type="button" class="btn btn-sm" data-restore-version="${v.Id}">Restaurer</button>` : ''}</td>
                </tr>`).join('')}</tbody>
            </table>
          </div>` : '<div class="muted">Aucune version enregistrée.</div>';
        host.querySelectorAll('[data-restore-version]').forEach((btn) => {
          bag.onBusyClick(btn, async (el) => {
            await bag.Api.restoreTemplateVersion(t.Id, el.dataset.restoreVersion);
            await bag.viewTemplateDetail(t.Id);
          }, { confirm: 'Restaurer cette version du template ?', minMs: 300, disableSiblings: false });
        });
      } catch (err) {
        host.innerHTML = `<div class="error-box">${bag.esc(err.message || String(err))}</div>`;
      }
    })();
    bag.bindPageHelp?.();
    bag.root.querySelectorAll('[data-del]').forEach((btn) => {
      bag.onBusyClick(btn, async (el) => {
        await bag.Api.deleteTemplate(el.dataset.del);
        location.hash = '#templates';
      }, { confirm: 'Supprimer ce template ?', minMs: 250 });
    });
  };

  bag.bindTemplateDuplicateButtons = function bindTemplateDuplicateButtons() {
    bag.root.querySelectorAll('[data-duplicate-tpl]').forEach((btn) => {
      bag.onBusyClick(btn, async (el) => {
        const created = await bag.Api.duplicateTemplate(el.dataset.duplicateTpl);
        bag.state.templateReturnToListOnSave = String(created.Id || '');
        location.hash = `#templates/${created.Id}/edit`;
      }, { minMs: 250, disableSiblings: false });
    });
  };

  bag.bindOfficialTemplateButtons = function bindOfficialTemplateButtons() {
    bag.root.querySelectorAll('[data-deploy-official-tpl]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const slug = btn.dataset.deployOfficialTpl;
        if (slug) bag.openDeployOfficialTemplate(slug);
      });
    });
    bag.root.querySelectorAll('[data-duplicate-official-tpl]').forEach((btn) => {
      bag.onBusyClick(btn, async (el) => {
        const created = await bag.Api.duplicateOfficialTemplate(el.dataset.duplicateOfficialTpl);
        bag.state.templateReturnToListOnSave = String(created.Id || '');
        bag.state.templateFilter = '';
        location.hash = `#templates/${created.Id}/edit`;
      }, { minMs: 300, disableSiblings: false });
    });
  };

  bag.bindTemplateDeployButtons = function bindTemplateDeployButtons() {
    bag.root.querySelectorAll('[data-deploy-tpl]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.dataset.deployTpl;
        if (id) bag.openDeployTemplate(id);
      });
    });
  };

  /** Fiche officielle : fetch live de la dernière version Git (compose inclus). */
  bag.viewOfficialTemplateDetail = async function viewOfficialTemplateDetail(slug) {
    bag.root.innerHTML = bag.shell('Template officiel', `
      ${bag.pageHeader('Template officiel')}
      <div class="panel muted">Récupération de la dernière version depuis Git…</div>`);
    let t;
    try {
      t = await bag.Api.officialTemplate(slug);
    } catch (err) {
      bag.root.innerHTML = bag.shell('Template officiel', `
        ${bag.pageHeader('Template officiel')}
        <div class="error-box">${bag.esc(err.message || String(err))}</div>
        <a class="btn" href="#templates/official">Retour aux officiels</a>`);
      return;
    }
    const vars = (t.Variables || []).map((v) =>
      `<tr>
        <td class="mono">${bag.esc(v.Key)}</td>
        <td>${bag.esc(v.Label || v.Key)}</td>
        <td>${bag.esc(v.Type || 'string')}${v.Required ? ' · requis' : ''}</td>
        <td class="mono muted">${bag.esc(v.Default || '')}</td>
      </tr>`
    ).join('');

    bag.root.innerHTML = bag.shell(`Officiel · ${t.Title}`, `
      ${bag.pageHeader(t.Title, false)}
      <div class="toolbar">
        ${bag.iconBtn({ tag: 'a', href: '#templates/official', title: 'Retour', icon: 'back' })}
        <div class="quick-actions">
          ${bag.iconBtn({ deployOfficialTpl: t.Slug, title: 'Déployer', icon: 'start', success: true })}
          ${bag.iconBtn({ title: 'Dupliquer chez moi', icon: 'copy', info: true, duplicateOfficialTpl: t.Slug })}
        </div>
      </div>
      <div class="panel" style="margin-bottom:1rem">
        <dl class="kv">
          <dt>Slug</dt><dd class="mono">${bag.esc(t.Slug)}</dd>
          <dt>Source</dt><dd>${bag.templateVisibilityBadge(t)} · Git <code>${bag.esc(t.Repo || '')}@${bag.esc(t.Branch || 'main')}</code></dd>
          <dt>Version</dt><dd class="mono">${bag.esc(t.Version || '—')}</dd>
          <dt>Catégorie</dt><dd>${bag.esc(t.Category || '—')}</dd>
          <dt>Auteur</dt><dd>@${bag.esc(t.Author || t.OwnerUsername || 'WharfMaster')}</dd>
        </dl>
      </div>
      <div class="section-title">Documentation</div>
      <div class="panel" style="margin-bottom:1rem;white-space:pre-wrap">${bag.esc(t.Description || '')}</div>
      <div class="section-title">Variables</div>
      <div class="table-wrap" style="margin-bottom:1rem">
        <table class="data">
          <thead><tr><th>Clé</th><th>Libellé</th><th>Type</th><th>Défaut</th></tr></thead>
          <tbody>${vars || `<tr><td colspan="4" class="muted">Aucune variable utilisateur (built-ins seuls)</td></tr>`}</tbody>
        </table>
      </div>
      <div class="section-title">Compose (dernière version Git)</div>
      <pre class="compose-preview cm-s-wharf" id="tpl-compose-preview"></pre>
    `);

    const preview = document.getElementById('tpl-compose-preview');
    if (preview) {
      if (typeof CodeMirror !== 'undefined' && CodeMirror.runMode) {
        CodeMirror.runMode(t.ComposeYaml || '', 'yaml', preview);
      } else {
        preview.textContent = t.ComposeYaml || '';
      }
    }
    bag.bindOfficialTemplateButtons();
    bag.bindPageHelp?.();
  };

  bag.openDeployOfficialTemplate = async function openDeployOfficialTemplate(slug) {
    let t;
    try {
      t = await bag.Api.officialTemplate(slug);
    } catch (err) {
      alert(err.message || String(err));
      return;
    }
    if (bag.Api.isAllEndpoints?.() || !bag.Api.getEndpointId?.()) {
      alert('Choisissez un nœud pour déployer');
      return;
    }
    bag.closeAppModal?.();
    if (location.hash === `#templates/official/${slug}/deploy`) {
      history.replaceState(null, '', `#templates/official/${slug}`);
      bag.state.route = `templates/official/${slug}`;
    }
    const host = bag.modalHost();
    const fields = (t.Variables || []).map((v) => {
      const inputType = v.Type === 'password' ? 'password' : (v.Type === 'number' ? 'number' : 'text');
      const isArea = v.Type === 'text';
      const req = v.Required ? ' <span class="req">*</span>' : '';
      const isPort = /PORT/i.test(v.Key || '') || /port/i.test(v.Label || '');
      const defVal = isPort
        ? '0'
        : ((v.Default !== undefined && v.Default !== null && v.Default !== '') ? v.Default : '');
      const field = isArea
        ? `<textarea id="dv-${bag.esc(v.Key)}" rows="2">${bag.esc(defVal)}</textarea>`
        : `<input id="dv-${bag.esc(v.Key)}" type="${inputType}" value="${bag.esc(defVal)}" autocomplete="off"${isPort ? ' min="0"' : ''}>`;
      const portHint = isPort
        ? '<p class="field-hint muted"><code>0</code> = Docker choisit un port libre, puis le fige dans la stack déployée.</p>'
        : '';
      return `<div class="form-group">
        <label class="field-label">${bag.esc(v.Label || v.Key)}${req}</label>
        ${field}
        ${v.Help ? `<p class="field-hint muted">${bag.esc(v.Help)}</p>` : portHint}
      </div>`;
    }).join('');

    host.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal modal-form" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>Déployer « ${bag.esc(t.Title)} »</h3>
              <div class="modal-sub">Officiel · ${bag.esc(t.Version || '?')} · nœud ${bag.esc(bag.endpointLabel?.(bag.Api.getEndpointId()) || bag.Api.getEndpointId())}</div>
            </div>
            <button type="button" class="icon-btn" data-close-modal title="Fermer">✕</button>
          </div>
          <div id="deploy-err"></div>
          <p class="muted" style="margin:0 0 12px;font-size:13px">${bag.esc(String(t.Description || '').slice(0, 200))}</p>
          <div class="form-group">
            <label class="field-label">Nom de la stack</label>
            <input id="dv-stack-name" class="mono" placeholder="auto : ${bag.esc(t.Slug)}-N" autocomplete="off">
            <p class="field-hint muted">Laisser vide pour ${bag.esc(t.Slug)}-[[inc]]</p>
          </div>
          ${fields || '<p class="muted">Aucune variable à saisir.</p>'}
          <div class="form-group">
            <label class="field-inline" style="gap:8px;cursor:pointer">
              <input type="checkbox" id="dv-pull">
              <span>Pull des images au déploiement</span>
            </label>
          </div>
          <div class="actions-bar">
            <button type="button" class="btn btn-primary" id="dv-go">Déployer</button>
            <button type="button" class="btn" data-close-modal>Annuler</button>
          </div>
        </div>
      </div>`;
    bag.bindAppModalChrome();

    bag.onBusyClick(document.getElementById('dv-go'), async () => {
      const errBox = document.getElementById('deploy-err');
      errBox.innerHTML = '';
      const Values = {};
      for (const v of (t.Variables || [])) {
        const el = document.getElementById(`dv-${v.Key}`);
        const val = el?.value ?? '';
        if (v.Required && !String(val).trim()) {
          errBox.innerHTML = `<div class="error-box">Champ requis : ${bag.esc(v.Label || v.Key)}</div>`;
          return;
        }
        Values[v.Key] = val;
      }
      const Name = document.getElementById('dv-stack-name')?.value?.trim() || '';
      const PullImages = !!document.getElementById('dv-pull')?.checked;
      try {
        // Re-fetch latest at deploy time is done server-side
        const res = await bag.Api.deployOfficialTemplate(t.Slug, {
          Name: Name || undefined,
          EndpointId: bag.Api.getEndpointId(),
          Values,
          PullImages,
        });
        bag.closeAppModal();
        const sid = res?.Stack?.Id;
        location.hash = sid ? `#stacks/${sid}` : '#stacks';
      } catch (err) {
        errBox.innerHTML = `<div class="error-box">${bag.esc(err.message)}</div>`;
      }
    }, { minMs: 400, disableSiblings: false });
  };

  bag.showTemplateEditor = async function showTemplateEditor(idOrExisting) {
    let existing = null;
    if (idOrExisting && typeof idOrExisting === 'object') {
      existing = idOrExisting;
    } else if (idOrExisting) {
      try {
        existing = await bag.Api.template(idOrExisting);
      } catch (err) {
        bag.root.innerHTML = bag.shell('Template', `<div class="error-box">${bag.esc(err.message)}</div>`);
        return;
      }
      if (!existing.CanManage) {
        location.hash = `#templates/${existing.Id}`;
        return;
      }
    }
    const isEdit = !!(existing && existing.Id);
    const returnToListAfterSave = isEdit && String(bag.state.templateReturnToListOnSave || '') === String(existing?.Id || '');
    const vars = Array.isArray(existing?.Variables) ? existing.Variables : [
      { Key: 'APP_NAME', Label: 'Nom de l’application', Type: 'string', Required: true, Default: '', Help: '' },
      { Key: 'APP_PASSWORD', Label: 'Mot de passe', Type: 'password', Required: true, Default: '[[randompassword]]', Help: '' },
      { Key: 'HOST_PORT', Label: 'Port hôte', Type: 'number', Required: true, Default: '0', Help: '0 = auto Docker, figé après déploiement' },
    ];

    bag.root.innerHTML = bag.shell(isEdit ? 'Modifier le template' : 'Nouveau template', `
      ${bag.pageHeader(isEdit ? 'Modifier le template' : 'Nouveau template', false)}
      <div id="tpl-err"></div>
      <div class="form-group">
        <label class="field-label">Titre <span class="req">*</span></label>
        <input id="tpl-title" value="${bag.esc(existing?.Title || '')}" placeholder="ex. WordPress simple" maxlength="80">
      </div>
      <div class="form-group">
        <label class="field-label">Slug <span class="req">*</span></label>
        <input id="tpl-slug" class="mono" value="${bag.esc(existing?.Slug || '')}" placeholder="ex. wordpress-simple" ${isEdit ? '' : ''}>
        <p class="field-hint muted">Identifiant unique : 3–64 car., <code>a-z 0-9 _ -</code>. L’auteur (@${bag.esc(bag.state.user?.Username || '')}) reste affiché partout.</p>
      </div>
      <div class="form-group">
        <label class="field-label">Description / documentation <span class="req">*</span></label>
        <textarea id="tpl-desc" rows="4" placeholder="Expliquez ce que fait le template, les prérequis, les ports… (min. 20 caractères)">${bag.esc(existing?.Description || '')}</textarea>
      </div>
      <div class="form-group">
        <label class="field-inline" style="gap:8px;cursor:pointer;align-items:flex-start">
          <input type="checkbox" id="tpl-public" ${existing?.IsPublic ? 'checked' : ''} style="margin-top:3px">
          <span>
            <strong>Toute l’infra</strong>
            <span class="muted" style="display:block;font-size:12.5px;margin-top:2px;font-weight:400">
              Décoché = aucun partage (défaut). Vous pourrez aussi gérer ça plus tard via Partager.
            </span>
          </span>
        </label>
      </div>
      <div class="form-group">
        <label class="field-label">Fichier Compose <span class="req">*</span></label>
        <div class="code-editor code-editor-yaml">
          <div class="code-editor-bar">
            <span class="yaml-hint muted">YAML · placeholders <code>[[VAR]]</code> / built-ins</span>
            ${bag.helpChipHtml('tpl-vars-help', 'Aide variables', 'template-vars')}
          </div>
          <textarea id="tpl-file">${bag.esc(existing?.ComposeYaml || defaultCompose)}</textarea>
        </div>
      </div>
      <div class="section-title">Variables à remplir au déploiement</div>
      <div class="toolbar env-toolbar">
        <button type="button" class="btn btn-sm" id="add-tvar">+ Variable</button>
        <button type="button" class="btn btn-sm" id="detect-tvar">Détecter depuis le YAML</button>
        <button type="button" class="btn btn-sm" id="preview-tpl">Aperçu rendu</button>
      </div>
      <div class="env-list" id="tvar-list"></div>
      <div id="tpl-validation" style="margin-top:12px"></div>
      <div class="actions-bar" style="margin-top:18px">
        <button class="btn btn-primary" id="tpl-save">${isEdit ? 'Enregistrer' : 'Créer le template'}</button>
        ${isEdit ? '<button type="button" class="btn" id="tpl-duplicate">Dupliquer</button>' : ''}
        <button type="button" class="btn" id="tpl-cancel" style="margin-left:8px">Annuler</button>
      </div>
    `);

    const list = document.getElementById('tvar-list');
    const addVarRow = (v = {}) => {
      const key = v.Key || '';
      const label = v.Label || '';
      const def = isPortKey(key, label)
        ? '0'
        : ((v.Default !== undefined && v.Default !== null && String(v.Default) !== '')
          ? String(v.Default)
          : '');
      const type = v.Type || (isPortKey(key, label) ? 'number' : 'string');
      const row = document.createElement('div');
      row.className = 'tvar-card';
      row.innerHTML = `
        <div class="tvar-card-top">
          <label class="tvar-field tvar-field-key">
            <span class="tvar-field-lab">Clé</span>
            <input class="tvar-key mono" placeholder="APP_NAME" value="${bag.esc(key)}" autocomplete="off" spellcheck="false">
          </label>
          <label class="tvar-field tvar-field-grow">
            <span class="tvar-field-lab">Libellé</span>
            <input class="tvar-label" placeholder="Nom affiché" value="${bag.esc(label)}" autocomplete="off">
          </label>
          <label class="tvar-field tvar-field-type">
            <span class="tvar-field-lab">Type</span>
            <select class="tvar-type">
              <option value="string"${type === 'string' ? ' selected' : ''}>string</option>
              <option value="password"${type === 'password' ? ' selected' : ''}>password</option>
              <option value="number"${type === 'number' ? ' selected' : ''}>number</option>
              <option value="text"${type === 'text' ? ' selected' : ''}>text</option>
            </select>
          </label>
          <button type="button" class="icon-btn tvar-remove" title="Retirer" aria-label="Retirer">✕</button>
        </div>
        <div class="tvar-card-bottom">
          <label class="tvar-field tvar-field-grow">
            <span class="tvar-field-lab">Valeur par défaut</span>
            <input class="tvar-default mono" placeholder="0 pour un port · [[randompassword]] · [[user]]" value="${bag.esc(def)}" autocomplete="off">
          </label>
          <label class="tvar-req-lab" title="Obligatoire au déploiement">
            <input type="checkbox" class="tvar-req"${v.Required ? ' checked' : ''}>
            <span>requis</span>
          </label>
        </div>`;
      const keyInp = row.querySelector('.tvar-key');
      const defInp = row.querySelector('.tvar-default');
      const typeSel = row.querySelector('.tvar-type');
      const syncPortDefaults = () => {
        const k = keyInp?.value?.trim() || '';
        const lab = row.querySelector('.tvar-label')?.value || '';
        if (!isPortKey(k, lab)) return;
        if (typeSel && typeSel.value === 'string') typeSel.value = 'number';
        if (defInp) defInp.value = '0';
      };
      keyInp?.addEventListener('change', syncPortDefaults);
      keyInp?.addEventListener('blur', syncPortDefaults);
      row.querySelector('.tvar-remove')?.addEventListener('click', () => row.remove());
      list?.appendChild(row);
    };
    vars.forEach(addVarRow);

    const titleEl = document.getElementById('tpl-title');
    const slugEl = document.getElementById('tpl-slug');
    if (!isEdit) {
      titleEl?.addEventListener('input', () => {
        if (slugEl.dataset.touched === '1') return;
        const s = titleEl.value.toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 64);
        slugEl.value = s;
      });
      slugEl?.addEventListener('input', () => { slugEl.dataset.touched = '1'; });
    }

    const ta = document.getElementById('tpl-file');
    const yamlEditor = typeof bag.mountYamlEditor === 'function'
      ? bag.mountYamlEditor(ta)
      : null;
    const readCompose = () => (yamlEditor ? yamlEditor.getValue() : (ta?.value || ''));
    const readVariables = () => {
      const out = [];
      list?.querySelectorAll('.tvar-card').forEach((row) => {
        const Key = row.querySelector('.tvar-key')?.value?.trim().toUpperCase() || '';
        if (!Key) return;
        out.push({
          Key,
          Label: row.querySelector('.tvar-label')?.value?.trim() || Key,
          Type: row.querySelector('.tvar-type')?.value || 'string',
          Required: !!row.querySelector('.tvar-req')?.checked,
          Default: row.querySelector('.tvar-default')?.value ?? '',
        });
      });
      return out;
    };
    const refreshValidation = () => {
      const host = document.getElementById('tpl-validation');
      if (!host) return;
      const messages = analyzeTemplateDraft(readCompose(), readVariables());
      host.innerHTML = messages.length ? messages.map((m) =>
        `<div class="${m.level === 'error' ? 'error-box' : 'info-box'}" style="margin-bottom:8px">${bag.esc(m.text)}</div>`
      ).join('') : '<div class="info-box">Validation rapide OK: YAML cohérent avec les variables déclarées.</div>';
    };

    document.getElementById('add-tvar')?.addEventListener('click', () => addVarRow({}));
    bag.bindPageHelp?.();
    document.getElementById('preview-tpl')?.addEventListener('click', () => {
      const rendered = renderTemplatePreview(readCompose(), readVariables());
      bag.closeAppModal?.();
      const host = bag.modalHost();
      host.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal modal-form modal-form-wide" role="dialog" aria-modal="true">
            <div class="modal-head">
              <div>
                <h3>Aperçu rendu du template</h3>
                <div class="modal-sub">Simulation avec built-ins et valeurs par défaut</div>
              </div>
              <button type="button" class="icon-btn" data-close-modal title="Fermer" aria-label="Fermer">✕</button>
            </div>
            <pre class="compose-preview cm-s-wharf">${bag.esc(rendered)}</pre>
            <div class="actions-bar">
              <button type="button" class="btn" data-close-modal>Fermer</button>
            </div>
          </div>
        </div>`;
      bag.bindAppModalChrome();
    });
    document.getElementById('detect-tvar')?.addEventListener('click', () => {
      const text = readCompose();
      const re = /\[\[([A-Za-z0-9_:-]+)\]\]/g;
      const found = new Set();
      let m;
      while ((m = re.exec(text))) {
        const base = m[1].split(':')[0].toLowerCase();
        if (RESERVED_KEYS.has(base.toUpperCase())) continue;
        const key = m[1].toUpperCase();
        if (/^[A-Z][A-Z0-9_]*$/.test(key)) found.add(key);
      }
      const existingKeys = new Set();
      list?.querySelectorAll('.tvar-key').forEach((inp) => {
        const k = inp.value.trim().toUpperCase();
        if (k) existingKeys.add(k);
      });
      found.forEach((key) => {
        if (existingKeys.has(key)) return;
        const port = isPortKey(key);
        addVarRow({
          Key: key,
          Label: port ? 'Port hôte' : key,
          Type: port ? 'number' : 'string',
          Required: true,
          Default: port ? '0' : '',
          Help: port ? '0 = auto Docker, figé après déploiement' : '',
        });
      });
      refreshValidation();
    });
    document.getElementById('tpl-duplicate')?.addEventListener('click', async () => {
      if (!existing?.Id) return;
      const created = await bag.Api.duplicateTemplate(existing.Id);
      bag.state.templateReturnToListOnSave = String(created.Id || '');
      location.hash = `#templates/${created.Id}/edit`;
    });

    document.getElementById('tpl-cancel').onclick = () => {
      if (returnToListAfterSave) bag.state.templateReturnToListOnSave = '';
      location.hash = isEdit ? `#templates/${existing.Id}` : '#templates';
    };
    list?.addEventListener('input', refreshValidation);
    list?.addEventListener('change', refreshValidation);
    ta?.addEventListener('input', refreshValidation);
    refreshValidation();

    bag.onBusyClick(document.getElementById('tpl-save'), async () => {
      const errBox = document.getElementById('tpl-err');
      errBox.innerHTML = '';
      const Title = titleEl.value.trim();
      const Slug = slugEl.value.trim().toLowerCase();
      const Description = document.getElementById('tpl-desc').value.trim();
      const ComposeYaml = readCompose();
      const IsPublic = !!document.getElementById('tpl-public')?.checked;
      if (Title.length < 3) {
        errBox.innerHTML = `<div class="error-box">Titre requis (3–80 caractères).</div>`;
        return;
      }
      if (!SLUG_RE.test(Slug)) {
        errBox.innerHTML = `<div class="error-box">Slug invalide (3–64, a-z 0-9 _ -).</div>`;
        return;
      }
      if (Description.length < 20) {
        errBox.innerHTML = `<div class="error-box">Description trop courte (min. 20 caractères) — documentez le template.</div>`;
        return;
      }
      if (!ComposeYaml.trim()) {
        errBox.innerHTML = `<div class="error-box">Compose requis.</div>`;
        return;
      }
      const validationMessages = analyzeTemplateDraft(ComposeYaml, readVariables());
      const hardErrors = validationMessages.filter((m) => m.level === 'error');
      if (hardErrors.length) {
        errBox.innerHTML = hardErrors.map((m) => `<div class="error-box">${bag.esc(m.text)}</div>`).join('');
        return;
      }
      const Variables = [];
      let varErr = '';
      list?.querySelectorAll('.tvar-card').forEach((row) => {
        const Key = row.querySelector('.tvar-key')?.value?.trim().toUpperCase() || '';
        if (!Key) return;
        if (!/^[A-Z][A-Z0-9_]*$/.test(Key)) {
          varErr = `Clé invalide : ${Key}`;
          return;
        }
        let Label = row.querySelector('.tvar-label')?.value?.trim() || Key;
        let Type = row.querySelector('.tvar-type')?.value || 'string';
        let Default = row.querySelector('.tvar-default')?.value ?? '';
        let Help = '';
        if (isPortKey(Key, Label)) {
          if (Default === '') Default = '0';
          if (Type === 'string') Type = 'number';
          if (!Help) Help = '0 = auto Docker, figé après déploiement';
          if (Label === Key) Label = 'Port hôte';
        }
        Variables.push({
          Key,
          Label,
          Type,
          Required: !!row.querySelector('.tvar-req')?.checked,
          Default,
          Help,
        });
      });
      if (varErr) {
        errBox.innerHTML = `<div class="error-box">${bag.esc(varErr)}</div>`;
        return;
      }
      try {
        const payload = { Title, Slug, Description, ComposeYaml, Variables, IsPublic };
        if (isEdit) {
          await bag.Api.updateTemplate(existing.Id, payload);
          if (returnToListAfterSave) {
            bag.state.templateReturnToListOnSave = '';
            location.hash = '#templates';
          } else {
            location.hash = `#templates/${existing.Id}`;
          }
        } else {
          const created = await bag.Api.createTemplate(payload);
          location.hash = `#templates/${created.Id}`;
        }
      } catch (err) {
        errBox.innerHTML = `<div class="error-box">${bag.esc(err.message)}</div>`;
      }
    }, { minMs: 300, disableSiblings: false });
  };

  bag.openDeployTemplate = async function openDeployTemplate(id) {
    let t;
    try {
      t = await bag.Api.template(id);
    } catch (err) {
      alert(err.message || String(err));
      if (String(location.hash || '').includes('/deploy')) location.hash = '#templates';
      return;
    }
    if (bag.Api.isAllEndpoints?.() || !bag.Api.getEndpointId?.()) {
      alert('Choisissez un nœud pour déployer');
      if (String(location.hash || '').includes('/deploy')) location.hash = `#templates/${id}`;
      return;
    }
    bag.closeAppModal?.();
    // Deep-link #templates/id/deploy → rester sur la fiche sans re-route (sinon closeAppModal).
    if (location.hash === `#templates/${id}/deploy`) {
      history.replaceState(null, '', `#templates/${id}`);
      bag.state.route = `templates/${id}`;
    }
    const host = bag.modalHost();
    const fields = (t.Variables || []).map((v) => {
      const inputType = v.Type === 'password' ? 'password' : (v.Type === 'number' ? 'number' : 'text');
      const isArea = v.Type === 'text';
      const req = v.Required ? ' <span class="req">*</span>' : '';
      const isPort = /PORT/i.test(v.Key || '') || /port/i.test(v.Label || '');
      // Ports hôte : toujours 0 (Docker choisit, puis figé) — ignore l’ancien défaut stocké.
      const defVal = isPort
        ? '0'
        : ((v.Default !== undefined && v.Default !== null && v.Default !== '') ? v.Default : '');
      const field = isArea
        ? `<textarea id="dv-${bag.esc(v.Key)}" rows="2">${bag.esc(defVal)}</textarea>`
        : `<input id="dv-${bag.esc(v.Key)}" type="${inputType}" value="${bag.esc(defVal)}" autocomplete="off"${isPort ? ' min="0"' : ''}>`;
      const portHint = isPort
        ? '<p class="field-hint muted"><code>0</code> = Docker choisit un port libre, puis le fige dans la stack déployée.</p>'
        : '';
      return `<div class="form-group">
        <label class="field-label">${bag.esc(v.Label || v.Key)}${req}</label>
        ${field}
        ${v.Help ? `<p class="field-hint muted">${bag.esc(v.Help)}</p>` : portHint}
      </div>`;
    }).join('');

    host.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal modal-form" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>Déployer « ${bag.esc(t.Title)} »</h3>
              <div class="modal-sub">par @${bag.esc(t.OwnerUsername)} · nœud ${bag.esc(bag.endpointLabel?.(bag.Api.getEndpointId()) || bag.Api.getEndpointId())}</div>
            </div>
            <button type="button" class="icon-btn" data-close-modal title="Fermer">✕</button>
          </div>
          <div id="deploy-err"></div>
          <p class="muted" style="margin:0 0 12px;font-size:13px">${bag.esc(String(t.Description || '').slice(0, 200))}</p>
          <div class="form-group">
            <label class="field-label">Nom de la stack</label>
            <input id="dv-stack-name" class="mono" placeholder="auto : ${bag.esc(t.Slug)}-N" autocomplete="off">
            <p class="field-hint muted">Laisser vide pour ${bag.esc(t.Slug)}-[[inc]]</p>
          </div>
          ${fields || '<p class="muted">Aucune variable à saisir.</p>'}
          <div class="form-group">
            <label class="field-inline" style="gap:8px;cursor:pointer">
              <input type="checkbox" id="dv-pull">
              <span>Pull des images au déploiement</span>
            </label>
          </div>
          <div class="actions-bar">
            <button type="button" class="btn btn-primary" id="dv-go">Déployer</button>
            <button type="button" class="btn" data-close-modal>Annuler</button>
          </div>
        </div>
      </div>`;
    bag.bindAppModalChrome();

    bag.onBusyClick(document.getElementById('dv-go'), async () => {
      const errBox = document.getElementById('deploy-err');
      errBox.innerHTML = '';
      const Values = {};
      for (const v of (t.Variables || [])) {
        const el = document.getElementById(`dv-${v.Key}`);
        const val = el?.value ?? '';
        if (v.Required && !String(val).trim()) {
          errBox.innerHTML = `<div class="error-box">Champ requis : ${bag.esc(v.Label || v.Key)}</div>`;
          return;
        }
        Values[v.Key] = val;
      }
      const Name = document.getElementById('dv-stack-name')?.value?.trim() || '';
      const PullImages = !!document.getElementById('dv-pull')?.checked;
      try {
        const res = await bag.Api.deployTemplate(t.Id, {
          Name: Name || undefined,
          EndpointId: bag.Api.getEndpointId(),
          Values,
          PullImages,
        });
        bag.closeAppModal();
        const sid = res?.Stack?.Id;
        location.hash = sid ? `#stacks/${sid}` : '#stacks';
      } catch (err) {
        errBox.innerHTML = `<div class="error-box">${bag.esc(err.message)}</div>`;
      }
    }, { minMs: 400, disableSiblings: false });
  };

  /** Prefill editor from a running stack (save as template). */
  bag.openSaveStackAsTemplate = async function openSaveStackAsTemplate(stack, composeContent) {
    const env = Array.isArray(stack?.Env) ? stack.Env : [];
    const suggestedVars = env
      .map((e) => {
        const key = String(e.name || e.Name || '').toUpperCase();
        if (!key || !/^[A-Z][A-Z0-9_]*$/.test(key)) return null;
        const port = isPortKey(key);
        return {
          Key: key,
          Label: port ? 'Port hôte' : key,
          Type: port ? 'number' : (/PASS|SECRET|TOKEN|KEY/i.test(key) ? 'password' : 'string'),
          Required: true,
          Default: port ? '0' : '',
          Help: port ? '0 = auto Docker, figé après déploiement' : '',
        };
      })
      .filter(Boolean);
    const slugBase = String(stack?.Name || 'stack')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50);
    await bag.showTemplateEditor({
      Title: `Template ${stack?.Name || ''}`.trim(),
      Slug: `${slugBase}-tpl`,
      Description: `Template créé depuis la stack « ${stack?.Name || ''} ». Complétez cette description (min. 20 caractères) avant d’enregistrer.`,
      ComposeYaml: composeContent || '',
      Variables: suggestedVars,
      IsPublic: false,
    });
  };
}
