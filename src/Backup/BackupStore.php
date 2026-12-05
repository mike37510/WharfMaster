<?php
declare(strict_types=1);

namespace App\Backup;

/**
 * Runtime backup library under var/backups (admin-managed, keep last N).
 */
final class BackupStore
{
    public const KEEP = 10;
    public const INDEX_FILE = 'index.json';

    public function __construct(private readonly string $varDir)
    {
    }

    public function dir(): string
    {
        $dir = rtrim($this->varDir, '/') . '/backups';
        if (!is_dir($dir)) {
            if (!@mkdir($dir, 0700, true) && !is_dir($dir)) {
                throw new \RuntimeException('Impossible de créer var/backups', 500);
            }
            @chmod($dir, 0700);
        }
        return $dir;
    }

    public function stagingDir(): string
    {
        $dir = $this->dir() . '/restore-staging';
        if (!is_dir($dir)) {
            if (!@mkdir($dir, 0700, true) && !is_dir($dir)) {
                throw new \RuntimeException('Impossible de créer restore-staging', 500);
            }
            @chmod($dir, 0700);
        }
        return $dir;
    }

    /** @return list<array<string, mixed>> */
    public function list(): array
    {
        $items = $this->readIndex();
        usort($items, static fn (array $a, array $b): int => ((int) ($b['createdAt'] ?? 0)) <=> ((int) ($a['createdAt'] ?? 0)));
        return array_values($items);
    }

    /** @return array<string, mixed>|null */
    public function get(string $id): ?array
    {
        foreach ($this->list() as $item) {
            if ((string) ($item['id'] ?? '') === $id) {
                return $item;
            }
        }
        return null;
    }

    public function pathFor(array $item): string
    {
        $filename = (string) ($item['filename'] ?? '');
        if ($filename === '' || str_contains($filename, '/') || str_contains($filename, '\\') || str_contains($filename, '..')) {
            throw new \RuntimeException('Nom de backup invalide', 400);
        }
        $path = $this->dir() . '/' . $filename;
        if (!is_file($path)) {
            throw new \RuntimeException('Fichier backup introuvable', 404);
        }
        return $path;
    }

    /**
     * @param array<string, mixed> $meta
     * @return array<string, mixed>
     */
    public function register(string $sourceZipPath, array $meta): array
    {
        if (!is_file($sourceZipPath)) {
            throw new \RuntimeException('Archive source introuvable', 500);
        }
        $stamp = (string) ($meta['stamp'] ?? date('Ymd-His'));
        $id = (string) ($meta['id'] ?? ('b' . $stamp . substr(bin2hex(random_bytes(3)), 0, 6)));
        $filename = (string) ($meta['filename'] ?? ('wharfmaster-backup-' . $stamp . '.zip'));
        $dest = $this->dir() . '/' . $filename;
        if (!@rename($sourceZipPath, $dest) && !@copy($sourceZipPath, $dest)) {
            throw new \RuntimeException('Impossible d’enregistrer le backup', 500);
        }
        @chmod($dest, 0600);
        @unlink($sourceZipPath);

        $item = [
            'id' => $id,
            'filename' => $filename,
            'size' => (int) filesize($dest),
            'createdAt' => (int) ($meta['createdAt'] ?? time()),
            'createdBy' => (string) ($meta['createdBy'] ?? ''),
            'format' => (string) ($meta['format'] ?? 'zip'),
            'sha256' => hash_file('sha256', $dest) ?: '',
            'version' => (string) ($meta['version'] ?? ''),
            'fileCount' => (int) ($meta['fileCount'] ?? 0),
        ];

        $items = $this->list();
        $items[] = $item;
        $this->writeIndex($items);
        $this->prune();
        return $this->get($id) ?? $item;
    }

    public function delete(string $id): bool
    {
        $item = $this->get($id);
        if (!$item) {
            return false;
        }
        try {
            $path = $this->pathFor($item);
            @unlink($path);
        } catch (\Throwable) {
            // still drop from index
        }
        $staging = $this->stagingDir() . '/' . $id;
        if (is_dir($staging)) {
            $this->rmTree($staging);
        }
        $items = array_values(array_filter(
            $this->list(),
            static fn (array $row): bool => (string) ($row['id'] ?? '') !== $id
        ));
        $this->writeIndex($items);
        return true;
    }

    public function prune(int $keep = self::KEEP): void
    {
        $items = $this->list();
        if (count($items) <= $keep) {
            $this->writeIndex($items);
            return;
        }
        $keepItems = array_slice($items, 0, $keep);
        $drop = array_slice($items, $keep);
        foreach ($drop as $item) {
            try {
                @unlink($this->pathFor($item));
            } catch (\Throwable) {
            }
            $staging = $this->stagingDir() . '/' . (string) ($item['id'] ?? '');
            if (is_dir($staging)) {
                $this->rmTree($staging);
            }
        }
        $this->writeIndex($keepItems);
    }

    /**
     * Extract archive into staging dir for assisted restore (does not touch live data).
     *
     * @return array{stagingPath:string,rootPrefix:string,entries:list<string>,manifest:?array,restoreGuide:string,warnings:list<string>,errors:list<string>,commands:list<string>}
     */
    public function prepareRestore(string $id, string $liveVarDir, string $restoreGuideFallback): array
    {
        $item = $this->get($id);
        if (!$item) {
            throw new \RuntimeException('Backup introuvable', 404);
        }
        if (!class_exists(\ZipArchive::class)) {
            throw new \RuntimeException('Extension PHP zip indisponible', 500);
        }
        $zipPath = $this->pathFor($item);
        $staging = $this->stagingDir() . '/' . $id;
        if (is_dir($staging)) {
            $this->rmTree($staging);
        }
        if (!@mkdir($staging, 0700, true) && !is_dir($staging)) {
            throw new \RuntimeException('Impossible de préparer le staging', 500);
        }

        $zip = new \ZipArchive();
        if ($zip->open($zipPath) !== true) {
            throw new \RuntimeException('Archive ZIP illisible', 400);
        }
        if (!$zip->extractTo($staging)) {
            $zip->close();
            throw new \RuntimeException('Extraction impossible', 500);
        }
        $entries = [];
        $rootPrefix = '';
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if ($name === '') {
                continue;
            }
            $entries[] = $name;
            if ($rootPrefix === '' && str_contains($name, '/')) {
                $rootPrefix = explode('/', $name, 2)[0];
            }
        }
        $zip->close();
        @chmod($staging, 0700);

        $errors = [];
        $warnings = [];
        $base = $staging . ($rootPrefix !== '' ? '/' . $rootPrefix : '');
        foreach (['MANIFEST.json', 'RESTORE.md', 'database/dockermanager.sqlite'] as $required) {
            if (!is_file($base . '/' . $required)) {
                $errors[] = 'Entrée manquante après extraction: ' . $required;
            }
        }
        $manifest = null;
        $manifestFile = $base . '/MANIFEST.json';
        if (is_file($manifestFile)) {
            $decoded = json_decode((string) file_get_contents($manifestFile), true);
            if (is_array($decoded)) {
                $manifest = $decoded;
            } else {
                $errors[] = 'MANIFEST.json invalide';
            }
        }
        $restoreGuide = is_file($base . '/RESTORE.md')
            ? (string) file_get_contents($base . '/RESTORE.md')
            : $restoreGuideFallback;
        if (!is_file($base . '/compose') && !is_dir($base . '/compose')) {
            $warnings[] = 'Aucun dossier compose dans le staging.';
        }
        if (!is_dir($base . '/dockerfiles')) {
            $warnings[] = 'Aucun dossier dockerfiles dans le staging.';
        }

        $live = rtrim($liveVarDir, '/');
        $prepared = $base;
        $commands = [
            '# 1) Arrêter WharfMaster (conteneur ou Apache)',
            'docker stop wharfmaster  # ou systemctl stop apache2',
            '# 2) Remplacer les fichiers runtime depuis le staging préparé',
            'install -m 600 ' . escapeshellarg($prepared . '/database/dockermanager.sqlite') . ' ' . escapeshellarg($live . '/dockermanager.sqlite'),
            'if [ -f ' . escapeshellarg($prepared . '/secrets/jwt.secret') . ' ]; then install -m 600 ' . escapeshellarg($prepared . '/secrets/jwt.secret') . ' ' . escapeshellarg($live . '/jwt.secret') . '; fi',
            'rm -rf ' . escapeshellarg($live . '/compose') . ' ' . escapeshellarg($live . '/dockerfiles'),
            'if [ -d ' . escapeshellarg($prepared . '/compose') . ' ]; then cp -a ' . escapeshellarg($prepared . '/compose') . ' ' . escapeshellarg($live . '/compose') . '; fi',
            'if [ -d ' . escapeshellarg($prepared . '/dockerfiles') . ' ]; then cp -a ' . escapeshellarg($prepared . '/dockerfiles') . ' ' . escapeshellarg($live . '/dockerfiles') . '; fi',
            'chown -R www-data:www-data ' . escapeshellarg($live),
            '# 3) Redémarrer WharfMaster',
            'docker start wharfmaster  # ou systemctl start apache2',
        ];

        return [
            'stagingPath' => $prepared,
            'rootPrefix' => $rootPrefix,
            'entries' => $entries,
            'manifest' => $manifest,
            'restoreGuide' => $restoreGuide,
            'warnings' => $warnings,
            'errors' => $errors,
            'commands' => $commands,
        ];
    }

    /**
     * Analyze a zip path (stored or uploaded tmp).
     *
     * @return array{Ok:bool,Filename:string,Size:int,EntryCount:int,Manifest:?array,Warnings:list<string>,Errors:list<string>,EntriesPreview:list<string>,RestoreGuide:string}
     */
    public function inspectZip(string $zipPath, string $filename, string $restoreGuideFallback): array
    {
        if (!class_exists(\ZipArchive::class)) {
            throw new \RuntimeException('Extension PHP zip indisponible', 500);
        }
        if (!is_file($zipPath)) {
            throw new \RuntimeException('Archive introuvable', 404);
        }
        $zip = new \ZipArchive();
        if ($zip->open($zipPath) !== true) {
            throw new \RuntimeException('Archive ZIP illisible', 400);
        }
        $warnings = [];
        $errors = [];
        $entries = [];
        $manifest = null;
        $restoreMd = '';
        $rootPrefix = '';
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if ($name === '') {
                continue;
            }
            $entries[] = $name;
            if ($rootPrefix === '' && str_contains($name, '/')) {
                $rootPrefix = explode('/', $name, 2)[0] . '/';
            }
        }
        foreach (['MANIFEST.json', 'RESTORE.md', 'database/dockermanager.sqlite'] as $required) {
            $needle = $rootPrefix . $required;
            if ($zip->locateName($needle) === false) {
                $errors[] = 'Entrée manquante: ' . $required;
            }
        }
        $manifestRaw = $rootPrefix !== '' ? $zip->getFromName($rootPrefix . 'MANIFEST.json') : false;
        if ($manifestRaw === false) {
            $manifestRaw = $zip->getFromName('MANIFEST.json');
        }
        if ($manifestRaw !== false) {
            $decoded = json_decode((string) $manifestRaw, true);
            if (is_array($decoded)) {
                $manifest = $decoded;
            } else {
                $errors[] = 'MANIFEST.json invalide';
            }
        }
        $restoreRaw = $rootPrefix !== '' ? $zip->getFromName($rootPrefix . 'RESTORE.md') : false;
        if ($restoreRaw === false) {
            $restoreRaw = $zip->getFromName('RESTORE.md');
        }
        if ($restoreRaw !== false) {
            $restoreMd = (string) $restoreRaw;
        }
        $zip->close();

        if ($manifest) {
            $contents = is_array($manifest['contents'] ?? null) ? $manifest['contents'] : [];
            if (!in_array('database/dockermanager.sqlite', $contents, true)) {
                $warnings[] = 'Le manifeste ne liste pas explicitement la base SQLite.';
            }
            $joined = implode("\n", $entries);
            if (!str_contains($joined, '/compose/')) {
                $warnings[] = 'Aucun dossier compose détecté dans cette archive.';
            }
            if (!str_contains($joined, '/dockerfiles/')) {
                $warnings[] = 'Aucun dossier dockerfiles détecté dans cette archive.';
            }
        }

        return [
            'Ok' => $errors === [],
            'Filename' => $filename,
            'Size' => (int) filesize($zipPath),
            'EntryCount' => count($entries),
            'Manifest' => $manifest,
            'Warnings' => $warnings,
            'Errors' => $errors,
            'EntriesPreview' => array_slice($entries, 0, 30),
            'RestoreGuide' => $restoreMd !== '' ? $restoreMd : $restoreGuideFallback,
        ];
    }

    /** @return list<array<string, mixed>> */
    private function readIndex(): array
    {
        $path = $this->dir() . '/' . self::INDEX_FILE;
        if (!is_file($path)) {
            return [];
        }
        $decoded = json_decode((string) file_get_contents($path), true);
        if (!is_array($decoded)) {
            return [];
        }
        $out = [];
        foreach ($decoded as $row) {
            if (is_array($row) && !empty($row['id']) && !empty($row['filename'])) {
                $out[] = $row;
            }
        }
        return $out;
    }

    /** @param list<array<string, mixed>> $items */
    private function writeIndex(array $items): void
    {
        usort($items, static fn (array $a, array $b): int => ((int) ($b['createdAt'] ?? 0)) <=> ((int) ($a['createdAt'] ?? 0)));
        $path = $this->dir() . '/' . self::INDEX_FILE;
        $json = json_encode(array_values($items), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '[]';
        if (@file_put_contents($path, $json, LOCK_EX) === false) {
            throw new \RuntimeException('Impossible d’écrire index.json', 500);
        }
        @chmod($path, 0600);
    }

    private function rmTree(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }
        $it = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $file) {
            /** @var \SplFileInfo $file */
            $path = $file->getPathname();
            if ($file->isDir()) {
                @rmdir($path);
            } else {
                @unlink($path);
            }
        }
        @rmdir($dir);
    }
}
