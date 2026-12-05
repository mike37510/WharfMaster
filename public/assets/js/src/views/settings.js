import { bag } from '../bag.js';

export function install() {
  bag.openBackupHelpModal = function openBackupHelpModal() {
    bag.closeAppModal?.();
    const host = bag.modalHost();
    host.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal modal-form modal-form-wide" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h3>Aide backup / restore</h3>
              <div class="modal-sub">Ce qui est sauvegardé, ce qui ne l’est pas, et comment repartir</div>
            </div>
            <button type="button" class="icon-btn" data-close-modal title="Fermer" aria-label="Fermer">✕</button>
          </div>
          <div class="table-wrap" style="margin-bottom:1rem">
            <table class="data">
              <thead><tr><th>Inclus</th><th>Non inclus</th></tr></thead>
              <tbody>
                <tr>
                  <td>SQLite, utilisateurs, équipes, ACL, stacks, templates, registres, audit, métriques, settings, Compose, Dockerfiles, secret JWT</td>
                  <td>Volumes Docker réels sur les hôtes, images Docker, filesystem complet des conteneurs</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="section-title">Usage conseillé</div>
          <ol style="margin:0 0 12px;padding-left:1.2em">
            <li>Utiliser <strong>Créer et conserver</strong> (10 derniers sur le serveur) et/ou <strong>Télécharger</strong>.</li>
            <li>Garder aussi une copie hors du serveur WharfMaster.</li>
            <li>Avant reprise : <strong>Analyser</strong> puis <strong>Préparer restauration</strong> (staging + commandes, sans écraser le live).</li>
            <li>Arrêter l’app, appliquer les commandes, redémarrer — suivre aussi <code>RESTORE.md</code>.</li>
          </ol>
          <div class="actions-bar">
            <button type="button" class="btn" data-close-modal>Fermer</button>
          </div>
        </div>
      </div>`;
    bag.bindAppModalChrome();
  };

  bag.viewSettings = async function viewSettings() {
    await bag.loadPublicUrl();
    let settings = {};
    try { settings = await bag.Api.settings(); } catch (_) { settings = {}; }
    bag.state.publicUrl = settings.PublicURL || bag.state.publicUrl || '';
    bag.state.portsHostUrl = settings.PortsHostURL || settings.HostURL || bag.state.portsHostUrl || '';
    if (settings.TrivyEnabled != null) bag.state.trivyEnabled = !!settings.TrivyEnabled;
    const fallback = `${window.location.protocol}//${window.location.hostname}`;
    const chartHours = bag.metricChartHours();
    const retentionDays = bag.metricRetentionDays();
    const isAdmin = Number(bag.state.user?.Role) === 1;
    bag.root.innerHTML = bag.shell('Paramètres', `
      ${bag.pageHeader('Paramètres', false)}
      ${bag.settingsSubnav('settings')}
      <div id="settings-err"></div>
      <div class="panel" style="max-width:720px; margin-bottom:16px">
        <div class="section-title" style="margin-top:0">URLs (rôles distincts)</div>
        <p class="muted" style="margin:0 0 14px">
          Deux adresses différentes : celle de la console WharfMaster (script d’ajout de nœuds),
          et celle de l’hôte Docker pour les liens de ports publiés.
        </p>
        <div class="form-group">
          <label class="field-label">URL WharfMaster</label>
          <input id="public-url" type="text" placeholder="https://dockermanager.example.com" value="${bag.esc(bag.state.publicUrl)}">
          <p class="field-hint muted">Utilisée dans la commande <code>install.sh</code> / <code>--url</code> pour enrôler un agent. Vide = origine du navigateur.</p>
        </div>
        <div class="form-group">
          <label class="field-label">URL hôte des ports</label>
          <input id="ports-host-url" type="text" placeholder="https://nas.lan" value="${bag.esc(bag.state.portsHostUrl)}">
          <p class="field-hint muted">Base des liens cliquables dans Conteneurs / Stacks. Un nœud peut surcharger via son « URL publique ». Vide = <code>${bag.esc(fallback)}</code>.</p>
        </div>
        <div class="info-box">
          Exemple ports : <code>https://nas.lan</code> + port <code>8080</code> → <code>https://nas.lan:8080</code>.
          Exemple agent : <code>https://dockermanager.example.com</code> dans <code>curl …/agent/install.sh</code>.
        </div>
      </div>
      <div class="panel" style="max-width:720px; margin-bottom:16px">
        <div class="section-title" style="margin-top:0">Historique &amp; courbes</div>
        <p class="muted" style="margin:0 0 14px">
          Relevés du tableau de bord et des conteneurs (CPU / RAM / réseau) stockés en SQLite.
          Les courbes utilisent la même fenêtre glissante et la même rétention partout.
        </p>
        <div class="form-group">
          <label class="field-label" for="metrics-chart-hours">Fenêtre des courbes (heures)</label>
          <input id="metrics-chart-hours" type="number" min="1" max="168" step="1" value="${bag.esc(chartHours)}" placeholder="72">
          <p class="field-hint muted">Ex. 72 = dernières 72 h sur le dashboard et les modales conteneur (1–168).</p>
        </div>
        <div class="form-group">
          <label class="field-label" for="metrics-retention-days">Rétention en base (jours)</label>
          <input id="metrics-retention-days" type="number" min="7" max="365" step="1" value="${bag.esc(retentionDays)}" placeholder="90">
          <p class="field-hint muted">Conservation des relevés (7–365). Défaut 90 jours — partagée dashboard / conteneurs.</p>
        </div>
      </div>
      ${isAdmin ? `
      <div class="panel" style="max-width:720px; margin-bottom:16px">
        <div class="section-title" style="margin-top:0">Scan CVE (Trivy)</div>
        <p class="muted" style="margin:0 0 14px">
          Active ou désactive les scans CVE : à l’ouverture de la page Images (cache 24&nbsp;h, comme la vérif. de mises à jour),
          et avis non bloquant à la création de conteneurs / stacks.
          ${settings.TrivyInstalled === false
            ? '<br><span class="badge badge-warn">Binaire Trivy non détecté sur cette instance</span>'
            : ''}
        </p>
        <label class="field-label" style="display:flex;align-items:center;gap:8px;margin-bottom:0">
          <input type="checkbox" id="trivy-enabled" ${settings.TrivyEnabled !== false ? 'checked' : ''}>
          Activer le scan CVE Trivy
        </label>
      </div>` : ''}
      <div class="panel" style="max-width:720px">
        <div class="actions-bar">
          <button class="btn btn-primary" id="save-settings">Enregistrer</button>
        </div>
      </div>
      ${isAdmin ? `
      <div class="panel" style="max-width:960px; margin-top:16px">
        <div class="section-title" style="margin-top:0">Sauvegarde / reprise</div>
        <p class="muted" style="margin:0 0 14px">
          Archive ZIP pour repartir après un incident : base SQLite (utilisateurs, nœuds, stacks, registres, paramètres, audit, métriques),
          fichiers Compose, Dockerfiles enregistrés, secret JWT. Les volumes Docker et images ne sont pas inclus.
        </p>
        <div class="info-box" style="margin-bottom:14px">
          Les 10 derniers backups peuvent rester sur le serveur (<code>var/backups</code>). La restauration est assistée
          (staging + checklist) — aucun écrasement live de SQLite/JWT depuis l’UI. Conservez aussi une copie hors serveur.
        </div>
        <div class="actions-bar" style="gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary" id="backup-store">Créer et conserver</button>
          <button type="button" class="btn" id="backup-full">Télécharger</button>
          <button type="button" class="btn" id="backup-sqlite" title="Base seule">SQLite uniquement</button>
          ${bag.helpChipHtml('backup-help', 'Aide backup / restore', 'backup')}
        </div>
        <div class="section-title">Backups conservés</div>
        <p class="muted" style="margin:0 0 10px;font-size:12px" id="backup-library-meta">Chargement…</p>
        <div class="table-wrap" style="margin-bottom:14px;overflow-x:auto">
          <table class="data" id="backup-library-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Taille</th>
                <th>Auteur</th>
                <th>Version</th>
                <th class="actions-col"></th>
              </tr>
            </thead>
            <tbody id="backup-library-body">
              <tr><td colspan="5" class="muted">Chargement…</td></tr>
            </tbody>
          </table>
        </div>
        <div class="form-group" style="margin-top:14px">
          <label class="field-label">Analyser un backup externe</label>
          <div class="file-pick-row">
            <button type="button" class="btn" id="backup-import-trigger">Choisir une archive ZIP</button>
            <span class="muted mono" id="backup-import-name">Aucun fichier choisi</span>
          </div>
          <input id="backup-import-file" type="file" accept=".zip,application/zip" hidden>
          <p class="field-hint muted">Contrôle la structure ZIP, le manifeste et les fichiers attendus sans rien restaurer automatiquement.</p>
          <div class="actions-bar" style="margin-top:10px">
            <button type="button" class="btn" id="backup-inspect">Analyser l’archive</button>
          </div>
        </div>
        <p class="muted" id="backup-status" style="margin:10px 0 0;font-size:12px"></p>
        <div id="backup-inspect-result" style="margin-top:14px"></div>
        <div id="backup-prepare-result" style="margin-top:14px"></div>
      </div>` : ''}
    `);
    bag.onBusyClick(document.getElementById('save-settings'), async () => {
      const publicUrl = document.getElementById('public-url').value.trim();
      const portsHostUrl = document.getElementById('ports-host-url').value.trim();
      const hours = parseInt(document.getElementById('metrics-chart-hours').value, 10);
      const days = parseInt(document.getElementById('metrics-retention-days').value, 10);
      const errBox = document.getElementById('settings-err');
      errBox.innerHTML = '';
      if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
        errBox.innerHTML = `<div class="error-box">Fenêtre des courbes : entre 1 et 168 heures.</div>`;
        return;
      }
      if (!Number.isFinite(days) || days < 7 || days > 365) {
        errBox.innerHTML = `<div class="error-box">Rétention : entre 7 et 365 jours.</div>`;
        return;
      }
      const trivyEl = document.getElementById('trivy-enabled');
      const payload = {
        PublicURL: publicUrl,
        PortsHostURL: portsHostUrl,
        MetricsChartHours: hours,
        MetricsRetentionDays: days,
      };
      if (trivyEl) payload.TrivyEnabled = !!trivyEl.checked;
      try {
        const saved = await bag.Api.updateSettings(payload);
        bag.state.publicUrl = saved.PublicURL || '';
        bag.state.portsHostUrl = saved.PortsHostURL || saved.HostURL || '';
        bag.state.metricsChartHours = Number(saved.MetricsChartHours) || hours;
        bag.state.metricsRetentionDays = Number(saved.MetricsRetentionDays) || days;
        if (saved.TrivyEnabled != null) bag.state.trivyEnabled = !!saved.TrivyEnabled;
        bag.metricCache.scope = '';
        bag.metricCache.series = [];
        errBox.innerHTML = `<div class="info-box">Paramètres enregistrés.</div>`;
      } catch (err) {
        errBox.innerHTML = `<div class="error-box">${bag.esc(err.message)}</div>`;
      }
    }, { disableSiblings: false, minMs: 250 });

    const backupStatus = document.getElementById('backup-status');
    const backupFileInput = document.getElementById('backup-import-file');
    const backupFileName = document.getElementById('backup-import-name');
    const prepareOut = document.getElementById('backup-prepare-result');
    document.getElementById('backup-import-trigger')?.addEventListener('click', () => backupFileInput?.click());
    backupFileInput?.addEventListener('change', () => {
      const f = backupFileInput.files?.[0];
      if (backupFileName) backupFileName.textContent = f ? f.name : 'Aucun fichier choisi';
    });

    const renderInspectResult = (out, res, title) => {
      const manifest = res.Manifest || {};
      const warnings = Array.isArray(res.Warnings) ? res.Warnings : [];
      const errors = Array.isArray(res.Errors) ? res.Errors : [];
      const preview = Array.isArray(res.EntriesPreview) ? res.EntriesPreview : [];
      out.innerHTML = `
        ${res.Ok ? `<div class="info-box">${bag.esc(title || 'Archive exploitable pour une reprise guidée.')}</div>` : '<div class="error-box">Archive incomplète ou incohérente.</div>'}
        ${errors.map((m) => `<div class="error-box" style="margin-top:8px">${bag.esc(m)}</div>`).join('')}
        ${warnings.map((m) => `<div class="info-box" style="margin-top:8px">${bag.esc(m)}</div>`).join('')}
        <div class="panel" style="margin-top:12px">
          <div class="section-title" style="margin-top:0">Manifest</div>
          <dl class="kv">
            <dt>Version app</dt><dd>${bag.esc(manifest.version || manifest.config?.version || '—')}</dd>
            <dt>Créé le</dt><dd>${bag.esc(manifest.createdAt || '—')}</dd>
            <dt>Créé par</dt><dd>${bag.esc(manifest.createdBy || '—')}</dd>
            <dt>Entrées ZIP</dt><dd>${bag.esc(String(res.EntryCount || 0))}</dd>
          </dl>
          <div class="section-title">Checklist restauration</div>
          <pre class="compose-preview cm-s-wharf" style="white-space:pre-wrap">${bag.esc(res.RestoreGuide || '')}</pre>
          <div class="section-title">Aperçu archive</div>
          <pre class="compose-preview cm-s-wharf" style="white-space:pre-wrap">${bag.esc(preview.join('\n'))}</pre>
        </div>`;
    };

    const renderPrepareResult = (res) => {
      if (!prepareOut) return;
      const warnings = Array.isArray(res.Warnings) ? res.Warnings : [];
      const errors = Array.isArray(res.Errors) ? res.Errors : [];
      const checklist = Array.isArray(res.Checklist) ? res.Checklist : [];
      const commands = Array.isArray(res.Commands) ? res.Commands : [];
      prepareOut.innerHTML = `
        ${res.Ok
          ? '<div class="info-box">Staging prêt. Les fichiers live (SQLite / JWT) n’ont PAS été modifiés.</div>'
          : '<div class="error-box">Préparation incomplète — vérifiez les erreurs avant toute reprise.</div>'}
        ${errors.map((m) => `<div class="error-box" style="margin-top:8px">${bag.esc(m)}</div>`).join('')}
        ${warnings.map((m) => `<div class="info-box" style="margin-top:8px">${bag.esc(m)}</div>`).join('')}
        <div class="panel" style="margin-top:12px">
          <div class="section-title" style="margin-top:0">Préparation restauration</div>
          <dl class="kv">
            <dt>Staging</dt><dd class="mono">${bag.esc(res.StagingPath || '—')}</dd>
            <dt>Entrées</dt><dd>${bag.esc(String(res.EntryCount || 0))}</dd>
          </dl>
          <div class="section-title">Checklist</div>
          <ol style="margin:0 0 12px;padding-left:1.2rem">
            ${checklist.map((c) => `<li>${bag.esc(c)}</li>`).join('')}
          </ol>
          <div class="section-title">Commandes prêtes à coller</div>
          <pre class="compose-preview cm-s-wharf" style="white-space:pre-wrap">${bag.esc(commands.join('\n'))}</pre>
          <div class="section-title">Guide RESTORE.md</div>
          <pre class="compose-preview cm-s-wharf" style="white-space:pre-wrap">${bag.esc(res.RestoreGuide || '')}</pre>
        </div>`;
    };

    const loadBackupLibrary = async () => {
      const body = document.getElementById('backup-library-body');
      const meta = document.getElementById('backup-library-meta');
      if (!body) return;
      try {
        const data = await bag.Api.listStoredBackups();
        const items = Array.isArray(data.Items) ? data.Items : [];
        const keep = Number(data.Keep) || 10;
        if (meta) {
          meta.textContent = items.length
            ? `${items.length} backup${items.length > 1 ? 's' : ''} (conservation max. ${keep})`
            : `Aucun backup conservé (max. ${keep})`;
        }
        if (!items.length) {
          body.innerHTML = '<tr><td colspan="5" class="muted">Aucun backup conservé pour l’instant.</td></tr>';
          return;
        }
        body.innerHTML = items.map((item) => `
          <tr data-backup-id="${bag.esc(item.Id)}">
            <td class="cell-nowrap muted">${bag.esc(bag.fmtTs(item.CreatedAt))}</td>
            <td class="cell-nowrap">${bag.esc(bag.formatBytes(item.Size || 0))}</td>
            <td>${bag.esc(item.CreatedBy || '—')}</td>
            <td class="cell-nowrap muted">${bag.esc(item.Version || '—')}</td>
            <td class="actions">
              <div class="quick-actions" style="flex-wrap:wrap;gap:4px">
                <button type="button" class="btn btn-sm" data-backup-dl="${bag.esc(item.Id)}">Télécharger</button>
                <button type="button" class="btn btn-sm" data-backup-inspect="${bag.esc(item.Id)}">Analyser</button>
                <button type="button" class="btn btn-sm" data-backup-prepare="${bag.esc(item.Id)}">Préparer restauration</button>
                <button type="button" class="btn btn-sm btn-danger" data-backup-del="${bag.esc(item.Id)}">Supprimer</button>
              </div>
            </td>
          </tr>`).join('');
      } catch (err) {
        if (meta) meta.textContent = '';
        body.innerHTML = `<tr><td colspan="5" class="muted">${bag.esc(err.message || 'Impossible de lister les backups')}</td></tr>`;
      }
    };

    const runBackup = async (format) => {
      const errBox = document.getElementById('settings-err');
      if (errBox) errBox.innerHTML = '';
      if (backupStatus) backupStatus.textContent = 'Préparation de l’archive…';
      try {
        const res = await bag.Api.downloadBackup(format);
        if (backupStatus) {
          backupStatus.textContent = `Téléchargé : ${res.filename} (${bag.formatBytes(res.size)})`;
        }
      } catch (err) {
        if (backupStatus) backupStatus.textContent = '';
        if (errBox) errBox.innerHTML = `<div class="error-box">${bag.esc(err.message || 'Backup impossible')}</div>`;
      }
    };

    const fullBtn = document.getElementById('backup-full');
    const sqliteBtn = document.getElementById('backup-sqlite');
    const storeBtn = document.getElementById('backup-store');
    const inspectBtn = document.getElementById('backup-inspect');
    bag.bindPageHelp?.();
    if (isAdmin) loadBackupLibrary();
    if (fullBtn) bag.onBusyClick(fullBtn, () => runBackup('zip'), { disableSiblings: false, minMs: 300 });
    if (sqliteBtn) bag.onBusyClick(sqliteBtn, () => runBackup('sqlite'), { disableSiblings: false, minMs: 300 });
    if (storeBtn) bag.onBusyClick(storeBtn, async () => {
      const errBox = document.getElementById('settings-err');
      if (errBox) errBox.innerHTML = '';
      if (backupStatus) backupStatus.textContent = 'Création et conservation du backup…';
      try {
        const item = await bag.Api.createStoredBackup();
        if (backupStatus) {
          backupStatus.textContent = `Conservé : ${item.Filename || item.Id} (${bag.formatBytes(item.Size || 0)})`;
        }
        await loadBackupLibrary();
      } catch (err) {
        if (backupStatus) backupStatus.textContent = '';
        if (errBox) errBox.innerHTML = `<div class="error-box">${bag.esc(err.message || 'Création impossible')}</div>`;
      }
    }, { disableSiblings: false, minMs: 300 });

    document.getElementById('backup-library-body')?.addEventListener('click', async (ev) => {
      const t = ev.target;
      if (!(t instanceof HTMLElement)) return;
      const errBox = document.getElementById('settings-err');
      const inspectOut = document.getElementById('backup-inspect-result');
      const dlId = t.getAttribute('data-backup-dl');
      const inspectId = t.getAttribute('data-backup-inspect');
      const prepareId = t.getAttribute('data-backup-prepare');
      const delId = t.getAttribute('data-backup-del');
      if (errBox) errBox.innerHTML = '';
      try {
        if (dlId) {
          if (backupStatus) backupStatus.textContent = 'Téléchargement…';
          const res = await bag.Api.downloadStoredBackup(dlId);
          if (backupStatus) backupStatus.textContent = `Téléchargé : ${res.filename} (${bag.formatBytes(res.size)})`;
          return;
        }
        if (inspectId) {
          if (backupStatus) backupStatus.textContent = 'Analyse du backup conservé…';
          if (prepareOut) prepareOut.innerHTML = '';
          const res = await bag.Api.inspectStoredBackup(inspectId);
          if (backupStatus) backupStatus.textContent = `Analyse terminée : ${res.Filename || inspectId}`;
          if (inspectOut) renderInspectResult(inspectOut, res, 'Backup conservé analysé.');
          return;
        }
        if (prepareId) {
          if (backupStatus) backupStatus.textContent = 'Préparation du staging de restauration…';
          if (inspectOut) inspectOut.innerHTML = '';
          const res = await bag.Api.prepareStoredRestore(prepareId);
          if (backupStatus) {
            backupStatus.textContent = res.Ok
              ? `Staging prêt : ${res.StagingPath || prepareId}`
              : 'Préparation avec erreurs — voir le détail.';
          }
          renderPrepareResult(res);
          return;
        }
        if (delId) {
          if (!window.confirm('Supprimer ce backup conservé sur le serveur ?')) return;
          if (backupStatus) backupStatus.textContent = 'Suppression…';
          await bag.Api.deleteStoredBackup(delId);
          if (backupStatus) backupStatus.textContent = 'Backup supprimé.';
          if (prepareOut) prepareOut.innerHTML = '';
          await loadBackupLibrary();
        }
      } catch (err) {
        if (backupStatus) backupStatus.textContent = '';
        if (errBox) errBox.innerHTML = `<div class="error-box">${bag.esc(err.message || 'Action impossible')}</div>`;
      }
    });

    if (inspectBtn) bag.onBusyClick(inspectBtn, async () => {
      const errBox = document.getElementById('settings-err');
      const out = document.getElementById('backup-inspect-result');
      const file = backupFileInput?.files?.[0];
      if (errBox) errBox.innerHTML = '';
      if (out) out.innerHTML = '';
      if (prepareOut) prepareOut.innerHTML = '';
      if (!file) {
        if (errBox) errBox.innerHTML = '<div class="error-box">Sélectionnez une archive ZIP à analyser.</div>';
        return;
      }
      if (backupStatus) backupStatus.textContent = `Analyse de ${file.name}…`;
      try {
        const res = await bag.Api.inspectBackup(file);
        if (backupStatus) backupStatus.textContent = `Analyse terminée : ${res.Filename}`;
        if (out) renderInspectResult(out, res);
      } catch (err) {
        if (backupStatus) backupStatus.textContent = '';
        if (errBox) errBox.innerHTML = `<div class="error-box">${bag.esc(err.message || 'Analyse impossible')}</div>`;
      }
    }, { disableSiblings: false, minMs: 300 });
  }

  bag.viewSettingsAuth = async function viewSettingsAuth() {
    if (Number(bag.state.user?.Role) !== 1) {
      location.hash = '#settings';
      return;
    }
    let settings = {};
    try { settings = await bag.Api.settings(); } catch (_) { settings = {}; }
    const ldap = settings.Ldap || {};
    const method = Number(settings.AuthenticationMethod) === 2 || ldap.Enabled ? 'ldap' : 'local';
    bag.root.innerHTML = bag.shell('Authentification', `
      ${bag.pageHeader('Authentification', false)}
      ${bag.settingsSubnav('settings/auth')}
      <div id="settings-err"></div>
      <div class="panel" style="max-width:720px; margin-bottom:16px">
        <div class="section-title" style="margin-top:0">Méthode</div>
        <p class="muted" style="margin:0 0 14px">
          Mode actuel : <strong>${method === 'ldap' ? 'Active Directory / LDAP' : 'Comptes locaux'}</strong>.
          Les comptes locaux (admin bootstrap) restent utilisables même avec LDAP activé.
        </p>
        <label class="field-label" style="display:flex;align-items:center;gap:8px;margin-bottom:0">
          <input type="checkbox" id="ldap-enabled" ${ldap.Enabled ? 'checked' : ''}> Activer l’authentification Active Directory / LDAP
        </label>
      </div>
      <div class="panel" style="max-width:720px">
        <div class="section-title" style="margin-top:0">Active Directory / LDAP</div>
        <p class="muted" style="margin:0 0 14px">
          Connectez WharfMaster à votre domaine. Mappez les groupes AD via le champ « Groupe AD » des équipes.
        </p>
        <div class="form-group">
          <label class="field-label">Hôte</label>
          <input id="ldap-host" value="${bag.esc(ldap.Host || '')}" placeholder="dc.example.com">
        </div>
        <div class="form-group" style="display:flex;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:120px">
            <label class="field-label">Port</label>
            <input id="ldap-port" type="number" value="${bag.esc(ldap.Port || 389)}">
          </div>
          <label class="field-label" style="display:flex;align-items:center;gap:6px;margin-top:22px">
            <input type="checkbox" id="ldap-tls" ${ldap.UseTls ? 'checked' : ''}> StartTLS
          </label>
          <label class="field-label" style="display:flex;align-items:center;gap:6px;margin-top:22px">
            <input type="checkbox" id="ldap-ssl" ${ldap.UseSsl ? 'checked' : ''}> LDAPS
          </label>
        </div>
        <div class="form-group">
          <label class="field-label">Base DN</label>
          <input id="ldap-base" value="${bag.esc(ldap.BaseDn || '')}" placeholder="DC=example,DC=com">
        </div>
        <div class="form-group">
          <label class="field-label">Bind DN (compte service)</label>
          <input id="ldap-bind" value="${bag.esc(ldap.BindDn || '')}" placeholder="CN=svc-wharf,OU=Service,DC=example,DC=com">
        </div>
        <div class="form-group">
          <label class="field-label">Mot de passe bind ${ldap.BindPasswordSet ? '<span class="muted">(laisser vide pour conserver)</span>' : ''}</label>
          <input id="ldap-pass" type="password" autocomplete="new-password" placeholder="${ldap.BindPasswordSet ? '••••••••' : ''}">
        </div>
        <div class="form-group">
          <label class="field-label">Filtre utilisateur</label>
          <input id="ldap-filter" value="${bag.esc(ldap.UserFilter || '(sAMAccountName={username})')}">
        </div>
        <div class="form-group">
          <label class="field-label">Attribut username</label>
          <input id="ldap-attr" value="${bag.esc(ldap.UsernameAttr || 'sAMAccountName')}">
        </div>
        <div class="actions-bar">
          <button class="btn btn-primary" id="save-auth">Enregistrer</button>
        </div>
      </div>
    `, { subtitle: 'Connexion locale et Active Directory' });

    bag.onBusyClick(document.getElementById('save-auth'), async () => {
      const errBox = document.getElementById('settings-err');
      errBox.innerHTML = '';
      const ldapPass = document.getElementById('ldap-pass').value;
      const payload = {
        Ldap: {
          Enabled: document.getElementById('ldap-enabled').checked,
          Host: document.getElementById('ldap-host').value.trim(),
          Port: parseInt(document.getElementById('ldap-port').value, 10) || 389,
          UseTls: document.getElementById('ldap-tls').checked,
          UseSsl: document.getElementById('ldap-ssl').checked,
          BaseDn: document.getElementById('ldap-base').value.trim(),
          BindDn: document.getElementById('ldap-bind').value.trim(),
          UserFilter: document.getElementById('ldap-filter').value.trim(),
          UsernameAttr: document.getElementById('ldap-attr').value.trim(),
        },
      };
      if (ldapPass) payload.Ldap.BindPassword = ldapPass;
      try {
        await bag.Api.updateSettings(payload);
        errBox.innerHTML = `<div class="info-box">Paramètres d’authentification enregistrés.</div>`;
      } catch (err) {
        errBox.innerHTML = `<div class="error-box">${bag.esc(err.message)}</div>`;
      }
    }, { disableSiblings: false, minMs: 250 });
  }

  bag.loadPublicUrl = async function loadPublicUrl() {
    try {
      const s = await bag.Api.settings();
      bag.state.publicUrl = s.PublicURL || '';
      bag.state.portsHostUrl = s.PortsHostURL || s.HostURL || '';
      if (s.MetricsChartHours != null) bag.state.metricsChartHours = Number(s.MetricsChartHours) || 72;
      if (s.MetricsRetentionDays != null) bag.state.metricsRetentionDays = Number(s.MetricsRetentionDays) || 90;
      if (s.TrivyEnabled != null) bag.state.trivyEnabled = !!s.TrivyEnabled;
    } catch (_) {
      bag.state.publicUrl = '';
      bag.state.portsHostUrl = '';
    }
  }

}
