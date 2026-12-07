<?php
declare(strict_types=1);

namespace App\Template;

/**
 * Catalogue Git officiel avec miroir local.
 * - Lecture UI = cache disque (instantané, ne bloque pas)
 * - Sync complète en arrière-plan toutes les ~24 h (index + meta + compose)
 */
final class OfficialCatalog
{
    public const SYNC_TTL = 86400; // 24 h

    public function __construct(
        private readonly string $repo = 'mike37510/wharfmaster-templates',
        private readonly string $branch = 'main',
        private readonly string $cacheDir = '',
        private readonly string $appRoot = '',
    ) {
    }

    public static function fromConfig(array $config): self
    {
        $repo = (string) (getenv('WHARFMASTER_TEMPLATES_REPO')
            ?: ($config['templates_catalog_repo'] ?? 'mike37510/wharfmaster-templates'));
        $branch = (string) (getenv('WHARFMASTER_TEMPLATES_BRANCH')
            ?: ($config['templates_catalog_branch'] ?? 'main'));
        $varDir = (string) ($config['var_dir'] ?? '');
        $cacheDir = $varDir !== '' ? ($varDir . '/cache/official_catalog') : '';
        $root = (string) ($config['root'] ?? dirname(__DIR__, 2));
        return new self($repo, $branch, $cacheDir, $root);
    }

    public function repo(): string
    {
        return $this->repo;
    }

    public function branch(): string
    {
        return $this->branch;
    }

    public function lastSyncAt(): int
    {
        $p = $this->syncStampPath();
        if ($p === '' || !is_file($p)) {
            return 0;
        }
        return (int) @file_get_contents($p);
    }

    public function needsSync(): bool
    {
        $at = $this->lastSyncAt();
        if ($at <= 0) {
            return true;
        }
        return (time() - $at) >= self::SYNC_TTL;
    }

    public function isSyncRunning(): bool
    {
        $lock = $this->syncLockPath();
        if ($lock === '' || !is_file($lock)) {
            return false;
        }
        $raw = @file_get_contents($lock);
        $pid = (int) trim((string) $raw);
        if ($pid > 1 && function_exists('posix_kill') && !@posix_kill($pid, 0)) {
            @unlink($lock);
            return false;
        }
        // Verrou trop vieux (> 15 min) = orphelin
        if (filemtime($lock) !== false && (time() - (int) filemtime($lock)) > 900) {
            @unlink($lock);
            return false;
        }
        return true;
    }

    /**
     * Démarre une sync en processus détaché (ne bloque pas la requête HTTP).
     * @return array{Started:bool,Reason?:string}
     */
    public function startBackgroundSync(bool $force = false): array
    {
        if (!$force && !$this->needsSync() && $this->lastSyncAt() > 0) {
            return ['Started' => false, 'Reason' => 'fresh'];
        }
        if ($this->isSyncRunning()) {
            return ['Started' => false, 'Reason' => 'already_running'];
        }
        if ($this->cacheDir === '' || $this->appRoot === '') {
            return ['Started' => false, 'Reason' => 'no_cache_dir'];
        }
        if (!is_dir($this->cacheDir) && !@mkdir($this->cacheDir, 0755, true) && !is_dir($this->cacheDir)) {
            return ['Started' => false, 'Reason' => 'mkdir_failed'];
        }

        $script = $this->appRoot . '/bin/sync-official-catalog.php';
        if (!is_file($script)) {
            return ['Started' => false, 'Reason' => 'script_missing'];
        }
        $php = defined('PHP_BINARY') && PHP_BINARY !== '' ? PHP_BINARY : 'php';
        $cmd = escapeshellarg($php) . ' ' . escapeshellarg($script)
            . ' >> ' . escapeshellarg($this->cacheDir . '/sync.log') . ' 2>&1 &';
        @exec($cmd);
        return ['Started' => true];
    }

    /**
     * Sync complète (bloquante) — destinée au CLI / process background.
     * @return array{Ok:bool,Count:int,Error?:string,SyncedAt:int}
     */
    public function syncAll(): array
    {
        if ($this->cacheDir === '') {
            return ['Ok' => false, 'Count' => 0, 'Error' => 'cache_dir manquant', 'SyncedAt' => 0];
        }
        if (!$this->acquireSyncLock()) {
            return ['Ok' => false, 'Count' => 0, 'Error' => 'already_running', 'SyncedAt' => $this->lastSyncAt()];
        }
        try {
            if (!is_dir($this->cacheDir) && !@mkdir($this->cacheDir, 0755, true) && !is_dir($this->cacheDir)) {
                return ['Ok' => false, 'Count' => 0, 'Error' => 'mkdir_failed', 'SyncedAt' => 0];
            }
            $indexRaw = $this->downloadPath('index.json');
            $this->writeCacheFile('index.json', $indexRaw);
            $data = json_decode($indexRaw, true);
            if (!is_array($data) || !isset($data['templates']) || !is_array($data['templates'])) {
                throw new \RuntimeException('index.json invalide');
            }
            $count = 0;
            foreach ($data['templates'] as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $slug = trim((string) ($row['slug'] ?? ''));
                $path = trim((string) ($row['path'] ?? $slug));
                if ($slug === '' || $path === '') {
                    continue;
                }
                $meta = $this->downloadPath($path . '/template.json');
                $compose = $this->downloadPath($path . '/docker-compose.yml');
                $this->writeCacheFile($path . '/template.json', $meta);
                $this->writeCacheFile($path . '/docker-compose.yml', $compose);
                $count++;
            }
            $now = time();
            @file_put_contents($this->syncStampPath(), (string) $now);
            return ['Ok' => true, 'Count' => $count, 'SyncedAt' => $now];
        } catch (\Throwable $e) {
            return ['Ok' => false, 'Count' => 0, 'Error' => $e->getMessage(), 'SyncedAt' => $this->lastSyncAt()];
        } finally {
            $this->releaseSyncLock();
        }
    }

    /**
     * Liste depuis le cache local uniquement (pas d’appel réseau).
     * @return list<array<string, mixed>>
     */
    public function listFromCache(): array
    {
        $raw = $this->readCacheFile('index.json');
        if ($raw === null) {
            return [];
        }
        $data = json_decode($raw, true);
        if (!is_array($data) || !isset($data['templates']) || !is_array($data['templates'])) {
            return [];
        }
        $out = [];
        foreach ($data['templates'] as $row) {
            if (!is_array($row)) {
                continue;
            }
            $slug = trim((string) ($row['slug'] ?? ''));
            $path = trim((string) ($row['path'] ?? $slug));
            if ($slug === '' || $path === '') {
                continue;
            }
            $title = $slug;
            $description = '';
            $category = (string) ($row['category'] ?? '');
            $version = '';
            $metaRaw = $this->readCacheFile($path . '/template.json');
            if ($metaRaw !== null) {
                $meta = json_decode($metaRaw, true);
                if (is_array($meta)) {
                    $title = (string) ($meta['title'] ?? $title);
                    $description = (string) ($meta['description'] ?? '');
                    if (!empty($meta['category'])) {
                        $category = (string) $meta['category'];
                    }
                    $version = (string) ($meta['version'] ?? '');
                }
            }
            $out[] = [
                'Slug' => $slug,
                'Title' => $title,
                'Description' => $description,
                'Category' => $category,
                'Version' => $version,
                'Path' => $path,
                'Source' => 'official',
                'Visibility' => 'official',
                'OwnerUsername' => 'WharfMaster',
                'CanManage' => false,
                'IsPublic' => true,
            ];
        }
        return $out;
    }

    /**
     * Détail depuis le cache ; si absent, télécharge une fois (fallback).
     *
     * @return array<string, mixed>
     */
    public function getTemplate(string $slug, bool $allowNetworkFallback = true): array
    {
        $slug = strtolower(trim($slug));
        if ($slug === '' || !preg_match('/^[a-z0-9][a-z0-9_-]{1,63}$/', $slug)) {
            throw new \InvalidArgumentException('Slug catalogue invalide');
        }

        $path = $slug;
        foreach ($this->listFromCache() as $item) {
            if (($item['Slug'] ?? '') === $slug) {
                $path = (string) ($item['Path'] ?: $slug);
                break;
            }
        }

        $metaRaw = $this->readCacheFile($path . '/template.json');
        $compose = $this->readCacheFile($path . '/docker-compose.yml');
        if (($metaRaw === null || $compose === null) && $allowNetworkFallback) {
            $metaRaw = $this->downloadPath($path . '/template.json');
            $compose = $this->downloadPath($path . '/docker-compose.yml');
            $this->writeCacheFile($path . '/template.json', $metaRaw);
            $this->writeCacheFile($path . '/docker-compose.yml', $compose);
        }
        if ($metaRaw === null || $compose === null) {
            throw new \RuntimeException('Template officiel « ' . $slug . ' » absent du cache local (sync en cours ?)');
        }

        return $this->formatTemplatePayload($slug, $metaRaw, $compose);
    }

    /** @deprecated use getTemplate */
    public function fetchLatest(string $slug): array
    {
        return $this->getTemplate($slug, true);
    }

    /** @deprecated use listFromCache */
    public function listForUi(bool $forceRefresh = false): array
    {
        unset($forceRefresh);
        return $this->listFromCache();
    }

    /** @return array<string, mixed> */
    private function formatTemplatePayload(string $slug, string $metaRaw, string $compose): array
    {
        $meta = json_decode($metaRaw, true);
        if (!is_array($meta)) {
            throw new \RuntimeException('template.json invalide pour « ' . $slug . ' »');
        }
        $compose = trim($compose);
        if ($compose === '' || !preg_match('/^\s*services\s*:/mi', $compose)) {
            throw new \RuntimeException('docker-compose.yml invalide pour « ' . $slug . ' »');
        }

        $varsIn = $meta['variables'] ?? $meta['Variables'] ?? [];
        $variables = [];
        if (is_array($varsIn)) {
            foreach ($varsIn as $v) {
                if (!is_array($v)) {
                    continue;
                }
                $key = (string) ($v['key'] ?? $v['Key'] ?? '');
                if ($key === '') {
                    continue;
                }
                $label = (string) ($v['label'] ?? $v['Label'] ?? $key);
                $type = (string) ($v['type'] ?? $v['Type'] ?? 'string');
                $default = (string) ($v['default'] ?? $v['Default'] ?? '');
                $help = (string) ($v['help'] ?? $v['Help'] ?? '');
                if (preg_match('/PORT/i', $key) || preg_match('/\bport\b/i', $label)) {
                    $default = '0';
                    if ($type === 'string' || $type === '') {
                        $type = 'number';
                    }
                    if ($help === '') {
                        $help = '0 = auto Docker, figé après déploiement';
                    }
                }
                $variables[] = [
                    'Key' => $key,
                    'Label' => $label,
                    'Type' => $type,
                    'Required' => !empty($v['required']) || !empty($v['Required']),
                    'Default' => $default,
                    'Help' => $help,
                ];
            }
        }

        $tags = $meta['tags'] ?? [];
        if (!is_array($tags)) {
            $tags = [];
        }

        return [
            'Slug' => (string) ($meta['slug'] ?? $slug),
            'Title' => (string) ($meta['title'] ?? $slug),
            'Description' => (string) ($meta['description'] ?? ''),
            'Category' => (string) ($meta['category'] ?? ''),
            'Tags' => array_values($tags),
            'Version' => (string) ($meta['version'] ?? ''),
            'Author' => (string) ($meta['author'] ?? 'WharfMaster'),
            'ComposeYaml' => $compose,
            'Variables' => $variables,
            'Repo' => $this->repo,
            'Branch' => $this->branch,
            'Source' => 'official',
            'CanManage' => false,
            'IsPublic' => true,
            'Visibility' => 'official',
            'OwnerUsername' => (string) ($meta['author'] ?? 'WharfMaster'),
            'FromCache' => true,
            'SyncedAt' => $this->lastSyncAt(),
        ];
    }

    private function downloadPath(string $relativePath): string
    {
        $relativePath = ltrim(str_replace('\\', '/', $relativePath), '/');
        if ($relativePath === '' || str_contains($relativePath, '..')) {
            throw new \InvalidArgumentException('Chemin catalogue invalide');
        }

        // Préférer l’API GitHub (évite le CDN raw parfois en retard sur main)
        $apiUrl = 'https://api.github.com/repos/' . $this->repo . '/contents/' . $relativePath
            . '?ref=' . rawurlencode($this->branch);
        $apiCtx = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => 12,
                'header' => "Accept: application/vnd.github.raw+json\r\nUser-Agent: WharfMaster-OfficialCatalog\r\n",
                'ignore_errors' => true,
            ],
        ]);
        $body = @file_get_contents($apiUrl, false, $apiCtx);
        if ($body === false || $body === '') {
            $url = 'https://raw.githubusercontent.com/' . $this->repo . '/' . rawurlencode($this->branch) . '/' . $relativePath;
            $ctx = stream_context_create([
                'http' => [
                    'method' => 'GET',
                    'timeout' => 12,
                    'header' => "Accept: application/vnd.github.raw\r\nCache-Control: no-cache\r\nUser-Agent: WharfMaster-OfficialCatalog\r\n",
                    'ignore_errors' => true,
                ],
            ]);
            $body = @file_get_contents($url, false, $ctx);
        }
        if ($body === false || $body === '') {
            throw new \RuntimeException('Impossible de récupérer « ' . $relativePath . ' » depuis GitHub (' . $this->repo . ')');
        }
        return $body;
    }

    private function syncStampPath(): string
    {
        return $this->cacheDir !== '' ? ($this->cacheDir . '/sync.at') : '';
    }

    private function syncLockPath(): string
    {
        return $this->cacheDir !== '' ? ($this->cacheDir . '/sync.lock') : '';
    }

    private function acquireSyncLock(): bool
    {
        $lock = $this->syncLockPath();
        if ($lock === '') {
            return false;
        }
        if (!is_dir(dirname($lock)) && !@mkdir(dirname($lock), 0755, true) && !is_dir(dirname($lock))) {
            return false;
        }
        if ($this->isSyncRunning()) {
            return false;
        }
        $pid = getmypid() ?: random_int(1, 999999);
        return @file_put_contents($lock, (string) $pid, LOCK_EX) !== false;
    }

    private function releaseSyncLock(): void
    {
        $lock = $this->syncLockPath();
        if ($lock !== '' && is_file($lock)) {
            @unlink($lock);
        }
    }

    private function cacheFilePath(string $relativePath): string
    {
        if ($this->cacheDir === '') {
            return '';
        }
        return $this->cacheDir . '/' . str_replace('/', '__', $relativePath);
    }

    private function readCacheFile(string $relativePath): ?string
    {
        $p = $this->cacheFilePath($relativePath);
        if ($p === '' || !is_file($p) || !is_readable($p)) {
            return null;
        }
        $raw = file_get_contents($p);
        return $raw === false ? null : $raw;
    }

    private function writeCacheFile(string $relativePath, string $body): void
    {
        if ($this->cacheDir === '') {
            return;
        }
        if (!is_dir($this->cacheDir) && !@mkdir($this->cacheDir, 0755, true) && !is_dir($this->cacheDir)) {
            return;
        }
        $p = $this->cacheFilePath($relativePath);
        if ($p === '') {
            return;
        }
        @file_put_contents($p, $body);
    }
}
