export const Api = (() => {
  const TOKEN_KEY = 'dm_jwt';
  const ENDPOINT_KEY = 'dm_endpoint_id';

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function getEndpointId() {
    const n = parseInt(localStorage.getItem(ENDPOINT_KEY) || '1', 10);
    // 0 = « Tous les nœuds » (vue agrégée lecture seule)
    if (Number.isFinite(n) && n >= 0) return n;
    return 1;
  }

  function setEndpointId(id) {
    const n = parseInt(String(id), 10);
    if (Number.isFinite(n) && n >= 0) localStorage.setItem(ENDPOINT_KEY, String(n));
  }

  function isAllEndpoints() {
    return getEndpointId() === 0;
  }

  async function downloadBinary(url, fallbackName, accept) {
    const headers = { Accept: accept || 'application/zip' };
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      let msg = res.statusText;
      try {
        const data = await res.json();
        if (data && data.message) msg = data.message;
      } catch (_) {
        try { msg = await res.text() || msg; } catch (__) {}
      }
      const err = new Error(msg || 'Téléchargement impossible');
      err.status = res.status;
      throw err;
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?([^";]+)"?/i);
    const filename = (m && m[1]) || fallbackName;
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
    return { filename, size: blob.size };
  }

  async function request(path, options = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (options.body && !(options.body instanceof FormData) && !headers['Content-Type'] && !options.raw) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(path, Object.assign({}, options, { headers }));
    const text = await res.text();
    let data = null;
    if (options.text) {
      data = text;
    } else if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    if (!res.ok) {
      const msg = (data && data.message) || text || res.statusText;
      const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  const dockerOn = (endpointId, path, options = {}) => {
    const id = parseInt(String(endpointId), 10);
    if (!Number.isFinite(id) || id < 1) {
      return Promise.reject(new Error('Choisissez un nœud pour cette action'));
    }
    return request(`/api/endpoints/${id}/docker${path}`, options);
  };

  const docker = (path, options = {}) => {
    if (isAllEndpoints()) {
      return Promise.reject(new Error('Choisissez un nœud pour cette action'));
    }
    return dockerOn(getEndpointId(), path, options);
  };

  return {
    get ENDPOINT_ID() { return getEndpointId(); },
    getEndpointId,
    setEndpointId,
    isAllEndpoints,
    getToken,
    setToken,
    request,
    docker,
    dockerOn,
    status: () => request('/api/status'),
    appUpdate: () => request('/api/system/app-update'),
    host: () => request('/api/system/host'),
    metricsHistory: (scope = 'ep:1', opts = {}) => {
      const q = new URLSearchParams({ scope: String(scope || 'ep:1') });
      if (opts.hours != null) q.set('hours', String(opts.hours));
      else q.set('days', String(opts.days != null ? opts.days : 90));
      q.set('points', String(opts.points != null ? opts.points : 180));
      if (opts.until != null && Number(opts.until) > 0) q.set('until', String(Math.floor(Number(opts.until))));
      return request(`/api/metrics/history?${q.toString()}`);
    },
    metricsSample: (payload) =>
      request('/api/metrics/sample', { method: 'POST', body: JSON.stringify(payload) }),
    adminCheck: () => request('/api/users/admin/check'),
    adminInit: (Username, Password) =>
      request('/api/users/admin/init', { method: 'POST', body: JSON.stringify({ Username, Password }) }),
    auth: (Username, Password) =>
      request('/api/auth', { method: 'POST', body: JSON.stringify({ Username, Password }) }),
    me: () => request('/api/users/me'),
    settings: () => request('/api/settings'),
    updateSettings: (payload) =>
      request('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
    diagnostics: () => request('/api/system/diagnostics'),
    /** Aggregated infra graph (endpoints, stacks, networks, containers, links). */
    topology: (opts = {}) => {
      const q = new URLSearchParams();
      if (opts.endpointId != null && Number(opts.endpointId) > 0) {
        q.set('endpointId', String(opts.endpointId));
      }
      if (opts.scope) q.set('scope', String(opts.scope));
      if (opts.includeStopped === false || opts.includeStopped === 0 || opts.includeStopped === '0') {
        q.set('includeStopped', '0');
      }
      const qs = q.toString();
      return request(`/api/topology${qs ? `?${qs}` : ''}`);
    },
    inspectBackup: (file) => {
      const fd = new FormData();
      fd.append('backup', file);
      return request('/api/backup/inspect', { method: 'POST', body: fd });
    },
    listStoredBackups: () => request('/api/backups'),
    createStoredBackup: () => request('/api/backups', { method: 'POST', body: '{}' }),
    deleteStoredBackup: (id) => request(`/api/backups/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    inspectStoredBackup: (id) =>
      request(`/api/backups/${encodeURIComponent(id)}/inspect`, { method: 'POST', body: '{}' }),
    prepareStoredRestore: (id) =>
      request(`/api/backups/${encodeURIComponent(id)}/prepare-restore`, { method: 'POST', body: '{}' }),
    /** Full ZIP backup (admin). Triggers browser download. */
    downloadBackup: async (format = 'zip') => {
      const q = format && format !== 'zip' ? `?format=${encodeURIComponent(format)}` : '';
      const accept = format === 'sqlite' ? 'application/x-sqlite3' : 'application/zip';
      const fallback = `wharfmaster-backup.${format === 'sqlite' ? 'sqlite' : 'zip'}`;
      return downloadBinary(`/api/backup${q}`, fallback, accept);
    },
    downloadStoredBackup: (id) =>
      downloadBinary(
        `/api/backups/${encodeURIComponent(id)}/download`,
        'wharfmaster-backup.zip',
        'application/zip'
      ),
    users: () => request('/api/users'),
    usersDirectory: () => request('/api/users/directory'),
    createUser: (Username, Password, Role = 2) =>
      request('/api/users', { method: 'POST', body: JSON.stringify({ Username, Password, Role }) }),
    deleteUser: (id) => request(`/api/users/${id}`, { method: 'DELETE' }),
    changePassword: (id, payload) =>
      request(`/api/users/${id}/passwd`, { method: 'PUT', body: JSON.stringify(payload) }),
    listUserTokens: (id) => request(`/api/users/${id}/tokens`),
    createUserToken: (id, payload) =>
      request(`/api/users/${id}/tokens`, { method: 'POST', body: JSON.stringify(payload) }),
    revokeUserToken: (id, tid) =>
      request(`/api/users/${id}/tokens/${tid}`, { method: 'DELETE' }),
    listShares: (type, endpointId, key) => {
      const q = new URLSearchParams({
        type: String(type),
        endpointId: String(endpointId),
        key: String(key),
      });
      return request(`/api/shares?${q.toString()}`);
    },
    createShare: (payload) =>
      request('/api/shares', { method: 'POST', body: JSON.stringify(payload) }),
    deleteShare: (id) => request(`/api/shares/${id}`, { method: 'DELETE' }),
    endpoints: () => request('/api/endpoints'),
    nodes: () => request('/api/nodes'),
    joinTokenMeta: () => request('/api/nodes/join-token'),
    createJoinToken: (payload = {}) =>
      request('/api/nodes/join-token', { method: 'POST', body: JSON.stringify(payload) }),
    rotateJoinToken: (payload = {}) =>
      request('/api/nodes/join-token/rotate', { method: 'POST', body: JSON.stringify(payload) }),
    /** ZIP pack (Dockerfile, compose, sources, .env) for manual agent deploy. */
    downloadAgentBundle: async (payload = {}) => {
      const headers = {
        Accept: 'application/zip',
        'Content-Type': 'application/json',
      };
      const token = getToken();
      if (token) headers.Authorization = 'Bearer ' + token;
      const res = await fetch('/api/nodes/agent-bundle', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let msg = res.statusText;
        try {
          const data = await res.json();
          if (data && data.message) msg = data.message;
        } catch (_) {
          try { msg = await res.text() || msg; } catch (__) {}
        }
        const err = new Error(msg || 'Téléchargement pack agent impossible');
        err.status = res.status;
        throw err;
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename="?([^";]+)"?/i);
      const nameHint = String(payload.NodeName || payload.nodeName || 'agent').replace(/[^\w.-]+/g, '-');
      const filename = (m && m[1]) || `wharfmaster-agent-${nameHint}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return { filename, size: blob.size };
    },
    unlinkNode: (id) => request(`/api/nodes/${id}`, { method: 'DELETE' }),
    updateNode: (id, payload) =>
      request(`/api/nodes/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    disableNode: (id) => request(`/api/nodes/${id}/disable`, { method: 'POST', body: '{}' }),
    enableNode: (id) => request(`/api/nodes/${id}/enable`, { method: 'POST', body: '{}' }),
    pingNode: (id) => request(`/api/nodes/${id}/ping`, { method: 'POST', body: '{}' }),
    audit: (opts = {}) => {
      const q = new URLSearchParams();
      q.set('limit', String(opts.limit ?? 100));
      q.set('offset', String(opts.offset ?? 0));
      if (opts.action) q.set('action', opts.action);
      return request(`/api/audit?${q.toString()}`);
    },
    containerLogs: (id, opts = {}) => {
      const q = new URLSearchParams();
      const tail = opts.tail ?? 300;
      q.set('tail', String(tail));
      q.set('timestamps', opts.timestamps === false ? 'false' : 'true');
      q.set('stdout', opts.stdout === false ? 'false' : 'true');
      q.set('stderr', opts.stderr === false ? 'false' : 'true');
      q.set('annotate', opts.annotate === false ? 'false' : 'true');
      if (opts.since != null && Number(opts.since) > 0) q.set('since', String(Math.floor(Number(opts.since))));
      return request(
        `/api/endpoints/${getEndpointId()}/containers/${encodeURIComponent(id)}/logs?${q.toString()}`,
        { text: true },
      );
    },
    containerExec: (id, command, shell = '/bin/sh', cwd = '', opts = {}) =>
      request(`/api/endpoints/${getEndpointId()}/containers/${encodeURIComponent(id)}/exec`, {
        method: 'POST',
        body: JSON.stringify({
          command,
          shell,
          cwd,
          cols: opts.cols || 120,
          rows: opts.rows || 40,
          tty: opts.tty !== false,
          timeout: opts.timeout || 45,
        }),
        signal: opts.signal,
      }),
    createConsoleSession: (id, opts = {}) =>
      request(`/api/endpoints/${getEndpointId()}/containers/${encodeURIComponent(id)}/console`, {
        method: 'POST',
        body: JSON.stringify({
          shell: opts.shell || '/bin/sh',
          cols: opts.cols || 120,
          rows: opts.rows || 40,
          user: opts.user || undefined,
        }),
      }),
    resizeConsole: (execId, h, w, endpointId = null) => {
      const ep = endpointId != null ? endpointId : getEndpointId();
      return request(
        `/api/endpoints/${ep}/console/${encodeURIComponent(execId)}/resize?h=${encodeURIComponent(h)}&w=${encodeURIComponent(w)}`,
        { method: 'POST' },
      );
    },
    containerUpdates: (refresh = false) =>
      request(
        `/api/endpoints/${getEndpointId()}/containers/updates${refresh ? '?refresh=1' : ''}`,
      ),
    containerUpdateStatus: (id, refresh = false) =>
      request(
        `/api/endpoints/${getEndpointId()}/containers/${encodeURIComponent(id)}/updates${refresh ? '?refresh=1' : ''}`,
      ),
    /** Pull image + recreate container (standalone). Prefer stack upgrade when Compose-managed. */
    updateContainerImage: (id, pull = true) =>
      request(
        `/api/endpoints/${getEndpointId()}/containers/${encodeURIComponent(id)}/update`,
        { method: 'POST', body: JSON.stringify({ Pull: !!pull }) },
      ),
    buildImage: (payload) =>
      request('/api/images/build', { method: 'POST', body: JSON.stringify(payload) }),
    searchImages: (q) =>
      request(`/api/images/search?q=${encodeURIComponent(q)}`),
    imageTags: (repo) =>
      request(`/api/images/tags?repo=${encodeURIComponent(repo)}`),
    dockerfiles: () => request('/api/dockerfiles'),
    dockerfile: (name) => request(`/api/dockerfiles/${encodeURIComponent(name)}`),
    saveDockerfile: (Name, Content) =>
      request('/api/dockerfiles', { method: 'POST', body: JSON.stringify({ Name, Content }) }),
    deleteDockerfile: (name) =>
      request(`/api/dockerfiles/${encodeURIComponent(name)}`, { method: 'DELETE' }),
    stacks: () => request(`/api/stacks?endpointId=${getEndpointId()}`),
    stackUpdates: (refresh = false) =>
      request(`/api/stacks/updates?endpointId=${getEndpointId()}${refresh ? '&refresh=1' : ''}`),
    stackUpdate: (id, refresh = false) =>
      request(`/api/stacks/${id}/updates${refresh ? '?refresh=1' : ''}`),
    stack: (id) => request(`/api/stacks/${id}`),
    stackFile: (id) => request(`/api/stacks/${id}/file`),
    /** Download stack ZIP (compose + .env + volume/bind data). */
    downloadStackExport: async (id) => {
      const token = getToken();
      if (!token) throw new Error('Session expirée — reconnectez-vous');
      // Direct navigation download (Content-Disposition) — more reliable than fetch+blob
      // after async UI handlers; auth via access_token for this GET only.
      const q = new URLSearchParams({ access_token: token });
      const url = `/api/stacks/${encodeURIComponent(id)}/export?${q.toString()}`;
      // Probe first to surface API errors as JSON instead of downloading an error payload
      const probe = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/zip',
          Authorization: 'Bearer ' + token,
        },
      });
      if (!probe.ok) {
        let msg = probe.statusText;
        try {
          const data = await probe.json();
          if (data && data.message) msg = data.message;
        } catch (_) {
          try { msg = await probe.text() || msg; } catch (__) {}
        }
        const err = new Error(msg || 'Export impossible');
        err.status = probe.status;
        throw err;
      }
      const cd = probe.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename="?([^";]+)"?/i);
      const filename = (m && m[1]) || `stack-${id}-export.zip`;
      const ct = (probe.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.includes('zip') && !ct.includes('octet-stream')) {
        let msg = 'Réponse d’export invalide';
        try {
          const data = await probe.json();
          if (data && data.message) msg = data.message;
        } catch (_) { /* ignore */ }
        throw new Error(msg);
      }
      const skippedRaw = probe.headers.get('X-WharfMaster-Export-Skipped') || '';
      let skipped = [];
      if (skippedRaw) {
        try {
          const bin = atob(skippedRaw);
          const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
          const decoded = new TextDecoder('utf-8').decode(bytes);
          const parsed = JSON.parse(decoded);
          if (Array.isArray(parsed)) skipped = parsed.map((s) => String(s));
        } catch (_) {
          // Ancien format texte brut (pipe)
          skipped = skippedRaw.split(' | ').map((s) => s.trim()).filter(Boolean);
        }
      }
      const blob = await probe.blob();
      if (!blob || blob.size < 22) {
        throw new Error('Archive vide ou invalide');
      }
      if (window.navigator && typeof window.navigator.msSaveOrOpenBlob === 'function') {
        window.navigator.msSaveOrOpenBlob(blob, filename);
        return { filename, size: blob.size, skipped };
      }
      const obj = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = obj;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(obj);
      }, 1500);
      return { filename, size: blob.size, skipped };
    },
    createStack: (Name, StackFileContent, Env = [], PullImages = false) =>
      request(`/api/stacks/create/standalone/string?endpointId=${getEndpointId()}`, {
        method: 'POST',
        body: JSON.stringify({ Name, StackFileContent, Env, PullImages: !!PullImages }),
      }),
    templates: (filter = '') =>
      request(`/api/templates${filter ? `?filter=${encodeURIComponent(filter)}` : ''}`),
    officialTemplates: () =>
      request('/api/templates/official'),
    syncOfficialTemplates: () =>
      request('/api/templates/official/sync', { method: 'POST', body: '{}' }),
    officialTemplate: (slug) =>
      request(`/api/templates/official/${encodeURIComponent(slug)}`),
    template: (id) => request(`/api/templates/${id}`),
    templateVersions: (id) => request(`/api/templates/${id}/versions`),
    createTemplate: (payload) =>
      request('/api/templates', { method: 'POST', body: JSON.stringify(payload) }),
    updateTemplate: (id, payload) =>
      request(`/api/templates/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    duplicateTemplate: (id) =>
      request(`/api/templates/${id}/duplicate`, { method: 'POST', body: '{}' }),
    duplicateOfficialTemplate: (slug) =>
      request(`/api/templates/official/${encodeURIComponent(slug)}/duplicate`, { method: 'POST', body: '{}' }),
    restoreTemplateVersion: (id, versionId) =>
      request(`/api/templates/${id}/versions/${versionId}/restore`, { method: 'POST', body: '{}' }),
    deleteTemplate: (id) =>
      request(`/api/templates/${id}`, { method: 'DELETE' }),
    deployTemplate: (id, payload) => {
      const ep = payload?.EndpointId || getEndpointId();
      return request(`/api/templates/${id}/deploy?endpointId=${ep}`, {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      });
    },
    deployOfficialTemplate: (slug, payload) => {
      const ep = payload?.EndpointId || getEndpointId();
      return request(`/api/templates/official/${encodeURIComponent(slug)}/deploy?endpointId=${ep}`, {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      });
    },
    templateShares: (id) => request(`/api/templates/${id}/shares`),
    createTemplateShare: (id, payload) =>
      request(`/api/templates/${id}/shares`, { method: 'POST', body: JSON.stringify(payload) }),
    deleteTemplateShare: (id, shareId) =>
      request(`/api/templates/${id}/shares/${shareId}`, { method: 'DELETE' }),
    updateStack: (id, StackFileContent, Env = [], PullImages = false) =>
      request(`/api/stacks/${id}?endpointId=${getEndpointId()}`, {
        method: 'PUT',
        body: JSON.stringify({ StackFileContent, Env, prune: true, PullImages: !!PullImages }),
      }),
    deleteStack: (id) =>
      request(`/api/stacks/${id}?endpointId=${getEndpointId()}`, { method: 'DELETE' }),
    startStack: (id) =>
      request(`/api/stacks/${id}/start`, { method: 'POST' }),
    stopStack: (id) =>
      request(`/api/stacks/${id}/stop`, { method: 'POST' }),
    restartStack: (id) =>
      request(`/api/stacks/${id}/restart`, { method: 'POST' }),
    registries: () => request('/api/registries'),
    registry: (id) => request(`/api/registries/${id}`),
    createRegistry: (payload) =>
      request('/api/registries', { method: 'POST', body: JSON.stringify(payload) }),
    updateRegistry: (id, payload) =>
      request(`/api/registries/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    deleteRegistry: (id) =>
      request(`/api/registries/${id}`, { method: 'DELETE' }),
    registryRepos: (id, q = '', n = 50) =>
      request(`/api/registries/${id}/repositories?q=${encodeURIComponent(q)}&n=${n}`),
    registryTags: (id, repo) =>
      request(`/api/registries/${id}/tags?repo=${encodeURIComponent(repo)}`),
    registryPull: (id, Repository, Tag = 'latest') =>
      request(`/api/registries/${id}/pull`, {
        method: 'POST',
        body: JSON.stringify({ Repository, Tag }),
      }),
    pingRegistry: (id) => request(`/api/registries/${id}/ping`),
    bindVolumes: () =>
      request(`/api/endpoints/${getEndpointId()}/bind-volumes`),
    createBindVolume: (Name, HostPath) =>
      request(`/api/endpoints/${getEndpointId()}/bind-volumes`, {
        method: 'POST',
        body: JSON.stringify({ Name, HostPath }),
      }),
    deleteBindVolume: (id) =>
      request(`/api/endpoints/${getEndpointId()}/bind-volumes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    volumeBase: (name) => {
      const id = getEndpointId();
      if (!Number.isFinite(id) || id < 1) {
        throw new Error('Choisissez un nœud pour explorer ce volume');
      }
      return `/api/endpoints/${id}/volumes/${encodeURIComponent(name)}`;
    },
    volumeBrowse: (name, path = '/') =>
      request(`${Api.volumeBase(name)}/browse?path=${encodeURIComponent(path)}`),
    volumeFile: (name, path) =>
      request(`${Api.volumeBase(name)}/file?path=${encodeURIComponent(path)}`),
    volumeWriteFile: (name, Path, opts = {}) =>
      request(`${Api.volumeBase(name)}/file`, {
        method: 'POST',
        body: JSON.stringify({
          Path,
          Content: opts.Content ?? '',
          Encoding: opts.Encoding || 'text',
          CreateOnly: opts.CreateOnly === undefined ? true : !!opts.CreateOnly,
        }),
      }),
    /** Binary upload (File/Blob/ArrayBuffer) — up to 300 Mo. */
    volumeUploadFile: (name, Path, blob, opts = {}) => {
      const q = new URLSearchParams({ path: Path });
      if (opts.CreateOnly) q.set('createOnly', '1');
      return request(`${Api.volumeBase(name)}/upload?${q.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
        raw: true,
      });
    },
    volumeMkdir: (name, Path) =>
      request(`${Api.volumeBase(name)}/mkdir`, {
        method: 'POST',
        body: JSON.stringify({ Path }),
      }),
    volumeRename: (name, From, To) =>
      request(`${Api.volumeBase(name)}/rename`, {
        method: 'POST',
        body: JSON.stringify({ From, To }),
      }),
    volumeDeleteEntry: (name, Path) =>
      request(`${Api.volumeBase(name)}/entry?path=${encodeURIComponent(Path)}`, {
        method: 'DELETE',
      }),
    volumeDownloadUrl: (name, path) =>
      `${Api.volumeBase(name)}/download?path=${encodeURIComponent(path)}`,
    teams: (detail = true) =>
      request(detail ? '/api/teams?detail=1' : '/api/teams'),
    team: (id) => request(`/api/teams/${id}`),
    createTeam: (payload) =>
      request('/api/teams', { method: 'POST', body: JSON.stringify(payload) }),
    updateTeam: (id, payload) =>
      request(`/api/teams/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    deleteTeam: (id) => request(`/api/teams/${id}`, { method: 'DELETE' }),
    addTeamMember: (teamId, UserId) =>
      request(`/api/teams/${teamId}/members`, { method: 'POST', body: JSON.stringify({ UserId }) }),
    removeTeamMember: (teamId, userId) =>
      request(`/api/teams/${teamId}/members/${userId}`, { method: 'DELETE' }),
    acls: (endpointId) => {
      const q = endpointId != null ? `?endpointId=${encodeURIComponent(endpointId)}` : '';
      return request(`/api/acls${q}`);
    },
    upsertAcl: (payload) =>
      request('/api/acls', { method: 'POST', body: JSON.stringify(payload) }),
    deleteAcl: (id) => request(`/api/acls/${id}`, { method: 'DELETE' }),
    schedules: (opts = {}) => {
      const q = new URLSearchParams();
      if (opts.stackId != null) q.set('stackId', String(opts.stackId));
      if (opts.endpointId != null) q.set('endpointId', String(opts.endpointId));
      const qs = q.toString();
      return request(`/api/schedules${qs ? '?' + qs : ''}`);
    },
    createSchedule: (payload) =>
      request('/api/schedules', { method: 'POST', body: JSON.stringify(payload) }),
    updateSchedule: (id, payload) =>
      request(`/api/schedules/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
    deleteSchedule: (id) => request(`/api/schedules/${id}`, { method: 'DELETE' }),
    runSchedule: (id) => request(`/api/schedules/${id}/run`, { method: 'POST', body: '{}' }),
    imageScans: (endpointId) =>
      request(`/api/endpoints/${endpointId}/images/scans`),
    /** Soft batch ensure — cache TTL same as image update checks (24 h). */
    ensureImageScans: (endpointId, payload) =>
      request(`/api/endpoints/${endpointId}/images/scans/ensure`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    imageScan: (endpointId, opts = {}) => {
      const q = new URLSearchParams();
      if (opts.ref) q.set('ref', opts.ref);
      if (opts.digest) q.set('digest', opts.digest);
      return request(`/api/endpoints/${endpointId}/images/scan?${q.toString()}`);
    },
    scanImage: (endpointId, payload) =>
      request(`/api/endpoints/${endpointId}/images/scan`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    /** Soft CVE check — never blocks deploy; Status=skipped on Trivy failure. */
    adviseImages: (endpointId, payload) =>
      request(`/api/endpoints/${endpointId}/images/advise`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  };
})();
