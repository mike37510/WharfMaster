<?php
declare(strict_types=1);

namespace App\Http\Controllers;

use App\Access\EndpointAcl;
use App\Access\Ownership;
use App\Http\Request;
use App\Http\Response;

final class SystemController extends BaseController
{
    public function metricsHistory(Request $request): Response
    {
        $scope = (string) ($request->query('scope') ?? 'ep:1');
        $retention = $this->metricsRetentionDays();
        $defaultHours = $this->metricsChartHours();
        $hoursRaw = $request->query('hours');
        $useHours = ($hoursRaw !== null && $hoursRaw !== '')
            ? max(1, min($retention * 24, (int) $hoursRaw))
            : $defaultHours;
        $points = (int) ($request->query('points') ?? 288);
        $untilRaw = $request->query('until');
        $until = ($untilRaw !== null && $untilRaw !== '') ? (int) $untilRaw : null;
        if ($until !== null && $until <= 0) {
            $until = null;
        }
        $series = $this->repo->listMetricSamples($scope, $retention, $points, $useHours, $until);
        $untilOut = $until !== null ? min(time(), $until) : time();
        $fromOut = max(time() - $retention * 86400, $untilOut - $useHours * 3600);
        return Response::json([
            'Scope' => $scope,
            'Hours' => $useHours,
            'Until' => $untilOut,
            'From' => $fromOut,
            'ChartHours' => $defaultHours,
            'RetentionDays' => $retention,
            'Storage' => 'sqlite',
            'Series' => $series,
            'Count' => count($series),
        ]);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function metricsSample(Request $request, array $user): Response
    {
        $body = $request->json();
        $scope = trim((string) ($body['Scope'] ?? $body['scope'] ?? 'ep:1'));
        if ($scope === '') {
            $scope = 'ep:1';
        }
        $retention = $this->metricsRetentionDays();
        $result = $this->repo->recordMetricSample($scope, [
            'containers' => (int) ($body['containers'] ?? $body['Containers'] ?? 0),
            'images' => (int) ($body['images'] ?? $body['Images'] ?? 0),
            'volumes' => (int) ($body['volumes'] ?? $body['Volumes'] ?? 0),
            'networks' => (int) ($body['networks'] ?? $body['Networks'] ?? 0),
            'cpu' => (float) ($body['cpu'] ?? $body['Cpu'] ?? 0),
            'mem' => (float) ($body['mem'] ?? $body['Mem'] ?? 0),
            'disk' => (float) ($body['disk'] ?? $body['Disk'] ?? 0),
        ], 300, $retention);
        return Response::json([
            'Ok' => true,
            'Inserted' => $result['inserted'],
            'Purged' => $result['purged'],
            'Sample' => $result['sample'],
            'RetentionDays' => $retention,
        ], $result['inserted'] ? 201 : 200);
    }

    public function updateSettings(Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $body = $request->json();
        $publicUrl = (string) ($this->repo->getSetting('public_url', '') ?? '');
        $portsHostUrl = (string) ($this->repo->getSetting('ports_host_url', '') ?? '');
        if (array_key_exists('PublicURL', $body) || array_key_exists('publicURL', $body)) {
            $publicUrl = rtrim(trim((string) ($body['PublicURL'] ?? $body['publicURL'] ?? '')), '/');
            if ($publicUrl !== '' && !preg_match('#^https?://#i', $publicUrl)) {
                return Response::error('L\'URL WharfMaster doit commencer par http:// ou https://', 400);
            }
            $this->repo->setSetting('public_url', $publicUrl);
        }
        // HostURL historique = hôte des ports (pas l’URL console / agent)
        if (array_key_exists('PortsHostURL', $body) || array_key_exists('portsHostUrl', $body)
            || array_key_exists('HostURL', $body) || array_key_exists('hostURL', $body)) {
            $portsHostUrl = rtrim(trim((string) (
                $body['PortsHostURL'] ?? $body['portsHostUrl'] ?? $body['HostURL'] ?? $body['hostURL'] ?? ''
            )), '/');
            if ($portsHostUrl !== '' && !preg_match('#^https?://#i', $portsHostUrl)) {
                return Response::error('L\'URL hôte des ports doit commencer par http:// ou https://', 400);
            }
            $this->repo->setSetting('ports_host_url', $portsHostUrl);
            // Ancien sync PublicURL → endpoints : nettoyer les copies de l’URL WharfMaster
            // pour que PortsHostURL s’applique vraiment aux liens de ports.
            $manager = rtrim(trim((string) ($this->repo->getSetting('public_url', '') ?? '')), '/');
            if ($manager !== '') {
                $this->repo->clearEndpointPublicUrlsMatching($manager);
            }
        }

        if (array_key_exists('UiTheme', $body) || array_key_exists('uiTheme', $body) || array_key_exists('Theme', $body)) {
            $theme = strtolower(trim((string) ($body['UiTheme'] ?? $body['uiTheme'] ?? $body['Theme'] ?? 'dark')));
            if (!in_array($theme, ['dark', 'aurora', 'beacon', 'light'], true)) {
                return Response::error('Thème invalide (dark, aurora, beacon, light)', 400);
            }
            $this->repo->setSetting('ui_theme', $theme);
        }

        if (array_key_exists('MetricsChartHours', $body) || array_key_exists('metricsChartHours', $body)) {
            $hours = (int) ($body['MetricsChartHours'] ?? $body['metricsChartHours'] ?? 72);
            $hours = max(1, min(168, $hours));
            $this->repo->setSetting('metrics_chart_hours', (string) $hours);
        }
        if (array_key_exists('MetricsRetentionDays', $body) || array_key_exists('metricsRetentionDays', $body)) {
            $days = (int) ($body['MetricsRetentionDays'] ?? $body['metricsRetentionDays'] ?? 90);
            $days = max(7, min(365, $days));
            $this->repo->setSetting('metrics_retention_days', (string) $days);
        }

        if (array_key_exists('TrivyEnabled', $body) || array_key_exists('trivyEnabled', $body)) {
            $raw = $body['TrivyEnabled'] ?? $body['trivyEnabled'];
            $on = filter_var($raw, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            if ($on === null) {
                $on = !in_array(strtolower(trim((string) $raw)), ['0', 'false', 'off', 'no', ''], true);
            }
            $this->repo->setSetting('trivy_enabled', $on ? '1' : '0');
        }

        if (isset($body['Ldap']) && is_array($body['Ldap'])) {
            $this->saveLdapSettings($body['Ldap']);
        } elseif (isset($body['LDAPSettings']) && is_array($body['LDAPSettings'])) {
            $this->saveLdapSettingsFromPortainer($body['LDAPSettings']);
        }

        $this->audit($user, 'settings.update', 'Mise à jour des paramètres', $request, [
            'publicUrl' => $publicUrl,
            'portsHostUrl' => $portsHostUrl,
            'metricsChartHours' => $this->metricsChartHours(),
            'metricsRetentionDays' => $this->metricsRetentionDays(),
            'ldapEnabled' => !empty($this->ldapConfig()['enabled']),
            'trivyEnabled' => $this->trivyEnabled(),
        ]);
        return Response::json($this->formatSettings());
    }

    /** @param array<string, mixed> $user */
    public function healthCheck(): Response
    {
        $socket = (string) ($this->config['docker_socket'] ?? '');
        $dataDir = dirname((string) ($this->config['sqlite_path'] ?? ''));
        $composeDir = (string) ($this->config['compose_dir'] ?? '');
        $dockerOk = false;
        try {
            $dockerOk = $this->docker->ping();
        } catch (\Throwable) {
            $dockerOk = false;
        }
        $composeBin = (string) ($this->config['compose_bin'] ?? '');
        $dockerBin = (string) ($this->config['docker_bin'] ?? 'docker');
        $composeOk = false;
        $out = [];
        $code = 1;
        @exec(escapeshellarg($dockerBin) . ' compose version 2>/dev/null', $out, $code);
        if ($code === 0) {
            $composeOk = true;
        } elseif ($composeBin !== '' && is_executable($composeBin)) {
            $composeOk = true;
        }
        $dataWritable = $dataDir !== '' && is_dir($dataDir) && is_writable($dataDir);
        $composeWritable = $composeDir !== '' && (is_dir($composeDir) || @mkdir($composeDir, 0755, true)) && is_writable($composeDir);
        $sqliteOk = is_file((string) ($this->config['sqlite_path'] ?? '')) && is_readable((string) $this->config['sqlite_path']);
        $checks = [
            'docker' => $dockerOk,
            'dockerSocket' => $socket !== '' && (file_exists($socket) || is_link($socket)),
            'compose' => $composeOk,
            'dataWritable' => $dataWritable,
            'composeDirWritable' => $composeWritable,
            'sqlite' => $sqliteOk,
        ];
        $ok = !in_array(false, $checks, true);
        return Response::json([
            'ok' => $ok,
            'version' => $this->config['version'],
            'checks' => $checks,
        ], $ok ? 200 : 503);
    }

    /**
     * Admin self-test after migrations / upgrades.
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function diagnostics(array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }

        $checks = [];
        $add = static function (string $id, string $group, bool $ok, string $detail, string $level = '') use (&$checks): void {
            $checks[] = [
                'id' => $id,
                'group' => $group,
                'ok' => $ok,
                'level' => $level !== '' ? $level : ($ok ? 'ok' : 'fail'),
                'detail' => $detail,
            ];
        };

        $version = (string) ($this->config['version'] ?? '');
        $add('app.version', 'Runtime', $version !== '', $version !== '' ? 'Version ' . $version : 'Version manquante');

        $socket = (string) ($this->config['docker_socket'] ?? '');
        $socketExists = $socket !== '' && (file_exists($socket) || is_link($socket));
        $add(
            'docker.socket',
            'Runtime',
            $socketExists,
            $socket === '' ? 'DOCKER_SOCKET non défini' : ($socket . ($socketExists ? ' (présent)' : ' (absent)'))
        );

        $dockerOk = false;
        $dockerDetail = 'Ping échoué';
        try {
            $dockerOk = $this->docker->ping();
            $dockerDetail = $dockerOk ? 'Ping OK' : 'Ping refusé';
        } catch (\Throwable $e) {
            $dockerDetail = $e->getMessage();
        }
        $add('docker.ping', 'Runtime', $dockerOk, $dockerDetail);

        $dockerBin = (string) ($this->config['docker_bin'] ?? 'docker');
        $composeBin = (string) ($this->config['compose_bin'] ?? '');
        $out = [];
        $code = 1;
        @exec(escapeshellarg($dockerBin) . ' compose version 2>/dev/null', $out, $code);
        $composeOk = $code === 0 || ($composeBin !== '' && is_executable($composeBin));
        $add(
            'docker.compose',
            'Runtime',
            $composeOk,
            $composeOk
                ? (implode(' ', $out) ?: 'docker compose disponible')
                : 'docker compose introuvable'
        );

        $trivyOn = $this->trivyEnabled();
        $trivyAvail = $this->imageScanner->available();
        if ($trivyOn) {
            $add(
                'trivy',
                'Runtime',
                $trivyAvail,
                $trivyAvail ? 'Trivy activé et binaire détecté' : 'Trivy activé mais binaire manquant',
                $trivyAvail ? 'ok' : 'warn'
            );
        } else {
            $add('trivy', 'Runtime', true, 'Trivy désactivé', 'warn');
        }

        $varDir = (string) ($this->config['var_dir'] ?? dirname((string) ($this->config['sqlite_path'] ?? '')));
        $varOk = $varDir !== '' && is_dir($varDir) && is_writable($varDir);
        $add('var.writable', 'Runtime', $varOk, $varDir !== '' ? $varDir : 'var_dir manquant');

        $sqlitePath = (string) ($this->config['sqlite_path'] ?? '');
        $sqliteOk = $sqlitePath !== '' && is_file($sqlitePath) && is_readable($sqlitePath);
        $add('sqlite', 'Runtime', $sqliteOk, $sqlitePath !== '' ? $sqlitePath : 'sqlite_path manquant');

        $jwt = (string) ($this->config['jwt_secret'] ?? '');
        $add('jwt.secret', 'Runtime', $jwt !== '', $jwt !== '' ? 'JWT secret chargé' : 'JWT secret vide — exécutez bin/init.php');

        $endpoints = $this->repo->listEndpoints();
        $local = 0;
        $agents = 0;
        foreach ($endpoints as $ep) {
            $kind = strtolower((string) ($ep['kind'] ?? $ep['Kind'] ?? ''));
            if ($kind === 'agent') {
                $agents++;
            } else {
                $local++;
            }
        }
        $add(
            'endpoints',
            'Données',
            count($endpoints) > 0,
            sprintf('%d endpoint(s) — local=%d, agents=%d', count($endpoints), $local, $agents),
            count($endpoints) > 0 ? 'ok' : 'warn'
        );

        $join = $this->repo->getActiveJoinToken();
        $add(
            'join.token',
            'Données',
            true,
            $join ? ('Token actif …' . (string) ($join['token_hint'] ?? '')) : 'Aucun token d’enrôlement actif',
            $join ? 'ok' : 'warn'
        );

        $root = (string) ($this->config['root'] ?? dirname(__DIR__, 2));
        $publicFiles = [
            'http.landing' => [$root . '/site/index.html', '/'],
            'http.app' => [$root . '/public/app.html', '/app'],
            'http.site.css' => [$root . '/site/site.css', '/site/site.css'],
            'http.app.js' => [$root . '/public/assets/js/app.js', '/assets/js/app.js'],
            'http.app.css' => [$root . '/public/assets/css/app.css', '/assets/css/app.css'],
        ];
        foreach ($publicFiles as $id => [$file, $url]) {
            $ok = is_file($file) && is_readable($file);
            $add($id, 'HTTP public', $ok, $ok ? $url . ' → ' . $file : $url . ' manquant (' . $file . ')');
        }

        foreach ($this->probePublicUrls() as $probe) {
            $add($probe['id'], 'HTTP public', $probe['ok'], $probe['detail'], $probe['level'] ?? '');
        }

        $failed = count(array_filter($checks, static fn(array $c): bool => empty($c['ok']) || ($c['level'] ?? '') === 'fail'));
        $warns = count(array_filter($checks, static fn(array $c): bool => ($c['level'] ?? '') === 'warn'));

        return Response::json([
            'ok' => $failed === 0,
            'version' => $version,
            'summary' => [
                'total' => count($checks),
                'failed' => $failed,
                'warnings' => $warns,
            ],
            'checks' => $checks,
        ]);
    }

    /**
     * Best-effort HTTP probes against the local front controller.
     *
     * @return list<array{id:string,ok:bool,detail:string,level?:string}>
     */
    private function probePublicUrls(): array
    {
        $base = 'http://127.0.0.1';
        $paths = [
            'probe.status' => '/api/status',
            'probe.health' => '/api/health',
            'probe.landing' => '/',
            'probe.app' => '/app',
        ];
        $out = [];
        foreach ($paths as $id => $path) {
            $url = $base . $path;
            $ch = curl_init($url);
            if ($ch === false) {
                $out[] = ['id' => $id, 'ok' => false, 'detail' => 'curl_init a échoué pour ' . $path];
                continue;
            }
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_TIMEOUT => 3,
                CURLOPT_CONNECTTIMEOUT => 2,
                CURLOPT_HEADER => true,
                CURLOPT_NOBODY => false,
            ]);
            $raw = curl_exec($ch);
            $errno = curl_errno($ch);
            $err = curl_error($ch);
            $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($errno !== 0) {
                $out[] = [
                    'id' => $id,
                    'ok' => true,
                    'level' => 'warn',
                    'detail' => $path . ' non joignable en local (' . $err . ') — fichiers vérifiés à part',
                ];
                continue;
            }
            $ok = $status >= 200 && $status < 400;
            $out[] = [
                'id' => $id,
                'ok' => $ok,
                'detail' => sprintf('%s → HTTP %d', $path, $status),
            ];
            unset($raw);
        }
        return $out;
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function downloadBackup(Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $format = strtolower(trim((string) ($request->query('format') ?? 'zip')));
        if ($format === 'sqlite') {
            return $this->downloadSqliteBackupOnly();
        }
        return $this->downloadFullBackupZip($request, $user);
    }

    public function downloadSqliteBackupOnly(): Response
    {
        try {
            $tmp = $this->snapshotSqliteFile();
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage(), $status);
        }
        $blob = (string) file_get_contents($tmp);
        @unlink($tmp);
        $name = 'wharfmaster-backup-' . date('Ymd-His') . '.sqlite';
        return new Response(200, $blob, [
            'Content-Type' => 'application/x-sqlite3',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
            'Cache-Control' => 'no-store',
            'Content-Security-Policy' => "default-src 'none'",
        ]);
    }

    /**
     * Full disaster-recovery archive: SQLite, Compose stacks, Dockerfiles, JWT secret, manifest.
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function downloadFullBackupZip(Request $request, array $user): Response
    {
        try {
            $built = $this->buildFullBackupZipFile($user);
            $blob = (string) file_get_contents($built['path']);
            @unlink($built['path']);
            $this->audit($user, 'backup.download', 'Téléchargement backup complet (ZIP)', $request, [
                'format' => 'zip',
                'bytes' => strlen($blob),
                'files' => $built['fileCount'],
            ]);
            return new Response(200, $blob, [
                'Content-Type' => 'application/zip',
                'Content-Disposition' => 'attachment; filename="' . $built['filename'] . '"',
                'Cache-Control' => 'no-store',
                'Content-Security-Policy' => "default-src 'none'",
            ]);
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage() !== '' ? $e->getMessage() : 'Échec du backup', $status);
        }
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function listStoredBackups(array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $items = $this->backupStore()->list();
        return Response::json([
            'Keep' => \App\Backup\BackupStore::KEEP,
            'Count' => count($items),
            'Items' => array_map(fn (array $row): array => $this->formatStoredBackup($row), $items),
        ]);
    }

    /**
     * Create a ZIP and keep it under var/backups (prune to last 10).
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function createStoredBackup(Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        try {
            $built = $this->buildFullBackupZipFile($user);
            $item = $this->backupStore()->register($built['path'], [
                'stamp' => $built['stamp'],
                'filename' => $built['filename'],
                'createdAt' => time(),
                'createdBy' => (string) ($user['username'] ?? ''),
                'format' => 'zip',
                'version' => (string) ($this->config['version'] ?? ''),
                'fileCount' => $built['fileCount'],
            ]);
            $this->audit($user, 'backup.store', 'Backup créé et conservé sur le serveur', $request, [
                'id' => $item['id'] ?? null,
                'filename' => $item['filename'] ?? null,
                'bytes' => $item['size'] ?? null,
            ]);
            return Response::json($this->formatStoredBackup($item), 201);
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage() !== '' ? $e->getMessage() : 'Échec du backup', $status);
        }
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function downloadStoredBackup(string $id, Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $store = $this->backupStore();
        $item = $store->get($id);
        if (!$item) {
            return Response::error('Backup introuvable', 404);
        }
        try {
            $path = $store->pathFor($item);
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage(), $status);
        }
        $blob = (string) file_get_contents($path);
        $this->audit($user, 'backup.download.stored', 'Téléchargement d’un backup conservé', $request, [
            'id' => $id,
            'filename' => $item['filename'] ?? null,
            'bytes' => strlen($blob),
        ]);
        return new Response(200, $blob, [
            'Content-Type' => 'application/zip',
            'Content-Disposition' => 'attachment; filename="' . (string) ($item['filename'] ?? 'backup.zip') . '"',
            'Cache-Control' => 'no-store',
            'Content-Security-Policy' => "default-src 'none'",
        ]);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function deleteStoredBackup(string $id, Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        if (!$this->backupStore()->delete($id)) {
            return Response::error('Backup introuvable', 404);
        }
        $this->audit($user, 'backup.delete', 'Suppression d’un backup conservé', $request, ['id' => $id]);
        return Response::json(['Ok' => true, 'Id' => $id]);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function inspectStoredBackup(string $id, Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $store = $this->backupStore();
        $item = $store->get($id);
        if (!$item) {
            return Response::error('Backup introuvable', 404);
        }
        try {
            $path = $store->pathFor($item);
            $result = $store->inspectZip($path, (string) ($item['filename'] ?? 'backup.zip'), $this->backupRestoreGuide('stored'));
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage(), $status);
        }
        $this->audit($user, 'backup.inspect.stored', 'Analyse d’un backup conservé', $request, [
            'id' => $id,
            'errors' => $result['Errors'] ?? [],
            'warnings' => $result['Warnings'] ?? [],
        ]);
        $result['Id'] = $id;
        return Response::json($result);
    }

    /**
     * Extract stored backup into restore-staging and return checklist (does not touch live DB/JWT).
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function prepareStoredRestore(string $id, Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $varDir = (string) ($this->config['var_dir'] ?? dirname((string) ($this->config['sqlite_path'] ?? '')));
        try {
            $prepared = $this->backupStore()->prepareRestore($id, $varDir, $this->backupRestoreGuide('prepare'));
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage(), $status);
        }
        $this->audit($user, 'backup.prepare_restore', 'Préparation restauration assistée (staging)', $request, [
            'id' => $id,
            'stagingPath' => $prepared['stagingPath'] ?? null,
            'errors' => $prepared['errors'] ?? [],
            'warnings' => $prepared['warnings'] ?? [],
        ]);
        return Response::json([
            'Ok' => ($prepared['errors'] ?? []) === [],
            'Id' => $id,
            'LiveUntouched' => true,
            'StagingPath' => $prepared['stagingPath'],
            'RootPrefix' => $prepared['rootPrefix'],
            'EntryCount' => count($prepared['entries'] ?? []),
            'EntriesPreview' => array_slice($prepared['entries'] ?? [], 0, 30),
            'Manifest' => $prepared['manifest'],
            'Warnings' => $prepared['warnings'],
            'Errors' => $prepared['errors'],
            'RestoreGuide' => $prepared['restoreGuide'],
            'Commands' => $prepared['commands'],
            'Checklist' => [
                'Arrêter WharfMaster (conteneur ou service).',
                'Exécuter les commandes préparées pour remplacer SQLite / jwt.secret / compose / dockerfiles.',
                'Redémarrer WharfMaster.',
                'Vérifier la connexion et les stacks.',
                'Les fichiers live n’ont PAS été modifiés par cette préparation.',
            ],
        ]);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function inspectBackup(Request $request, array $user): Response
    {
        if ($err = $this->requireAdmin($user)) {
            return $err;
        }
        $file = $request->file('backup');
        if (!$file || (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            return Response::error('Fichier backup ZIP requis', 400);
        }
        $tmp = (string) ($file['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) {
            return Response::error('Upload backup invalide', 400);
        }

        try {
            $result = $this->backupStore()->inspectZip(
                $tmp,
                (string) ($file['name'] ?? 'backup.zip'),
                $this->backupRestoreGuide('import')
            );
        } catch (\Throwable $e) {
            $status = $e->getCode() >= 400 && $e->getCode() < 600 ? (int) $e->getCode() : 500;
            return Response::error($e->getMessage(), $status);
        }

        $this->audit($user, 'backup.inspect', 'Analyse d’un backup importé', $request, [
            'filename' => (string) ($file['name'] ?? ''),
            'size' => (int) ($file['size'] ?? 0),
            'entries' => $result['EntryCount'] ?? 0,
            'errors' => $result['Errors'] ?? [],
            'warnings' => $result['Warnings'] ?? [],
        ]);

        return Response::json($result);
    }

    /** @param array<string, mixed> $row */
    private function formatStoredBackup(array $row): array
    {
        return [
            'Id' => (string) ($row['id'] ?? ''),
            'Filename' => (string) ($row['filename'] ?? ''),
            'Size' => (int) ($row['size'] ?? 0),
            'CreatedAt' => (int) ($row['createdAt'] ?? 0),
            'CreatedBy' => (string) ($row['createdBy'] ?? ''),
            'Format' => (string) ($row['format'] ?? 'zip'),
            'Sha256' => (string) ($row['sha256'] ?? ''),
            'Version' => (string) ($row['version'] ?? ''),
            'FileCount' => (int) ($row['fileCount'] ?? 0),
        ];
    }

    /**
     * @return list<string> paths added relative to archive root prefix
     */
    public function listAudit(Request $request, array $user): Response
    {
        $isAdmin = (int) ($user['role'] ?? 0) === 1;
        $limit = (int) ($request->query('limit') ?? 100);
        $offset = (int) ($request->query('offset') ?? 0);
        $action = trim((string) ($request->query('action') ?? ''));
        $actionFilter = $action !== '' ? $action : null;
        $userFilter = $isAdmin ? null : (int) $user['id'];

        $rows = $this->repo->listAuditEvents($limit, $offset, $actionFilter, $userFilter);
        $total = $this->repo->countAuditEvents($actionFilter, $userFilter);

        $items = array_map(static function (array $row): array {
            $meta = json_decode((string) ($row['meta_json'] ?? '{}'), true);
            if (!is_array($meta)) {
                $meta = [];
            }
            return [
                'Id' => (int) $row['id'],
                'CreatedAt' => (int) $row['created_at'],
                'UserId' => $row['user_id'] !== null ? (int) $row['user_id'] : null,
                'Username' => (string) ($row['username'] ?? ''),
                'Action' => (string) $row['action'],
                'Message' => (string) $row['message'],
                'Ip' => (string) ($row['ip'] ?? ''),
                'Meta' => $meta,
            ];
        }, $rows);

        return Response::json([
            'Total' => $total,
            'Items' => $items,
        ]);
    }

    /**
     * Check GitHub for a newer WharfMaster release (cached ~6 h).
     * GET /api/system/app-update
     */
    public function appUpdateCheck(): Response
    {
        $current = ltrim((string) ($this->config['version'] ?? ''), 'vV');
        $repo = (string) (getenv('WHARFMASTER_GITHUB_REPO') ?: 'mike37510/WharfMaster');
        $varDir = (string) ($this->config['var_dir'] ?? '');
        $cacheDir = $varDir !== '' ? ($varDir . '/cache') : '';
        $cacheFile = $cacheDir !== '' ? ($cacheDir . '/app_update.json') : '';
        $ttl = 6 * 3600;

        $latest = '';
        $releaseUrl = 'https://github.com/' . $repo . '/releases';
        $releaseName = '';
        $checkedAt = time();
        $fromCache = false;
        $error = '';

        if ($cacheFile !== '' && is_file($cacheFile) && is_readable($cacheFile)) {
            $raw = (string) file_get_contents($cacheFile);
            $cached = json_decode($raw, true);
            if (is_array($cached) && isset($cached['checkedAt'], $cached['latest'])) {
                $age = time() - (int) $cached['checkedAt'];
                if ($age >= 0 && $age < $ttl && (string) $cached['latest'] !== '') {
                    $latest = ltrim((string) $cached['latest'], 'vV');
                    $releaseUrl = (string) ($cached['releaseUrl'] ?? $releaseUrl);
                    $releaseName = (string) ($cached['releaseName'] ?? '');
                    $checkedAt = (int) $cached['checkedAt'];
                    $fromCache = true;
                }
            }
        }

        if (!$fromCache) {
            $parts = explode('/', $repo, 2);
            $owner = $parts[0] !== '' ? $parts[0] : 'mike37510';
            $name = ($parts[1] ?? '') !== '' ? $parts[1] : 'WharfMaster';
            $apiUrl = 'https://api.github.com/repos/' . rawurlencode($owner) . '/' . rawurlencode($name) . '/releases/latest';

            $ctx = stream_context_create([
                'http' => [
                    'method' => 'GET',
                    'timeout' => 6,
                    'header' => "Accept: application/vnd.github+json\r\nUser-Agent: WharfMaster/" . ($current !== '' ? $current : 'dev') . "\r\n",
                    'ignore_errors' => true,
                ],
            ]);
            $body = @file_get_contents($apiUrl, false, $ctx);
            if ($body === false || $body === '') {
                $error = 'Impossible de joindre GitHub (releases)';
            } else {
                $data = json_decode($body, true);
                if (!is_array($data) || empty($data['tag_name'])) {
                    $error = 'Réponse GitHub invalide';
                } else {
                    $latest = ltrim((string) $data['tag_name'], 'vV');
                    $releaseUrl = (string) ($data['html_url'] ?? $releaseUrl);
                    $releaseName = (string) ($data['name'] ?? '');
                    $checkedAt = time();
                    if ($cacheDir !== '' && (is_dir($cacheDir) || @mkdir($cacheDir, 0755, true))) {
                        @file_put_contents($cacheFile, json_encode([
                            'latest' => $latest,
                            'releaseUrl' => $releaseUrl,
                            'releaseName' => $releaseName,
                            'checkedAt' => $checkedAt,
                        ], JSON_UNESCAPED_SLASHES));
                    }
                }
            }
        }

        $updateAvailable = false;
        if ($latest !== '' && $current !== '') {
            $updateAvailable = $this->versionCompareSemver($latest, $current) > 0;
        }

        return Response::json([
            'Current' => $current,
            'Latest' => $latest,
            'UpdateAvailable' => $updateAvailable,
            'ReleaseUrl' => $releaseUrl,
            'ReleaseName' => $releaseName,
            'CheckedAt' => $checkedAt,
            'FromCache' => $fromCache,
            'Error' => $error !== '' ? $error : null,
        ]);
    }

    /** @return int -1 if a<b, 0 if equal, 1 if a>b */
    private function versionCompareSemver(string $a, string $b): int
    {
        $pa = array_map('intval', explode('.', preg_replace('/[^0-9.]/', '', $a) ?: '0'));
        $pb = array_map('intval', explode('.', preg_replace('/[^0-9.]/', '', $b) ?: '0'));
        $n = max(count($pa), count($pb), 3);
        for ($i = 0; $i < $n; $i++) {
            $x = $pa[$i] ?? 0;
            $y = $pb[$i] ?? 0;
            if ($x > $y) {
                return 1;
            }
            if ($x < $y) {
                return -1;
            }
        }
        return 0;
    }

    // --- Portainer CE compatibility helpers ---

    /**
     * Map WM ACL roles → Portainer RoleId on endpoints.
     * 1 ≈ endpoint admin, 2 ≈ helpdesk/operate, 3 ≈ readonly
     */
}
