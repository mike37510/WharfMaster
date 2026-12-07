<?php
declare(strict_types=1);

/**
 * Sync en arrière-plan du catalogue Git officiel (templates Compose).
 *
 *   php bin/sync-official-catalog.php
 */

$root = dirname(__DIR__);
spl_autoload_register(static function (string $class) use ($root): void {
    if (!str_starts_with($class, 'App\\')) {
        return;
    }
    $path = $root . '/src/' . str_replace('\\', '/', substr($class, 4)) . '.php';
    if (is_file($path)) {
        require_once $path;
    }
});

$config = require $root . '/config/app.php';
$catalog = \App\Template\OfficialCatalog::fromConfig($config);
$result = $catalog->syncAll();

$line = sprintf(
    "[%s] ok=%s count=%d error=%s syncedAt=%d\n",
    date('c'),
    !empty($result['Ok']) ? '1' : '0',
    (int) ($result['Count'] ?? 0),
    (string) ($result['Error'] ?? ''),
    (int) ($result['SyncedAt'] ?? 0),
);
fwrite(!empty($result['Ok']) ? STDOUT : STDERR, $line);
exit(!empty($result['Ok']) ? 0 : 1);
